import { reconcileCancellations } from './invoice-cancellations'
import { InvoiceHolds } from './invoice-holds'
import { canRefreshRoute } from './confirmation'
import { bankDirectorySchema } from './policy'
import { signal } from './observability'
import { Native, isAndroid } from '../plugins/native'
import type { State, FieldEvent, Kind, Payloads, QueueRow } from './contracts'
import { apply, newEvent, setup, requireRule } from './engine'
import {
  expireEvidence,
  markOffline,
  requireWindow,
  restoreAliases,
  type Registration,
  type RecoveryState,
} from './recovery'
import { currentFix } from './location'
import { ApiError, download, push, rpc, sample, type Session } from './client'
export type Snapshot = { state: RecoveryState; version: number; queue: QueueRow[]; lastSync?: number }
// Keep cancellation history with the local events, independent of the open shift's stock delta.
function withHistory(fresh: State, previous: State) {
  const cancelled = new Set([
    ...(previous.cancelledSales ?? []),
    ...(previous.policy?.returnStock?.cancelledSales ?? []),
    ...(fresh.policy?.returnStock?.cancelledSales ?? []),
  ])
  return { ...fresh, events: previous.events, cancelledSales: [...cancelled] }
}

// A bank refresh must never advance the route policy version or rebase local work.
function withBanks(state: RecoveryState, raw: unknown): RecoveryState {
  const policy = state.policy
  if (!policy || state.readOnly || !raw) return state
  const result = bankDirectorySchema.safeParse(raw)
  if (!result.success) return state
  const directory = result.data
  const current = policy.bankRevision ?? policy.version ?? -1
  if (directory.bankRevision < current) return state
  if (
    current === directory.bankRevision &&
    JSON.stringify(policy.banks) === JSON.stringify(directory.banks) &&
    JSON.stringify(policy.chequeBanks) === JSON.stringify(directory.chequeBanks) &&
    JSON.stringify(policy.checkoutMethods) === JSON.stringify(directory.checkoutMethods)
  ) return state
  return { ...state, policy: { ...policy, ...directory } }
}

// Authentication, throttling and connectivity failures affect the whole pass.
function invoiceRejection(code: number) {
  return code >= 400 && ![401, 403, 408, 429].includes(code)
}

