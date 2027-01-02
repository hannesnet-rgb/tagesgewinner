import { createContext, use, useEffect, useState } from 'react'
import { cardClass, Empty } from './ui.jsx'

const SessionContext = createContext({ canSignOut: false })
export const useSession = () => use(SessionContext)

function LoginForm({ onDone }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const response = await fetch('/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      const body = await response.json()
      if (response.ok) return onDone(body)
      setError(typeof body.detail === 'string' ? body.detail : 'Anmeldung fehlgeschlagen.')
    } catch {
      setError('Der Server ist nicht erreichbar.')
    }
    setBusy(false)
  }

  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <form onSubmit={submit} className={`${cardClass} w-full max-w-sm p-6`}>
        <h1 className="text-2xl font-bold tracking-tight">Garmin-Dashboard</h1>
        {/* Benutzername nur für den Passwortmanager, der sonst nichts speichert. */}
        <input type="text" name="username" autoComplete="username" value="garmin-dashboard" readOnly hidden />
        <label className="mt-6 block text-sm text-muted" htmlFor="password">Passwort</label>
        <input
          id="password"
          type="password"
          name="password"
          autoComplete="current-password"
          required
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-describedby={error ? 'login-error' : undefined}
          className="mt-1.5 w-full rounded-xl border border-[#3a3a44] bg-bg px-4 py-3 text-base"
        />
        {error && <p id="login-error" role="alert" className="mt-3 text-sm text-amber-300">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="mt-5 w-full rounded-full bg-accent-strong py-3 font-semibold text-white transition-colors hover:bg-[#1d4fd0] disabled:opacity-70"
        >
          {busy ? 'Meldet an …' : 'Anmelden'}
        </button>
      </form>
    </main>
  )
}

export default function LoginGate({ children }) {
  const [session, setSession] = useState(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let retry
    fetch('/api/session')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setSession)
      .catch(() => {
        setSession((old) => old ?? { failed: true })
        retry = setTimeout(() => setAttempt((n) => n + 1), 5000)
      })
    return () => clearTimeout(retry)
  }, [attempt])

  useEffect(() => {
    const onSignedOut = () => setSession({ login_required: true, signed_in: false })
    window.addEventListener('signed-out', onSignedOut)
    return () => window.removeEventListener('signed-out', onSignedOut)
  }, [])

  const signOut = async () => {
    const response = await fetch('/api/session', { method: 'DELETE' }).catch(() => null)
    if (response?.ok) setSession(await response.json())
  }

  if (!session) return <Empty className="min-h-dvh">Lädt …</Empty>
  if (session.failed) return <Empty className="min-h-dvh">Der Server ist nicht erreichbar. Neuer Versuch läuft …</Empty>
  if (!session.signed_in) return <LoginForm onDone={setSession} />
  return <SessionContext value={{ canSignOut: session.login_required, signOut }}>{children}</SessionContext>
}
