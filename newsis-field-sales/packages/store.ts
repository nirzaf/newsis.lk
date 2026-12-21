import { Native, isAndroid } from '../plugins/native'
import type { State, FieldEvent, Kind, Payloads, QueueRow } from './contracts'
import { apply, newEvent, setup, requireRule } from './engine'
import { ApiError, download, push, rpc, type Session } from './client'
export type Snapshot = { state: State; version: number; queue: QueueRow[]; lastSync?: number }
export class FieldStore {
  private data!: Snapshot
  private owner: string
  private active = true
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
        this.publish({ ...saved, state })
      } else {
        const fresh = setup(await download(this.session), this.session.deviceId)
        requireRule(fresh.user === this.session.user, 'Incorrect assignment')
        await this.write({ ...saved, state: fresh, lastSync: this.session.demo ? undefined : Date.now() })
      }
    })
  }
  dispatch = <K extends Kind>(type: K, payload: Payloads[K]) =>
    this.serial(async () => {
      const event = newEvent(this.data.state, type, payload)
      const state = apply(this.data.state, event)
      await this.write(
        { ...this.data, state, queue: [...this.data.queue, { id: event.id, status: 'Pending' }] },
        event,
      )
      return event
    })
  saveDraft = (draft?: State['draft']) =>
    this.serial(() => this.write({ ...this.data, state: { ...this.data.state, draft } }))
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
    if (!this.browser) {
      await Native.sync({ retry: manual })
      await this.refresh()
      return this.updateRoute()
    }
    if (!navigator.onLine) return
    return navigator.locks.request('newsis-sales:' + this.owner, { ifAvailable: true }, async (lock) => {
      if (!lock) return
      if (this.data.state.sessionId || this.data.state.draft) {
        const access = await rpc<{ status: string }>('register', this.session, {
          deviceId: this.session.deviceId,
        })
        if (access.status !== 'Active') throw new ApiError(403, 'Device access ended. Contact your manager.')
      }
      for (const entry of this.data.queue) {
        const row = entry as QueueRow & { retryAt?: number; attempts?: number }
        if (row.status === 'Synced') continue
        if (!manual && (row.status === 'Failed' || (row.retryAt ?? 0) > Date.now())) break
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
            status: permanent ? 'Failed' : 'Pending',
            error: e instanceof ApiError ? e.message : 'Network unavailable. Retry scheduled.',
            attempts,
            retryAt: Date.now() + Math.min(900000, 2000 * 2 ** Math.min(attempts, 9)) + Math.random() * 1500,
          })
          if (e instanceof ApiError && [401, 403].includes(e.code)) throw e
          return
        }
      }
      await this.updateRoute()
    })
  }
  private async updateRoute() {
    const snapshot = this.data
    if (!snapshot.queue.every((q) => q.status === 'Synced')) return
    if (snapshot.state.sessionId || snapshot.state.draft) return
    const updated = setup(await download(this.session), this.session.deviceId)
    requireRule(updated.user === this.session.user, 'Incorrect assignment')
    await this.serial(async () => {
      if (snapshot.version !== this.data.version || !this.data.queue.every((q) => q.status === 'Synced'))
        return
      const events = snapshot.state.events
      await this.write({ ...this.data, state: { ...updated, events }, lastSync: Date.now() })
    })
  }
}
