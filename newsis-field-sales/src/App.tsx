import { displayError as message } from '../packages/sync-status'
import { AndroidRelease } from './AndroidRelease'
import { production } from '../packages/environment'
import { signal } from '../packages/observability'
import { Button } from '../packages/ui/button'
import { useCallback, useEffect, useRef, useState, lazy, Suspense } from 'react'
import { useForm } from '@tanstack/react-form'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  ArrowRight,
  Eye,
  EyeOff,
  MapPin,
  WifiOff,
  ShieldCheck,
  Route,
  UserRound,
  LockKeyhole,
} from 'lucide-react'
import { Native, isAndroid } from '../plugins/native'
import { login, logout, resumeBrowser, management, ApiError, type Session } from '../packages/client'
import { FieldStore, type Snapshot } from '../packages/store'
import { useExpenses } from '../packages/expenses'
import { printEvent, PrinterSettings } from '../packages/receipt'
// The web app ships these screens too, so changes there need a Field Sales web release.
import Mobile from '../apps/mobile/src/Mobile'
const Manager = lazy(() => import('../apps/management/Dashboard'))
function SignIn({ enter, notice }: { enter: (s: Session) => void; notice: string }) {
  const [show, setShow] = useState(false),
    [error, setError] = useState(notice)
  const form = useForm({
    defaultValues: { username: '', password: '' },
    onSubmit: async ({ value }) => {
      setError('')
      try {
        enter(await login(value.username.trim(), value.password))
      } catch (e) {
        // Connectivity hints can be stale even when the server just answered.
        if (e instanceof TypeError || (e as { code?: string })?.code === 'NETWORK_UNAVAILABLE') {
          setError(
            navigator.onLine
              ? 'Could not reach the sign-in service. Check your connection and try again.'
              : 'Connect to the internet to sign in.',
          )
        } else if (e instanceof Error && e.name === 'TimeoutError') {
          setError('Sign-in timed out. Please try again.')
        } else {
          setError(message(e))
        }
      }
    },
  })
  return (
    <main className="gateway">
      <section className="access">
        <header>
          <img src="/wordmark.png" alt="NEWSIS" />
          <span>Field Sales</span>
        </header>
        <div className="auth">
          <div className="pilot">
            <span />
            {production ? 'Live workspace' : 'Training workspace'}
          </div>
          <h1>Welcome back</h1>
          <p>
            {production
              ? 'Use your assigned ERPNext sales account. New devices require approval.'
              : 'Use your training account or explore a sample route.'}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void form.handleSubmit()
            }}
          >
            <form.Field name="username">
              {(f) => (
                <label>
                  Username or email
                  <div>
                    <UserRound />
                    <input
                      name="username"
                      required
                      autoCapitalize="none"
                      autoComplete="username"
                      placeholder={production ? 'ERPNext username or email' : 'Your username'}
                      value={f.state.value}
                      onChange={(e) => f.handleChange(e.target.value)}
                    />
                  </div>
                </label>
              )}
            </form.Field>
            <form.Field name="password">
              {(f) => (
                <label>
                  Password
                  <div>
                    <LockKeyhole />
                    <input
                      required
                      name="password"
                      type={show ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="Your password"
                      value={f.state.value}
                      onChange={(e) => f.handleChange(e.target.value)}
                    />
                    <button
                      type="button"
                      aria-label={show ? 'Hide password' : 'Show password'}
                      onClick={() => setShow(!show)}
                    >
                      {show ? <EyeOff /> : <Eye />}
                    </button>
                  </div>
                </label>
              )}
            </form.Field>
            {error && (
              <div className="err" role="alert">
                {error}
              </div>
            )}
            <form.Subscribe selector={(s) => s.isSubmitting}>
              {(busy) => (
                <Button className="submit" type="submit" disabled={busy}>
                  {busy ? 'Signing in…' : 'Sign in'}
                  <ArrowRight />
                </Button>
              )}
            </form.Subscribe>
          </form>
          {production && (
            <a
              className="block py-3 text-center underline"
              href="https://portal.newsis.lk/login#forgot"
              target="_blank"
              rel="noopener noreferrer"
            >
              Forgot password?
            </a>
          )}
          {isAndroid && (
            <a
              className="block py-3 text-center underline"
              href={production ? 'https://sales.newsis.lk/#supervisor-reports' : 'https://saledemo.newsis.lk/#supervisor-reports'}
              target="_blank"
              rel="noopener noreferrer"
            >
              Supervisor reports · Sign in via browser
            </a>
          )}
          {production && <AndroidRelease />}
          {!production && (
            <div className="try">
              <button
                type="button"
                onClick={() =>
                  enter({
                    user: 'training',
                    roles: [],
                    demo: true,
                    expiresAt: Date.now() + 8 * 3600000,
                    deviceId: 'sample-device',
                  })
                }
              >
                <Route size={18} />
                Try a sample route
              </button>
              <p>Practice with sample data. Nothing posts to ERPNext.</p>
            </div>
          )}
        </div>
        <footer>
          <ShieldCheck size={16} /> NEWSIS Ceylon Herbal (Pvt) Ltd
        </footer>
      </section>
      <aside aria-label="NEWSIS product range">
        <div>
          <span>
            <MapPin size={16} /> Kandy, Sri Lanka
          </span>
          <h2>Field Sales</h2>
          <p>Manage routes, attendance and daily sales.</p>
        </div>
      </aside>
    </main>
  )
}
function Rep({ session, exit }: { session: Session; exit: (msg?: string) => Promise<void> }) {
  const expenses = useExpenses(session)
  const [snapshot, set] = useState<Snapshot>(),
    [err, show] = useState(''),
    [syncing, busy] = useState(false)
  const [online, network] = useState(navigator.onLine)
  const [store] = useState(() => new FieldStore(session, set))
  const running = useRef(false)
  const committedWake = useRef(false)
  const observedTail = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (session.demo || !production) return
    const error = () => signal('exception', true)
    window.addEventListener('error', error)
    window.addEventListener('unhandledrejection', error)
    return () => {
      window.removeEventListener('error', error)
      window.removeEventListener('unhandledrejection', error)
    }
  }, [session.demo])
  const backlog = snapshot?.queue.filter((row) => row.status !== 'Synced').length
  useEffect(() => {
    if (!session.demo && online && backlog !== undefined) signal('pending', false, backlog)
  }, [session.demo, online, backlog])
  const sync = useCallback(
    async (manual = true, banksOnly = false, newCommit = false) => {
      if (session.demo) {
        if (manual) show('Sample data stays on this device.')
        return
      }
      if (running.current) {
        // The current outbox pass captures a batch. A transaction committed
        // while it is busy must get a follow-up, not lose its observer wake.
        if (newCommit) committedWake.current = true
        return
      }
      running.current = true
      let onlyBanks = banksOnly
      let explicit = manual
      try {
        do {
          committedWake.current = false
          if (onlyBanks) await store.refreshBanks()
          else {
            busy(true)
            const before = store.lastConfirmedSync()
            await store.sync(explicit)
            if (navigator.onLine && store.lastConfirmedSync() !== before && !store.hasPendingUploads()) signal('sync')
            show(store.routeRefreshNotice())
          }
          // A follow-up for a new durable event is automatic, never manual
          // authority to bypass an existing review or retry deadline.
          onlyBanks = false
          explicit = false
        } while (committedWake.current && navigator.onLine)
      } catch (e) {
        signal('sync', true)
        if ((e as { code?: unknown })?.code === 'AUTH_REQUIRED')
          await exit('Sign in to resume. Saved transactions are retained.')
        else if (e instanceof ApiError && [401, 403].includes(e.code)) await exit(e.message)
        else if (!onlyBanks) show(message(e))
      } finally {
        committedWake.current = false
        running.current = false
        busy(false)
      }
    },
    [store, session, exit],
  )
  useEffect(() => {
    void store
      .initialize()
      .then(() => {
        if (navigator.onLine) void sync(false)
      })
      .catch((e) => {
        if (e?.code === 'AUTH_REQUIRED' || e?.code === 403 || e?.code === 401) void exit(message(e))
        else show(message(e))
      })
    const onlineNow = () => {
      network(navigator.onLine)
      if (navigator.onLine) void sync(false)
    }
    window.addEventListener('online', onlineNow)
    window.addEventListener('offline', onlineNow)
    const poll = () => {
      // Do not consume the 15-minute idle-download slot while another pass
      // is running; the next foreground check can claim it instead.
      if (isAndroid && !session.demo && (!navigator.onLine || (!store.canPollTransfers() &&
          (running.current || !store.claimIdleRouteDownload())))) {
        void store.refresh().then(() => {
          if (navigator.onLine) void sync(false, !store.hasPendingUploads())
        }).catch(error => {
          if (error?.code === 'AUTH_REQUIRED') void exit('Sign in to resume. Saved transactions are retained.')
          else show('Unable to read saved work. Keep this device and contact support.')
        })
      } else if (navigator.onLine) void sync(false)
    }
    const resume = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) poll()
    }
    document.addEventListener('visibilitychange', resume)
    const timer = setInterval(poll, 15000)
    return () => {
      store.stop()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', onlineNow)
      window.removeEventListener('offline', onlineNow)
    }
  }, [store, sync, exit, session.demo])
  const tail = snapshot?.queue.at(-1)
  const tailId = tail?.id ?? ''
  const pending = tail?.status === 'Pending'
  const ready = !!snapshot
  useEffect(() => {
    if (!ready) return
    const previous = observedTail.current
    observedTail.current = tailId
    // Initial/resumed work is handled by initialize and reconnect. Only a
    // distinct newly committed queue identity requests an immediate follow-up;
    // status transitions on the same ID must never create a retry loop.
    if (previous !== undefined && previous !== tailId && pending && navigator.onLine)
      void sync(false, false, true)
  }, [ready, tailId, pending, sync])
  return (
    <>
      {err && (
        <div className="notice" role="alert">
          <WifiOff size={16} />
          {err}
          <button type="button" onClick={() => (snapshot ? show('') : exit())}>
            {snapshot ? 'Dismiss' : 'Sign out'}
          </button>
        </div>
      )}
      {snapshot ? (
        <Mobile
          {...snapshot}
          expenses={expenses}
          demo={!!session.demo}
          syncing={syncing}
          online={online}
          logout={() => exit()}
          print={async (id, copy, kind) => {
            try {
              return await printEvent(snapshot, id, copy, kind)
            } catch (error) {
              if (!session.demo) signal('print', true)
              throw error
            }
          }}
          sync={() => sync()}
          chooseRoute={store.chooseRoute}
          dispatch={store.dispatch}
          saveDraft={store.saveDraft}
          recoverDraft={store.recoverDraft}
          printerSettings={<PrinterSettings paperWidth={snapshot.state.policy?.paperWidth} />}
        />
      ) : (
        !err && (
          <p className="waiting" role="status">
            Opening your route…
          </p>
        )
      )}
    </>
  )
}
export default function App() {
  const [session, enter] = useState<Session>(),
    [notice, tell] = useState(''),
    [ready, setReady] = useState(false)
  const [client] = useState(() => new QueryClient())
  const startup = useRef<Promise<Session | undefined> | null>(null)
  useEffect(() => {
    let mounted = true
    startup.current ??= isAndroid ? Native.resume() : resumeBrowser()
    void startup.current
      .then((s) => {
        if (mounted && s && s.expiresAt > Date.now()) enter(s)
      })
      .catch((error) => {
        if (mounted && !isAndroid)
          tell(
            error instanceof TypeError || error?.name === 'TimeoutError'
              ? 'Reconnect and refresh to resume your session.'
              : message(error),
          )
      })
      .finally(() => {
        if (mounted) {
          startup.current = null
          setReady(true)
        }
      })
    return () => {
      mounted = false
    }
  }, [])
  const exit = useCallback(
    async (msg = '') => {
      enter(undefined)
      client.clear()
      tell(msg)
      if (session)
        try {
          await logout(session)
        } catch {
          tell('Device locked. Reconnect to end the server session.')
        }
    },
    [session, client],
  )
  useEffect(() => {
    if (!session) return
    // Browser timers overflow at about 24.8 days. Recheck after sleep as well.
    let timer: ReturnType<typeof setTimeout>
    const checkExpiry = () => {
      clearTimeout(timer)
      const remaining = session.expiresAt - Date.now()
      if (remaining <= 0) void exit('Session expired. Your saved work is retained.')
      else timer = setTimeout(checkExpiry, Math.min(remaining, 86400000))
    }
    checkExpiry()
    document.addEventListener('visibilitychange', checkExpiry)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', checkExpiry)
    }
  }, [session, exit])
  if (!ready) return <p className="waiting">Opening Field Sales…</p>
  if (!session) return <SignIn enter={enter} notice={notice} />
  if (management(session))
    return (
      <QueryClientProvider client={client}>
        <Suspense fallback={<p className="waiting">Loading management…</p>}>
          <Manager session={session} logout={() => exit()} />
        </Suspense>
      </QueryClientProvider>
    )
  return <Rep session={session} exit={exit} />
}