export class FieldStore {
  private data!: Snapshot
  private owner: string
  private active = true
  private access?: Registration
  private window?: RecoveryState['workWindow']
  private lastDownload = 0
  private browser: boolean
  private chain = Promise.resolve()
  constructor(
    private session: Session,
    private update: (s: Snapshot) => void,
  ) {
    this.owner = session.user + '|' + session.deviceId
    this.browser = session.demo === true || !isAndroid
  }
  stop() {
    this.active = false
  }
  private check() {
    requireRule(this.active && Date.now() < this.session.expiresAt, 'Session expired. Sign in again.')
  }
  private serial<T>(job: () => Promise<T>) {
    const task = this.chain.then(() => {
      this.check()
      return job()
    })
    this.chain = task.then(
      () => {},
      () => {},
    )
    return task
  }
  private publish(snapshot: Snapshot) {
    this.data = snapshot
    if (this.active) this.update(snapshot)
  }
  private async registration() {
    const access = this.browser
      ? await rpc<Registration>('register', this.session, { deviceId: this.session.deviceId })
      : await Native.registration()
    this.remember(access)
    return access
  }
  private async checkCancellations(access: Registration, locked = false) {
    const { state } = this.data
    if (!access.invoiceChanges || access.readOnly || state.readOnly || !state.invoices.length) return
    const route = state.route
    const changes = this.browser
      ? await rpc<unknown>('bootstrap?pricingVersion=2&invoiceChanges=1&deviceId=' +
          encodeURIComponent(this.session.deviceId) + '&route=' + encodeURIComponent(route), this.session)
      : await Native.invoiceChanges({ route })
    const commit = async () => {
      const current = this.data
      const updated = reconcileCancellations(current.state, current.queue, changes)
      if (updated !== current.state) await this.write({ ...current, state: updated })
    }
    // Transaction entry already holds the writer lock. Polls merge into the
    // latest snapshot so edits and queue progress during the request survive.
    if (locked) await commit()
    else await this.serial(commit)
  }
  private async pollCancellations(access: Registration) {
    try {
      await this.checkCancellations(access)
    } catch (error) {
      if ((error instanceof ApiError && [401, 403].includes(error.code)) ||
          (error as { code?: string }).code === 'AUTH_REQUIRED') throw error
      // A failed read must not stop uploads. Retry on the next foreground poll.
      signal('sync', true)
    }
  }
  private async saveBanks(access: Registration) {
    if (!access.readOnly && access.bankDirectory) {
      const state = withBanks(this.data.state, access.bankDirectory)
      if (state !== this.data.state) await this.write({ ...this.data, state })
    }
  }
  private remember(access: Registration) {
    if (access.status !== 'Active') throw new ApiError(403, 'Device access ended. Contact your manager.')
    this.access = access
    if (access.offlinePermit && !access.readOnly) {
      this.window = { at: Date.now(), hours: access.offlineHours ?? 12, permit: access.offlinePermit }
    }
  }
  private async read() {
    return this.browser ? (await import('./browser-store')).loadBrowser(this.owner) : Native.load()
  }
  private async write(next: Snapshot, event?: FieldEvent) {
    this.check()
    const retained = this.browser ? expireEvidence(next.state, next.queue) : next.state
    next = { ...next, state: this.window ? { ...retained, workWindow: this.window } : retained }
    const state = JSON.stringify(next.state)
    const previous = this.data?.queue.at(-1)?.id
    const { version } = this.browser
      ? await (await import('./browser-store')).saveBrowser(this.owner, { ...next, state })
      : await Native.commit({
          version: next.version,
          state,
          events: event ? [{ id: event.id, payload: JSON.stringify(event), dependsOn: previous }] : [],
        })
    this.publish({ ...next, version })
  }
  initialize() {
    this.active = true
    return this.serial(async () => {
      const saved = await this.read()
      const state: RecoveryState | null = saved.state ? JSON.parse(saved.state) : null
      if (this.session.registration) this.remember(this.session.registration)
      if (!this.browser && navigator.onLine && (!state || state.policy?.version !== undefined)) {
        try {
          await this.registration()
        } catch (error) {
          // A stale Android connectivity report must not hide a valid offline queue.
          if (!state || (error as { code?: string }).code !== 'NETWORK_UNAVAILABLE') throw error
        }
      }
      if (state) {
        requireRule(
          state.user === this.session.user && state.deviceId === this.session.deviceId,
          'Wrong local account',
        )
        // Saved demo routes never download updates. Only backfill the built-in shops.
        if (this.session.demo) {
          state.policy = sample().policy
          for (const p of sample().products) {
            const item = state.products.find((i) => i.sku === p.sku)
            if (item && p.caseSize) item.caseSize = p.caseSize
          }
          for (const shop of sample().customers) {
            const current = state.customers.find((c) => c.id === shop.id)
            if (current) current.area ??= shop.area
          }
        }
        // Extend existing practice routes in place, retaining local stock, drafts and prior activity.
        if (this.session.demo && state.products.some((p) => p.maxDiscountBps === undefined)) {
          const training = sample(true)
          for (const item of training.products) {
            const current = state.products.find((p) => p.sku === item.sku)
            if (current)
              Object.assign(current, {
                maxDiscountBps: item.maxDiscountBps,
                freeIssueAllowed: item.freeIssueAllowed,
              })
            else state.products.push(item)
          }
          for (const invoice of training.invoices) {
            if (!state.invoices.some((i) => i.id === invoice.id)) state.invoices.push(invoice)
          }
          for (const shop of training.customers) {
            const current = state.customers.find((c) => c.id === shop.id)
            if (current)
              Object.assign(current, {
                contactName: shop.contactName,
                email: shop.email,
                mobile: shop.mobile,
              })
          }
          await this.write({ ...saved, state })
          return
        }
        if (this.session.readOnly && !state.readOnly) {
          await this.write({ ...saved, state: { ...state, readOnly: true } })
          return
        }
        const cached = withBanks(state, saved.bankDirectory)
        const local = this.access?.readOnly ? cached : withBanks(cached, this.access?.bankDirectory)
        const retained = this.browser ? expireEvidence(local, saved.queue) : local
        if (retained !== state || this.window) await this.write({ ...saved, state: retained })
        else this.publish({ ...saved, state })
      } else {
        const fresh = setup(await download(this.session), this.session.deviceId)
        requireRule(fresh.user === this.session.user, 'Incorrect assignment')
        await this.write({ ...saved, state: fresh, lastSync: this.session.demo ? undefined : Date.now() })
        this.lastDownload = Date.now()
      }
      if (this.access && !this.data.state.readOnly) await this.restore(this.access)
    })
  }

