import { Native, isAndroid } from '../plugins/native'
import type { State, FieldEvent, Kind, Payloads, QueueRow } from './contracts'
import { apply, newEvent, setup, requireRule } from './engine'
import { ApiError, download, push, rpc, sample, type Session } from './client'
export type Snapshot = { state: State; version: number; queue: QueueRow[]; lastSync?: number }
export class FieldStore {
  private data!: Snapshot
  private owner: string
  private active = true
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
  private async read() {
    return this.browser ? (await import('./browser-store')).loadBrowser(this.owner) : Native.load()
  }
  private async write(next: Snapshot, event?: FieldEvent) {
    this.check()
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
      const state: State | null = saved.state ? JSON.parse(saved.state) : null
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
        this.publish({ ...saved, state })
      } else {
        const fresh = setup(await download(this.session), this.session.deviceId)
        requireRule(fresh.user === this.session.user, 'Incorrect assignment')
        await this.write({ ...saved, state: fresh, lastSync: this.session.demo ? undefined : Date.now() })
        this.lastDownload = Date.now()
      }
    })
  }
  dispatch = <K extends Kind>(type: K, payload: Payloads[K]) =>
    this.serial(async () => {
      if (type === 'checkin' && (this.data.state.routes?.length ?? 0) > 1)
        requireRule(
          (payload as Payloads['checkin']).route === this.data.state.route,
          'Confirm today’s route again.',
        )
      const event = newEvent(this.data.state, type, payload)
      const state = apply(this.data.state, event)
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
        !state.sessionId && state.routes?.includes(name),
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
      await this.write({ ...this.data, state: { ...fresh, events: state.events }, lastSync: Date.now() })
      this.lastDownload = Date.now()
    })
  saveDraft = (draft?: State['draft']) =>
    this.serial(() => {
      requireRule(!this.data.state.readOnly, 'Posting disabled')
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
  async refresh() {
    if (this.browser) return
    return this.serial(async () => {
      const latest = await Native.load()
      if (latest.version === this.data.version)
        this.publish({ ...this.data, queue: latest.queue, lastSync: latest.lastSync })
    })
  }
  async sync(manual = false) {
    if (this.session.demo) return
    // During a shift, a manual refresh is safe only after every posting has
    // already been acknowledged. Never rebase a draft or a pending invoice.
    const settled = this.data.queue.every((q) => q.status === 'Synced')
    const refreshShift = manual && settled
    // Keep the lightweight device check frequent. Full invoice histories can
    // be large so only download on request, first contact, closing or expiry.
    const shouldDownload = manual || !settled || Date.now() - this.lastDownload >= 15 * 60_000
    if (!this.browser) {
      await Native.sync({ retry: manual })
      await this.refresh()
      if (shouldDownload) await this.updateRoute(refreshShift)
      return
    }
    if (!navigator.onLine) return
    return navigator.locks.request('newsis-sales:' + this.owner, { ifAvailable: true }, async (lock) => {
      if (!lock) return
      const access = await rpc<{ status: string; readOnly?: boolean }>('register', this.session, {
        deviceId: this.session.deviceId,
      })
      if (access.status !== 'Active') throw new ApiError(403, 'Device access ended. Contact your manager.')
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
      for (const entry of this.data.queue) {
        const row = entry as QueueRow & { retryAt?: number; attempts?: number }
        if (row.status === 'Synced') continue
        if (
          !manual &&
          (row.status === 'Failed' || row.status === 'Conflict' || (row.retryAt ?? 0) > Date.now())
        )
          break
        const event = this.data.state.events.find((e) => e.id === row.id)
        requireRule(event, 'Transaction payload unavailable. Contact support.')
        const change = (patch: Partial<typeof row>) =>
          this.serial(() =>
            this.write({
              ...this.data,
              lastSync: patch.status === 'Synced' ? Date.now() : this.data.lastSync,
              queue: this.data.queue.map((x) => (x.id === row.id ? { ...x, ...patch } : x)),
            }),
          )
        await change({ status: 'Syncing' })
        try {
          const response = await push(this.session, event)
          requireRule(response?.reference, 'ERPNext did not confirm a reference.')
          await change({ status: 'Synced', reference: response.reference, error: undefined })
        } catch (e) {
          const permanent = e instanceof ApiError && e.code < 500 && ![408, 429].includes(e.code)
          const attempts = (row.attempts ?? 0) + 1
          await change({
            status: e instanceof ApiError && e.code === 409 ? 'Conflict' : permanent ? 'Failed' : 'Pending',
            error: e instanceof ApiError ? e.message : 'Network unavailable. Retry scheduled.',
            attempts,
            retryAt: Date.now() + Math.min(900000, 2000 * 2 ** Math.min(attempts, 9)) + Math.random() * 1500,
          })
          if (e instanceof ApiError && [401, 403].includes(e.code)) throw e
          return
        }
      }
      if (shouldDownload) await this.updateRoute(refreshShift)
    })
  }
  private async updateRoute(refreshShift: boolean) {
    const snapshot = this.data
    if (!snapshot.queue.every((q) => q.status === 'Synced')) return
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
        updated.route === current.route &&
          updated.warehouse === current.warehouse &&
          updated.salesperson === current.salesperson,
        'Assignment changed. Contact your manager before continuing.',
      )
      const vehicle = new Map(current.products.map((item) => [item.sku, item.stock]))
      for (const product of updated.products) {
        requireRule(
          product.stock === (vehicle.get(product.sku) ?? 0),
          'Vehicle stock changed. Review the count before refreshing.',
        )
        vehicle.delete(product.sku)
      }
      requireRule(
        [...vehicle.values()].every((count) => count === 0),
        'An allocated item is missing. Contact the warehouse.',
      )
      // Keep on-screen UUIDs usable after the server assigns permanent names.
      const references = new Map(snapshot.queue.map((row) => [row.id, row.reference]))
      const aliases = (ids: string[]) => new Map(ids.map((id) => [references.get(id) ?? id, id]))
      const customers = aliases(current.customers.map((c) => c.id))
      const invoices = aliases(current.invoices.map((i) => i.id))
      for (const product of updated.products) {
        if (product.customerPrices)
          product.customerPrices = Object.fromEntries(
            Object.entries(product.customerPrices).map(([id, price]) => [customers.get(id) ?? id, price]),
          )
      }
      for (const shop of updated.customers) shop.id = customers.get(shop.id) ?? shop.id
      for (const invoice of updated.invoices) {
        invoice.customerId = customers.get(invoice.customerId) ?? invoice.customerId
        invoice.id = invoices.get(invoice.id) ?? invoice.id
      }
      updated.sessionId = current.sessionId
      if (updated.policy?.recovery) updated.recovery = current.recovery
    }
    await this.serial(async () => {
      if (snapshot.version !== this.data.version || !this.data.queue.every((q) => q.status === 'Synced'))
        return
      const events = snapshot.state.events
      await this.write({ ...this.data, state: { ...updated, events }, lastSync: Date.now() })
      this.lastDownload = Date.now()
    })
  }
}
