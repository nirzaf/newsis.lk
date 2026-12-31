import { reconcileCancellations } from './invoice-cancellations'
import { backoff, drainBrowser, pauseFor } from './web-outbox'
import { canRefreshRoute, confirmedReference, validReference } from './confirmation'
import { bankDirectorySchema } from './policy'
import { signal } from './observability'
import { displayError } from './sync-status'
import { Native, isAndroid, type NativeSnapshot } from '../plugins/native'
import type { State, FieldEvent, Kind, Payloads, QueueRow, SyncHealth } from './contracts'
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
import { ApiError, download, rpc, sample, type Session } from './client'
export type Snapshot = { state: RecoveryState; version: number; queue: QueueRow[]; lastSync?: number; syncHealth?: SyncHealth }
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

export class FieldStore {
  private data!: Snapshot
  private owner: string
  private active = true
  private access?: Registration
  private window?: RecoveryState['workWindow']
  private lastDownload = 0
  private lastAutomaticShiftAttempt = 0
  private lastIdleRouteCheck = 0
  private automaticShiftFailures = 0
  private routeRefreshError?: { error: unknown }
  private browser: boolean
  private chain = Promise.resolve()
  private running?: Promise<void>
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
  private decode(saved: NativeSnapshot): RecoveryState {
    const damaged = 'Saved work is incomplete. Keep this device and contact support.'
    let state: RecoveryState
    try {
      state = JSON.parse(saved.state ?? 'null')
    } catch {
      throw Error(damaged)
    }
    requireRule(state && Array.isArray(state.events) && Array.isArray(state.products) &&
      Array.isArray(state.customers) && Array.isArray(state.invoices) && Array.isArray(saved.queue) &&
      state.events.every(e => e?.id && e.payload && typeof e.payload === 'object') &&
      new Set(state.events.map(e => e.id)).size === state.events.length &&
      saved.queue.every(q => q?.id && ['Pending','Syncing','Failed','Synced','Conflict'].includes(q.status)) &&
      new Set(saved.queue.map(q => q.id)).size === saved.queue.length, damaged)
    requireRule(state.user === this.session.user && state.deviceId === this.session.deviceId, 'Wrong local account')
    return state
  }
  private publish(snapshot: Snapshot) {
    if (snapshot.queue.some(q => q.status === 'Synced' && !confirmedReference(q))) {
      snapshot = { ...snapshot, queue: snapshot.queue.map(q => q.status === 'Synced' && !confirmedReference(q)
        ? { ...q, status: 'Failed', issue: 'damaged',
          error: 'Receipt missing. Keep the original record and contact support before retrying.' } : q) }
    }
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
      if ((error instanceof ApiError && ([401, 403, 429].includes(error.code) || error.retryAt)) ||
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
    if (!access || typeof access.status !== 'string' ||
        [access.approvedIds, access.pendingIds].some(ids => ids !== undefined &&
          (!Array.isArray(ids) || ids.some(id => !validReference(id)) || new Set(ids).size !== ids.length)) ||
        [access.recovery, access.readOnly, access.invoiceChanges].some(flag => flag !== undefined && typeof flag !== 'boolean') ||
        (access.openSession != null && !validReference(access.openSession)) ||
        (access.transferRevision !== undefined && (typeof access.transferRevision !== 'string' ||
          access.transferRevision.length > 194)) ||
        (access.offlinePermit !== undefined && (typeof access.offlinePermit !== 'string' ||
          !access.offlinePermit.trim() || access.offlinePermit.length > 2048)) ||
        (access.offlineHours !== undefined && (!Number.isInteger(access.offlineHours) ||
          access.offlineHours < 1 || access.offlineHours > 12)))
      throw new ApiError(502, 'Device check incomplete. Please retry later.')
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
      requireRule(saved.state || (saved.version === 0 && !saved.queue.length),
        'Saved work could not be opened. Keep the app data and contact support.')
      const state: RecoveryState | null = saved.state ? this.decode(saved) : null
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
        if ((this.session.readOnly || this.access?.readOnly) && !state.readOnly) {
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
        this.data.queue.every(confirmedReference)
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
        this.data.queue.every((q) => confirmedReference(q) || ids.includes(q.id)),
      'Pending recovery needs an approved device with no separate draft or unsynced work.',
    )
    for (const id of missing) {
      if (!this.browser) {
        await Native.restorePending({ version: this.data.version, eventId: id })
        const saved = await Native.load()
        requireRule(saved.state, 'Pending recovery failed. Reconnect and sync.')
        this.publish({ ...saved, state: this.decode(saved) })
        continue
      }
      const result = await rpc<{ event: FieldEvent; state: string }>('restore_pending', this.session, {
        deviceId: this.session.deviceId,
        eventId: id,
      })
      const event = result.event
      const current = this.data.state
      requireRule(
        ['Saved', 'Approved', 'Pending', 'Rejected'].includes(result.state) &&
          event?.id === id && event.deviceId === current.deviceId && !!event.sessionId &&
          !!event.payload && typeof event.payload === 'object' && !current.events.some((e) => e.id === id),
        'Unexpected recovery record. Ask your supervisor.',
      )
      const conflict = ['Pending', 'Rejected'].includes(result.state)
      await this.write({
        ...this.data,
        state: { ...current, events: [...current.events, event], pendingRecovery: true },
        queue: [...this.data.queue, { id, status: conflict ? 'Conflict' : 'Pending', backedUp: true,
          issue: result.state === 'Rejected' ? 'rejected' : conflict ? 'review' : undefined }],
      })
    }
  }
  private async finishRecovery() {
    if (!this.data.state.pendingRecovery || this.data.queue.some(q => !confirmedReference(q))) return false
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
    requireRule(!state.readOnly && !this.access?.readOnly, 'Posting disabled. Sync first.')
    const pause = this.data.syncHealth
    let online = navigator.onLine && !(pause?.serverLimit && pause.retryAt > Date.now())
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
      const transaction = ['sale', 'order', 'payment', 'return', 'transfer', 'load', 'bottle_transfer'].includes(type)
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
        !state.draft && queue.every(confirmedReference),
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
      this.routeRefreshError = undefined
      this.automaticShiftFailures = 0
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
  private async holdReadOnly(access: Registration, shouldDownload: boolean) {
    if (access.readOnly || this.data.state.readOnly) {
      // Never replace an open shift, draft or outbox with a financial-data-free catalogue.
      const held = await this.serial(async () => {
        const { state, queue } = this.data
        const busy = !!state.sessionId || !!state.draft || queue.some((q) => !confirmedReference(q))
        if ((access.readOnly && !state.readOnly) || (busy && state.readOnly && access.readOnly === false))
          await this.write({ ...this.data, state: { ...state, readOnly: access.readOnly } })
        return busy
      })
      if (!held) {
        if (!access.readOnly || shouldDownload) await this.updateRoute(false)
        return true
      }
      if (this.data.state.readOnly) return true
    }
    return false
  }
  async refreshBanks() {
    if (this.data?.syncHealth?.serverLimit && this.data.syncHealth.retryAt > Date.now()) return
    const access = await this.registration()
    if (await this.holdReadOnly(access, false)) return
    await this.pollCancellations(access)
    await this.serial(() => this.saveBanks(access))
  }
  async refresh() {
    if (this.browser || !this.data) return
    return this.serial(async () => {
      const latest = await Native.load()
      if (latest.version === this.data.version)
        this.publish({ ...this.data, queue: latest.queue, lastSync: latest.lastSync, syncHealth: latest.syncHealth })
      else if (latest.version > this.data.version && latest.state) {
        const state = this.decode(latest)
        this.publish({ ...latest, state })
      }
      const updated = withBanks(this.data.state, latest.bankDirectory)
      if (updated !== this.data.state) await this.write({ ...this.data, state: updated })
    })
  }
  lastConfirmedSync() {
    return this.data?.lastSync
  }
  routeRefreshNotice() {
    return this.routeRefreshError
      ? displayError(this.routeRefreshError.error, 'Route data is still out of date. Check Sync activity and retry when eligible.')
      : ''
  }
  hasPendingUploads() {
    return !!this.data?.queue.some(q => !confirmedReference(q))
  }
  canPollTransfers() {
    return !!this.data?.state.sessionId && !this.data.state.draft && !this.data.state.pendingRecovery &&
      canRefreshRoute(this.data.state, this.data.queue)
  }
  // Between shifts the browser downloads a settled route every 15 minutes.
  // Android foreground polls otherwise refresh only bank choices, so ask for a
  // full pass on the same schedule. A failed download waits for the next slot.
  claimIdleRouteDownload() {
    const snapshot = this.data
    if (!snapshot || this.session.demo || snapshot.state.sessionId || snapshot.state.draft ||
        snapshot.state.pendingRecovery || !canRefreshRoute(snapshot.state, snapshot.queue)) return false
    const now = Date.now()
    if (snapshot.syncHealth?.serverLimit && snapshot.syncHealth.retryAt > now) return false
    if (now - Math.max(this.lastDownload, this.lastIdleRouteCheck) < 15 * 60_000) return false
    this.lastIdleRouteCheck = now
    return true
  }
  sync(manual = false): Promise<void> {
    if (!this.data || this.session.demo) return Promise.resolve()
    if (!this.running) this.running = this.syncOnce(manual).finally(() => { this.running = undefined })
    return this.running
  }
  private async syncOnce(manual: boolean) {
    this.check()
    // Never rebase work that was pending when this pass started.
    const settled = !this.hasPendingUploads()
    const shift = this.canPollTransfers() ? this.data.state.sessionId : null
    const shouldDownload = manual || !settled || Date.now() - this.lastDownload >= 15 * 60_000
    // A settled shift needs fresh balances and inspection decisions even when
    // the server reports no material transfer. Reuse the accepted snapshot age
    // across app restarts, not lastSync (an upload can advance that timestamp).
    // Keep failed timer-driven downloads bounded without delaying manual sync
    // or the existing prompt reaction to an explicit transfer revision.
    const now = Date.now()
    const lastShiftPull = Math.max(
      this.lastDownload, this.lastAutomaticShiftAttempt,
      Math.min(now, this.data.state.downloadedAt ?? 0),
    )
    // Back off repeated automatic failures (1, 2, 4, 8, then 15 minutes) so a
    // stock conflict that waits for the warehouse does not pull the full route
    // every minute for the rest of the shift.
    const shiftInterval = Math.min(60_000 * 2 ** this.automaticShiftFailures, 15 * 60_000)
    const activeShiftDue = !!shift && now - lastShiftPull >= shiftInterval
    // A matching registration hint can trigger a download but never supplies a stock count.
    const refresh = async (access?: Registration) => {
      const previous = this.data.state.policy?.returnStock
      const revision = previous?.sessionId === shift ? previous?.transferRevision : undefined
      const changed = shift && shift === this.data.state.sessionId && access?.openSession === shift &&
        !access.readOnly && access.transferRevision !== undefined && access.transferRevision !== (revision ?? '')
      const refreshShift = !!shift && shift === this.data.state.sessionId && (manual || !!changed || activeShiftDue)
      if (!refreshShift && (!shouldDownload || this.data.state.sessionId)) return
      const automatic = !manual && !changed && activeShiftDue
      if (automatic) this.lastAutomaticShiftAttempt = Date.now()
      try {
        await this.updateRoute(refreshShift)
      } catch (error) {
        // A routine registration poll is not confirmation that a rejected
        // route snapshot is current. Keep the safe notice until a pull succeeds.
        if (refreshShift) this.routeRefreshError = { error }
        if (automatic) this.automaticShiftFailures = Math.min(this.automaticShiftFailures + 1, 4)
        throw error
      }
    }
    if (!this.browser) {
      const pause = this.data.syncHealth
      if (pause?.serverLimit && pause.retryAt > Date.now()) return
      const access = this.data.state.policy?.version !== undefined ? await this.registration() : undefined
      if (access && await this.holdReadOnly(access, shouldDownload)) return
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
    // A second tab can win the retry timer. Wait for its commit and read
    // its receipt on this pass. Never steal a lock during another upload.
    const waiting = AbortSignal.timeout(5000)
    return navigator.locks.request('newsis-sales:' + this.owner, { signal: waiting }, async () => {
      // Another tab may have committed or received an acknowledgement while
      // holding the lock. Never replay its stale pre-approval snapshot.
      await this.serial(async () => {
        const saved = await this.read()
        if (saved.version <= this.data.version) return
        const state = this.decode(saved)
        this.publish({ ...saved, state })
      })
      const pause = this.data.syncHealth
      if (pause && pause.retryAt > Date.now() && (pause.serverLimit || (!manual && pause.lastAttempt <= Date.now()))) return
      try {
        await this.browserPass(manual, shouldDownload, refresh)
      } catch (err) {
        const attempts = (pause?.attempts ?? 0) + 1
        const retry = pauseFor(err, attempts) ??
          ((err instanceof ApiError && (err.code >= 500 || err.code === 408)) ||
            err instanceof TypeError || (err instanceof DOMException && err.name === 'TimeoutError')
            ? { lastAttempt: Date.now(), attempts, retryAt: backoff(attempts), serverLimit: false } : undefined)
        if (retry) await this.serial(() => this.write({ ...this.data, syncHealth: retry }))
        throw err
      }
    }).catch(error => {
      // Another tab still owns the drain. The next foreground poll can resume.
      if (waiting.aborted && error === waiting.reason) return
      throw error
    })
  }
  private async browserPass(manual: boolean, shouldDownload: boolean, refresh: (access?: Registration) => Promise<void>) {
    const access = await this.registration()
    if (this.data.syncHealth) await this.serial(() => this.write({ ...this.data, syncHealth: undefined }))
    await this.pollCancellations(access)
    if (await this.holdReadOnly(access, shouldDownload)) return
    await this.serial(async () => {
      await this.saveBanks(access)
      await this.restore(access)
      const { state, queue } = this.data
      const retained = expireEvidence(state, queue)
      if (retained !== state || (this.window && this.window.at - (state.workWindow?.at ?? 0) >= 60_000))
        await this.write({ ...this.data, state: retained })
    })
    await drainBrowser(this.session, access, this.data.queue, this.data.state.events, manual,
      (id, patch, pause) => this.serial(() => this.write({
        ...this.data,
        syncHealth: pause ?? this.data.syncHealth,
        lastSync: patch.status === 'Synced' ? Date.now() : this.data.lastSync,
        queue: this.data.queue.map(q => q.id === id ? { ...q, ...patch } : q),
      })), () => this.check())
    if (this.data.syncHealth || await this.finishRecovery()) return
    await refresh(access)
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
      this.routeRefreshError = undefined
      this.automaticShiftFailures = 0
    })
  }
}