  private async restore(access: Registration) {
    const ids = access.pendingIds ?? []
    const existing = new Set(this.data.queue.map((q) => q.id))
    const missing = ids.filter((id) => !existing.has(id))
    if (!missing.length) {
      if (
        access.openSession &&
        !this.data.state.sessionId &&
        !this.data.state.draft &&
        this.data.queue.every((q) => q.status === 'Synced')
      ) {
        await this.write({ ...this.data, state: { ...this.data.state, sessionId: access.openSession } })
      }
      return
    }
    // A restored outbox is delivered in its original order. Rebasing a sale against
    // today's prices or inventing a new event here could post a second invoice.
    requireRule(
      access.recovery &&
        !this.data.state.draft &&
        this.data.queue.every((q) => q.status === 'Synced' || ids.includes(q.id)),
      'Pending recovery needs an approved device with no separate draft or unsynced work.',
    )
    for (const id of missing) {
      if (!this.browser) {
        await Native.restorePending({ version: this.data.version, eventId: id })
        const saved = await Native.load()
        requireRule(saved.state, 'Pending recovery failed. Reconnect and sync.')
        this.publish({ ...saved, state: JSON.parse(saved.state) })
        continue
      }
      const result = await rpc<{ event: FieldEvent; state: string }>('restore_pending', this.session, {
        deviceId: this.session.deviceId,
        eventId: id,
      })
      const event = result.event
      const current = this.data.state
      requireRule(
        event.id === id && event.deviceId === current.deviceId && !current.events.some((e) => e.id === id),
        'Unexpected recovery record. Ask your supervisor.',
      )
      const conflict = ['Pending', 'Rejected'].includes(result.state)
      await this.write({
        ...this.data,
        state: { ...current, events: [...current.events, event], pendingRecovery: true },
        queue: [...this.data.queue, { id, status: conflict ? 'Conflict' : 'Pending' }],
      })
    }
  }
  private async finishRecovery() {
    if (!this.data.state.pendingRecovery || this.data.queue.some((q) => q.status !== 'Synced')) return false
    const access = await this.registration()
    if (access.pendingIds?.length || access.readOnly) return true
    const fresh = setup(await download(this.session), this.session.deviceId)
    requireRule(fresh.user === this.session.user, 'Incorrect recovery assignment.')
    restoreAliases(fresh, this.data.state, this.data.queue)
    await this.serial(() =>
      this.write({
        ...this.data,
        lastSync: Date.now(),
        state: {
          ...withHistory(fresh, this.data.state),
          sessionId: access.openSession ?? null,
        },
      }),
    )
    return true
  }

