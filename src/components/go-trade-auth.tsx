import { useEffect, useState, type FormEvent } from 'react'

const SUPABASE_URL = 'https://rqcqcdlwudvbjhbtyory.supabase.co'
const SUPABASE_KEY = 'sb_publishable_R_Y4bkboQImatlhtRe6buQ_gOEnAh4F'
const SESSION_KEY = 'go-trade-v2.supabase-session'

type AuthSession = {
  access_token: string
  refresh_token: string
  expires_at?: number
  user: { id: string; email?: string }
}

async function authRequest(path: string, body?: unknown, token?: string) {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_KEY,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const message = typeof data.msg === 'string' ? data.msg : typeof data.message === 'string' ? data.message : typeof data.error_description === 'string' ? data.error_description : 'Não foi possível concluir a autenticação.'
    throw new Error(message)
  }
  return data
}

function saveSession(session: AuthSession | null) {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  else localStorage.removeItem(SESSION_KEY)
}

export function GoTradeAuth() {
  const [mode, setMode] = useState<'login' | 'signup'>('signup')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [session, setSession] = useState<AuthSession | null>(null)
  const [busy, setBusy] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    try {
      const stored = localStorage.getItem(SESSION_KEY)
      if (stored) {
        const parsed = JSON.parse(stored) as AuthSession
        if (parsed.refresh_token) {
          void authRequest('token?grant_type=refresh_token', { refresh_token: parsed.refresh_token })
            .then((next: AuthSession) => {
              if (!active) return
              saveSession(next)
              setSession(next)
            })
            .catch(() => {
              if (!active) return
              saveSession(null)
            })
            .finally(() => { if (active) setBusy(false) })
          return () => { active = false }
        }
      }
    } catch {
      saveSession(null)
    }
    setBusy(false)
    return () => { active = false }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setMessage('')
    setSubmitting(true)
    try {
      const endpoint = mode === 'signup' ? 'signup' : 'token?grant_type=password'
      const result = await authRequest(endpoint, { email: email.trim(), password })
      if (result.access_token && result.refresh_token && result.user) {
        const next = result as AuthSession
        saveSession(next)
        setSession(next)
        setPassword('')
        setMessage(mode === 'signup' ? 'Cadastro concluído. A tua conta Go Trade está ativa.' : 'Entrada efetuada com sucesso.')
      } else if (mode === 'signup') {
        setMessage('Cadastro recebido. Confirma o teu e-mail através do link enviado para concluir a ativação.')
        setMode('login')
        setPassword('')
      } else {
        throw new Error('A autenticação não devolveu uma sessão válida. Confirma o teu e-mail.')
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Ocorreu um erro. Tenta novamente.')
    } finally {
      setSubmitting(false)
    }
  }

  async function signOut() {
    setSubmitting(true)
    try {
      if (session?.access_token) await authRequest('logout', undefined, session.access_token)
    } catch {
      // Clear the local session even if the remote logout request fails.
    } finally {
      saveSession(null)
      setSession(null)
      setSubmitting(false)
      setMessage('Sessão Go Trade terminada.')
    }
  }

  return (
    <section className="panel gt-auth-panel" aria-label="Conta Go Trade">
      <div className="gt-auth-copy">
        <span className="gt-auth-kicker">CONTA GO TRADE</span>
        <h2>{session ? 'Conta ligada' : mode === 'signup' ? 'Cria a tua conta' : 'Bem-vindo de volta'}</h2>
        <p>{session ? 'A tua sessão Go Trade está ativa. A ligação à Deriv continua separada.' : 'Regista-te com e-mail e palavra-passe para aceder à tua conta Go Trade.'}</p>
        {session && <strong className="gt-auth-email">{session.user.email}</strong>}
      </div>
      {busy ? <p className="gt-auth-feedback" role="status">A verificar sessão…</p> : session ? (
        <button className="button button-outline" type="button" onClick={() => void signOut()} disabled={submitting}>Terminar sessão</button>
      ) : (
        <form className="gt-auth-form" onSubmit={(event) => void submit(event)}>
          <div className="gt-auth-fields">
            <label>E-mail<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="teuemail@exemplo.com" /></label>
            <label>Palavra-passe<input type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} minLength={6} required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Mínimo de 6 caracteres" /></label>
          </div>
          <div className="gt-auth-actions">
            <button className="button button-primary" type="submit" disabled={submitting}>{submitting ? 'A processar…' : mode === 'signup' ? 'Criar conta' : 'Entrar'}</button>
            <button className="gt-auth-switch" type="button" onClick={() => { setMode(mode === 'signup' ? 'login' : 'signup'); setMessage(''); setError('') }}>{mode === 'signup' ? 'Já tenho conta' : 'Criar nova conta'}</button>
          </div>
          {message && <p className="gt-auth-feedback" role="status">{message}</p>}
          {error && <p className="gt-auth-error" role="alert">{error}</p>}
        </form>
      )}
    </section>
  )
}
