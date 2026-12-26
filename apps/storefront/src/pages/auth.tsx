import { useState, useEffect } from "react"
import { sdk } from "@/lib/utils/sdk"
import { useLogin, useRegister } from "@/lib/hooks/use-customer"
import { useNavigate, useParams } from "@tanstack/react-router"

export function Auth({ register = false }: { register?: boolean }) {
  const [forgot, setForgot] = useState(false)
  const [isLogin, setIsLogin] = useState(!register)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [error, setError] = useState("")

  const navigate = useNavigate()
  const { countryCode } = useParams({ strict: false })
  const loginMutation = useLogin()
  const registerMutation = useRegister()

  if (forgot) {
    return (
      <Recovery
        initialEmail={email}
        onBack={() => setForgot(false)}
        onRegister={(address) => {
          setEmail(address)
          setPassword("")
          setError("")
          setIsLogin(false)
          setForgot(false)
        }}
      />
    )
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")

    try {
      if (isLogin) {
        await loginMutation.mutateAsync({ email, password })
      } else {
        await registerMutation.mutateAsync({
          email,
          password,
          first_name: firstName,
          last_name: lastName,
        })
      }
      navigate({ to: "/$countryCode/account", params: { countryCode: countryCode || "lk" } })
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Authentication failed. Please try again."
      setError(message)
    }
  }

  return (
    <div className="min-h-[60vh] flex items-center justify-center pt-32 pb-12 px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-light mb-2">
            {isLogin ? "Login to Your Account" : "Create Your Newsis Account"}
          </h1>
          <p className="text-neutral-600">
            {isLogin
              ? "Welcome back to Newsis"
              : "Join Newsis for a personalized shopping experience"}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="account-form space-y-6">
          {!isLogin && (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="firstName"
                  className="block text-sm font-medium text-neutral-700 mb-2"
                >
                  First Name
                </label>
                <input
                  id="firstName"
                  type="text"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="w-full px-4 py-2 border border-neutral-300 focus:outline-none focus:border-neutral-900"
                  placeholder="John"
                />
              </div>
              <div>
                <label
                  htmlFor="lastName"
                  className="block text-sm font-medium text-neutral-700 mb-2"
                >
                  Last Name
                </label>
                <input
                  id="lastName"
                  type="text"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="w-full px-4 py-2 border border-neutral-300 focus:outline-none focus:border-neutral-900"
                  placeholder="Doe"
                />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="email"
              className="block text-sm font-medium text-neutral-700 mb-2"
            >
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-2 border border-neutral-300 focus:outline-none focus:border-neutral-900"
              placeholder="you@example.com"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-sm font-medium text-neutral-700 mb-2"
            >
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete={isLogin ? "current-password" : "new-password"}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-2 border border-neutral-300 focus:outline-none focus:border-neutral-900"
              placeholder="Enter your password"
              minLength={8}
            />
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 text-sm">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loginMutation.isPending || registerMutation.isPending}
            className="w-full bg-neutral-900 text-white py-3 hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {loginMutation.isPending || registerMutation.isPending
              ? "Processing..."
              : isLogin
                ? "Login"
                : "Create Account"}
          </button>
        </form>

        {isLogin && (
          <button
            type="button"
            className="block mx-auto mt-5 underline"
            onClick={() => {
              setPassword("")
              setError("")
              setForgot(true)
            }}
          >
            Forgot password?
          </button>
        )}
        <div className="mt-6 text-center">
          <button
            type="button"
            onClick={() => {
              setPassword("")
              setIsLogin(!isLogin)
              setError("")
            }}
            className="text-neutral-600 hover:text-neutral-900 text-sm"
          >
            {isLogin
              ? "New here or checked out as a guest? Create an account"
              : "Already have an account? Login"}
          </button>
        </div>
      </div>
    </div>
  )
}

export function useRecoveryToken() {
  const [token, setToken] = useState("")
  useEffect(() => {
    const value = new URLSearchParams(location.hash.slice(1)).get("reset")
    if (value) {
      setToken(value)
      history.replaceState(history.state, "", location.pathname)
    }
  }, [])
  return token
}

type RecoveryProps = {
  token?: string
  initialEmail?: string
  onBack: () => void
  onRegister?: (email: string) => void
}

export function Recovery({ token, initialEmail = "", onBack, onRegister }: RecoveryProps) {
  const [email, setEmail] = useState(initialEmail)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState(false)

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const value = String(new FormData(e.currentTarget).get("value"))
    setBusy(true)
    setError(false)
    try {
      if (token) {
        await sdk.auth.updateProvider("customer", "emailpass", { password: value }, token)
      } else {
        await sdk.auth.resetPassword("customer", "emailpass", { identifier: email.trim() })
      }
      setDone(true)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mx-auto max-w-md pt-36 pb-20 px-4">
      <h1 className="mb-6">{token ? "Choose a new password" : "Reset password"}</h1>
      {done ? (
        <p role="status">
          {token
            ? "Your password has been updated."
            : "If this email has a Newsis login, check your inbox and spam folder. Only the newest reset link will work."}
        </p>
      ) : (
        <form className="account-form grid gap-4" onSubmit={submit}>
          <label>
            {token ? "New password" : "Email address"}
            {token ? (
              <input className="mt-2 border w-full p-3" name="value" required minLength={8}
                type="password" autoComplete="new-password" />
            ) : (
              <input className="mt-2 border w-full p-3" name="value" required type="email"
                autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
            )}
          </label>
          {error && (
            <p role="alert">
              {token ? "This link may have expired. Request a new link." : "Unable to submit. Please try again later."}
            </p>
          )}
          <button disabled={busy} className="bg-neutral-900 text-white py-3">
            {busy ? "Please wait…" : token ? "Update password" : "Send reset link"}
          </button>
        </form>
      )}
      {!token && onRegister && (
        <div className="mt-6 border-t border-neutral-200 pt-5">
          <h2 className="font-semibold">Checked out as a guest?</h2>
          <p className="mt-1 mb-3 text-sm text-neutral-600">
            Guest checkout sends order updates without creating a password. Create an account to set your first password.
          </p>
          <button disabled={busy} className="underline" onClick={() => onRegister(email.trim())}>
            Create an account
          </button>
        </div>
      )}
      <button disabled={busy} className="mt-5 underline" onClick={onBack}>Back to account</button>
    </section>
  )
}