  private async workingState(checkNetwork: boolean, collecting = false) {
    const state = this.data.state
    requireRule(
      !state.pendingRecovery && !this.access?.pendingIds?.length,
      'Sync the recovered queue before recording new work.',
    )
    let online = navigator.onLine
    if (!this.session.demo) {
      if (online && state.policy?.version !== undefined && checkNetwork) {
        try {
          const access = await this.registration()
          requireRule(!access.readOnly && !access.pendingIds?.length, 'Posting disabled. Sync first.')
          await this.saveBanks(access)
          if (collecting) await this.checkCancellations(access, true)
        } catch (error) {
          if (
            !(
              error instanceof TypeError ||
              (error instanceof DOMException && error.name === 'TimeoutError') ||
              (error instanceof ApiError && error.code >= 500) ||
              (error as { code?: string }).code === 'NETWORK_UNAVAILABLE'
            )
          )
            throw error
          online = false
        }
      }
      const current = { ...this.data.state, workWindow: this.window ?? state.workWindow }
      requireWindow(current, this.data.lastSync)
      if (!online && state.policy?.version !== undefined)
        requireRule(current.workWindow, 'Reconnect and sync to authorise offline work.')
      return { ...current, online }
    }
    return { ...state, online }
  }
  dispatch = <K extends Kind>(type: K, payload: Payloads[K]) =>
    this.serial(async () => {
      if (type === 'checkin' && (this.data.state.routes?.length ?? 0) > 1)
        requireRule(
          (payload as Payloads['checkin']).route === this.data.state.route,
          'Confirm today’s route again.',
        )
      const transaction = ['sale', 'order', 'payment', 'return', 'transfer', 'load'].includes(type)
      const working = await this.workingState(transaction, type === 'payment')
      const event = newEvent(working, type, payload)
      if (transaction)
        event.location = await currentFix(!!this.session.demo)
      if (!working.online) markOffline(working, event)
      if (!this.session.demo) requireWindow(working, this.data.lastSync)
      const state = apply(working, event)
      delete state.online
      await this.write(
        { ...this.data, state, queue: [...this.data.queue, { id: event.id, status: 'Pending' }] },
        event,
      )
      return event
    })
  chooseRoute = (name: string) =>
    this.serial(async () => {
      const { state, queue } = this.data
      requireRule(
        !state.sessionId && !state.pendingRecovery && state.routes?.includes(name),
        'Choose an assigned route before check-in.',
      )
      if (name === state.route) return
      requireRule(
        !state.draft && queue.every((q) => q.status === 'Synced'),
        'Finish your draft and sync all work before changing routes.',
      )
      requireRule(navigator.onLine, 'Connect to load another route.')
      const fresh = setup(await download(this.session, name), this.session.deviceId)
      requireRule(
        fresh.route === name &&
          fresh.user === state.user &&
          fresh.warehouse === state.warehouse &&
          fresh.salesperson === state.salesperson,
        'Assignment changed. Refresh and try again.',
      )
      await this.write({ ...this.data, state: withHistory(fresh, state), lastSync: Date.now() })
      this.lastDownload = Date.now()
    })
  saveDraft = (draft?: State['draft']) =>
    this.serial(async () => {
      requireRule(!this.data.state.readOnly, 'Posting disabled')
      await this.workingState(false)
      return this.write({ ...this.data, state: { ...this.data.state, draft } })
    })
  recoverDraft = (restore: boolean) =>
    this.serial(async () => {
      const { state } = this.data
      requireRule(
        !state.readOnly &&
          state.sessionId &&
          state.policy?.recovery &&
          !this.session.demo &&
          navigator.onLine,
        'An active, approved device and online support authorisation are required',
      )
      // Ask ERPNext again. A cached grant cannot authorise offline recovery.
      const current = await download(this.session, state.route)
      requireRule(
        current.policy?.recovery &&
          !current.readOnly &&
          current.user === state.user &&
          current.route === state.route &&
          current.warehouse === state.warehouse &&
          current.salesperson === state.salesperson,
        'Support access has changed. Contact your administrator.',
      )
      const lastEvent = state.events.at(-1)?.id
      requireRule(lastEvent, 'Check in first')
      if (!restore) {
        requireRule(state.draft?.lines.length, 'Save a cart first')
        const recovery = {
          draft: structuredClone(state.draft),
          createdAt: Date.now(),
          sessionId: state.sessionId,
          route: state.route,
          lastEvent,
        }
        await this.write({ ...this.data, state: { ...state, recovery } })
        return
      }
      const { recovery } = state
      requireRule(
        !state.draft &&
          recovery &&
          recovery.route === state.route &&
          recovery.lastEvent === lastEvent &&
          recovery.sessionId === state.sessionId,
        'Start with an empty cart in the original shift',
      )
      const draft = recovery.draft
      requireRule(
        state.customers.some((c) => c.id === draft.customerId),
        'Original outlet is unavailable',
      )
      await this.write({ ...this.data, state: { ...state, draft, recovery: undefined } })
      return draft
    })
  async refreshBanks() {
    const access = await this.registration()
    await this.pollCancellations(access)
    await this.serial(() => this.saveBanks(access))
  }
  async refresh() {
    if (this.browser) return
    return this.serial(async () => {
      const latest = await Native.load()
      if (latest.version === this.data.version)
        this.publish({ ...this.data, queue: latest.queue, lastSync: latest.lastSync })
      else if (latest.version > this.data.version && latest.state) {
        const state: RecoveryState = JSON.parse(latest.state)
        requireRule(
          state.user === this.session.user && state.deviceId === this.session.deviceId,
          'Wrong local account',
        )
        this.publish({ ...latest, state })
      }
      const updated = withBanks(this.data.state, latest.bankDirectory)
      if (updated !== this.data.state) await this.write({ ...this.data, state: updated })
    })
  }
  hasPendingUploads() {
    return this.data.queue.some((q) => q.status !== 'Synced')
  }
  canPollTransfers() {
    return !!this.data?.state.sessionId && !this.data.state.draft && !this.data.state.pendingRecovery &&
      canRefreshRoute(this.data.state, this.data.queue)
  }
  async sync(manual = false) {
    if (this.session.demo) return
    // Never rebase work that was pending when this pass started.
    const settled = !this.hasPendingUploads()
    const shift = this.canPollTransfers() ? this.data.state.sessionId : null
    const shouldDownload = manual || !settled || Date.now() - this.lastDownload >= 15 * 60_000
    // A matching registration hint can trigger a download but never supplies a stock count.
    const refresh = async (access?: Registration) => {
      const previous = this.data.state.policy?.returnStock
      const revision = previous?.sessionId === shift ? previous?.transferRevision : undefined
      const changed = shift && shift === this.data.state.sessionId && access?.openSession === shift &&
        !access.readOnly && access.transferRevision !== undefined && access.transferRevision !== (revision ?? '')
      if (shouldDownload || changed) await this.updateRoute(!!shift && (manual || !!changed))
    }
    if (!this.browser) {
      const access = this.data.state.policy?.version !== undefined ? await this.registration() : undefined
      if (access) await this.pollCancellations(access)
      if (access && !access.readOnly) await this.serial(async () => {
        await this.saveBanks(access)
        await this.restore(access)
      })
      // A settled foreground poll needs no second device check in OutboxWorker.
      if (manual || !settled || !shift || !access || access.pendingIds?.length) await Native.sync({ retry: manual })
      await this.refresh()
      if (await this.finishRecovery()) return
      await refresh(access)
      return
    }
    if (!navigator.onLine) return
    return navigator.locks.request('newsis-sales:' + this.owner, { ifAvailable: true }, async (lock) => {
      if (!lock) return
      const access = await this.registration()
      await this.pollCancellations(access)
      if (access.readOnly || this.data.state.readOnly) {
        // Never replace an open shift, draft or outbox with a financial-data-free catalogue.
        const held = await this.serial(async () => {
          const { state, queue } = this.data
          const busy = !!state.sessionId || !!state.draft || queue.some((q) => q.status !== 'Synced')
          if ((access.readOnly && !state.readOnly) || (busy && state.readOnly && access.readOnly === false))
            await this.write({ ...this.data, state: { ...state, readOnly: access.readOnly } })
          return busy
        })
        if (!held) {
          if (!access.readOnly || shouldDownload) await this.updateRoute(false)
          return
        }
        if (this.data.state.readOnly) return
      }
      await this.serial(async () => {
        await this.saveBanks(access)
        await this.restore(access)
        const { state, queue } = this.data
        const retained = expireEvidence(state, queue)
        if (retained !== state || (this.window && this.window.at - (state.workWindow?.at ?? 0) >= 60_000))
          await this.write({ ...this.data, state: retained })
      })
      // Checkpoint the entire unsent tail before posting the head, even when that
      // head is blocked by a review. Each backup is immutable and independently durable.
      const batch = this.data.queue
      const holds = new InvoiceHolds()
      const blockedBackups = new Set<string>()
      for (const row of batch) {
        if (row.status === 'Synced' || (row as QueueRow & { backedUp?: boolean }).backedUp) continue
        if (!access.recovery && row.status !== 'Conflict') continue
        const event = this.data.state.events.find((e) => e.id === row.id)
        requireRule(event, 'Transaction payload unavailable. Contact support.')
        let result: { state: string }
        try {
          result = await rpc<{ state: string }>('backup_pending', this.session, {
            event,
            conflict: row.status === 'Conflict',
          })
        } catch (e) {
          // A rejected invoice checkpoint must never be posted without its backup.
          if (event.type !== 'sale' || !(e instanceof ApiError) || e.code >= 500 || !invoiceRejection(e.code)) throw e
          blockedBackups.add(row.id)
          await this.serial(() => this.write({
            ...this.data,
            queue: this.data.queue.map((q) => q.id === row.id && q.status !== 'Conflict'
              ? { ...q, status: 'Failed', error: 'Invoice backup rejected. Review the original with your supervisor.' } : q),
          }))
          continue
        }
        if (result.state !== 'Disabled')
          await this.serial(() =>
            this.write({
              ...this.data,
              queue: this.data.queue.map((q) => (q.id === row.id ? { ...q, backedUp: true } : q)),
            }),
          )
      }
      for (const entry of batch) {
        const row = entry as QueueRow & { retryAt?: number; attempts?: number }
        if (row.status === 'Synced') continue
        const event = this.data.state.events.find((e) => e.id === row.id)
        requireRule(event, 'Transaction payload unavailable. Contact support.')
        const action = holds.next(event)
        if (action === 'stop') break
        if (action === 'wait') continue
        const legacy =
          event.type === 'order' && event.payload.special === true && event.payload.review == null
        const conflict = row.status === 'Conflict'
        const approved = conflict && access.approvedIds?.includes(row.id)
        const review = (conflict && !approved) || (row.status === 'Failed' && !manual)
        if (legacy && review) continue
        if (blockedBackups.has(row.id) || review || (!manual && !approved && (row.retryAt ?? 0) > Date.now())) {
          if (event.type !== 'sale') break
          holds.hold(event)
          continue
        }
        const change = (patch: Partial<typeof row>) =>
          this.serial(() =>
            this.write({
              ...this.data,
              lastSync: patch.status === 'Synced' ? Date.now() : this.data.lastSync,
              queue: this.data.queue.map((x) => (x.id === row.id ? { ...x, ...patch } : x)),
            }),
          )
        await change({ status: 'Syncing' })
        const operation = event.type === 'sale' ? 'invoice' : event.type
        try {
          const response = await push(this.session, event)
          requireRule(response?.reference, 'ERPNext did not confirm a reference.')
          await change({ status: 'Synced', reference: response.reference, error: undefined })
          if (['invoice', 'payment', 'return'].includes(operation)) signal(operation)
        } catch (e) {
          if (['invoice', 'payment', 'return'].includes(operation)) signal(operation, true)
          const denied = e instanceof ApiError && [401, 403].includes(e.code)
          const permanent =
            e instanceof ApiError && e.code < 500 && ![408, 429].includes(e.code) && !denied
          const attempts = (row.attempts ?? 0) + 1
          await change({
            status: e instanceof ApiError && e.code === 409 ? 'Conflict' : permanent ? 'Failed' : 'Pending',
            error: e instanceof ApiError ? e.message : 'Network unavailable. Retry scheduled.',
            attempts,
            retryAt: Date.now() + Math.min(900000, 2000 * 2 ** Math.min(attempts, 9)) + Math.random() * 1500,
          })
          if (denied) throw e
          if (legacy && permanent) continue
          if (event.type === 'sale' && e instanceof ApiError && invoiceRejection(e.code)) {
            holds.hold(event)
            continue
          }
          return
        }
      }
      if (await this.finishRecovery()) return
      await refresh(access)
    })
  }
  private async updateRoute(refreshShift: boolean) {
    const snapshot = this.data
    if (snapshot.state.pendingRecovery || !canRefreshRoute(snapshot.state, snapshot.queue)) return
    if ((snapshot.state.sessionId && !refreshShift) || snapshot.state.draft) return
    const updated = setup(await download(this.session), this.session.deviceId)
    requireRule(updated.user === this.session.user, 'Incorrect assignment')
    if (snapshot.state.sessionId && updated.readOnly) {
      await this.serial(() => this.write({ ...this.data, state: { ...this.data.state, readOnly: true } }))
      return
    }
    if (snapshot.state.sessionId) {
      const current = snapshot.state
      requireRule(
        (updated.route === current.route ||
          (updated.policy?.routeSwitch?.sessionId === current.sessionId &&
            updated.policy.routeSwitch.from === current.route &&
            updated.policy.routeSwitch.to === updated.route)) &&
          updated.warehouse === current.warehouse &&
          updated.salesperson === current.salesperson,
        'Assignment changed. Contact your manager before continuing.',
      )
      const vehicle = new Map(current.products.map((item) => [item.sku, item.stock]))
      // ERP reports cumulative transfers, inspected returns, replacements and cancelled sales.
      // Apply only the difference from the last accepted snapshot.
      const before = current.policy?.returnStock
      const after = updated.policy?.returnStock
      const prior = before?.sessionId === current.sessionId ? before : undefined
      if (after || prior) {
        requireRule(after?.sessionId === current.sessionId, 'Refresh the return history for this shift.')
        for (const [totals, sign] of [[prior, -1], [after, 1]] as const) {
          const seen = new Set<string>()
          for (const { sku, qty } of totals?.changes ?? []) {
            requireRule(!seen.has(sku), 'Duplicate vehicle return balance.')
            seen.add(sku)
            vehicle.set(sku, (vehicle.get(sku) ?? 0) + sign * qty)
          }
        }
      }
      for (const product of updated.products) {
        requireRule(
          product.stock === (vehicle.get(product.sku) ?? 0),
          `Vehicle stock changed for ${product.sku} (${product.name}). Expected ${vehicle.get(product.sku) ?? 0}, ERPNext has ${product.stock}. Review the count before refreshing.`,
        )
        vehicle.delete(product.sku)
      }
      requireRule(
        [...vehicle.values()].every((count) => count === 0),
        'An allocated item is missing. Contact the warehouse.',
      )
      restoreAliases(updated, current, snapshot.queue)
      updated.sessionId = current.sessionId
      if (updated.policy?.recovery) updated.recovery = current.recovery
    }
    await this.serial(async () => {
      if (snapshot.version !== this.data.version || !canRefreshRoute(this.data.state, this.data.queue))
        return
      await this.write({ ...this.data, state: withHistory(updated, snapshot.state), lastSync: Date.now() })
      this.lastDownload = Date.now()
    })
  }
}
