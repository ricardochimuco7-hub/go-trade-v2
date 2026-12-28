import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { startUserDataSync } from '../lib/user-data-sync'
import { BrandMark } from './brand-mark'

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
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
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
export function GoTradeAccessGate({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<'login' | 'signup'>('signup')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [session, setSession] = useState<AuthSession | null>(null)
  const [busy, setBusy] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!session) return
    return startUserDataSync(session)
  }, [session])

  useEffect(() => {
    let active = true
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const accessToken = params.get('access_token')
    const refreshToken = params.get('refresh_token')
    const isSignupConfirmation = Boolean(accessToken && refreshToken && params.get('type') === 'signup')

    void (async () => {
      try {
        // Do not race the fresh confirmation tokens against a refresh of an older stored session.
        if (isSignupConfirmation && accessToken && refreshToken) {
          const user = await authRequest('user', undefined, accessToken)
          if (!active) return
          const next: AuthSession = {
            access_token: accessToken,
            refresh_token: refreshToken,
            expires_at: Number(params.get('expires_at') || 0) || undefined,
            user,
          }
          saveSession(next)
          setSession(next)
          window.history.replaceState({}, document.title, window.location.pathname + window.location.search)
          setMessage('E-mail confirmado. A tua conta Go Trade está ativa.')
          return
        }

        const stored = localStorage.getItem(SESSION_KEY)
        if (stored) {
          const parsed = JSON.parse(stored) as AuthSession
          if (parsed.refresh_token) {
            const next = await authRequest('token?grant_type=refresh_token', { refresh_token: parsed.refresh_token }) as AuthSession
            if (!active) return
            if (!next.access_token || !next.refresh_token || !next.user?.id || next.user.id !== parsed.user?.id) {
              throw new Error('A sessão renovada não corresponde à conta atual.')
            }
            saveSession(next)
            setSession(next)
          } else saveSession(null)
        }
      } catch (cause) {
        if (active) {
          saveSession(null)
          if (isSignupConfirmation) setError('O e-mail foi confirmado, mas não foi possível iniciar a sessão. Entra com os teus dados.')
        }
      } finally {
        if (active) setBusy(false)
      }
    })()

    return () => { active = false }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setMessage(''); setSubmitting(true)
    try {
      const endpoint = mode === 'signup' ? `signup?redirect_to=${encodeURIComponent(window.location.origin)}` : 'token?grant_type=password'
      const result = await authRequest(endpoint, { email: email.trim(), password })
      if (result.access_token && result.refresh_token && result.user) {
        const next = result as AuthSession; saveSession(next); setSession(next); setPassword('')
      } else if (mode === 'signup') {
        setMessage('Cadastro recebido. Confirma o teu e-mail através do link enviado. Depois volta aqui e entra com os teus dados.')
        setMode('login'); setPassword('')
      } else throw new Error('A autenticação não devolveu uma sessão válida. Confirma o teu e-mail.')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Ocorreu um erro. Tenta novamente.') }
    finally { setSubmitting(false) }
  }
  if (busy) return <main className="gt-auth-screen"><section className="gt-auth-card"><p className="gt-auth-feedback" role="status">A verificar a tua conta Go Trade…</p></section></main>
  if (!session) return (
    <main className="gt-auth-screen">
      <section className="gt-auth-card panel" aria-label="Acesso à Go Trade">
        <div className="gt-auth-brand"><span className="brand-icon"><BrandMark /></span><span>GO <strong>TRADE</strong></span><small>Camila</small></div>
        <div className="gt-auth-copy"><span className="gt-auth-kicker">CONTA GO TRADE · ACESSO SEGURO</span><h1>{mode === 'signup' ? 'Cria a tua conta' : 'Bem-vindo de volta'}</h1><p>{mode === 'signup' ? 'Cria a tua conta para desbloquear o painel, as estratégias e todas as ferramentas Go Trade.' : 'Entra na tua conta Go Trade para continuares.'}</p></div>
        <form className="gt-auth-form" onSubmit={(event) => void submit(event)}>
          <div className="gt-auth-fields">
            <label>E-mail<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="teuemail@exemplo.com" /></label>
            <label>Palavra-passe<input type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} minLength={6} required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Mínimo de 6 caracteres" /></label>
          </div>
          <div className="gt-auth-actions">
            <button className="button button-primary" type="submit" disabled={submitting}>{submitting ? 'A processar…' : mode === 'signup' ? 'Criar conta e continuar' : 'Entrar na plataforma'}</button>
            <button className="gt-auth-switch" type="button" onClick={() => { setMode(mode === 'signup' ? 'login' : 'signup'); setMessage(''); setError('') }}>{mode === 'signup' ? 'Já tenho conta? Entrar' : 'Ainda não tenho conta? Criar conta'}</button>
          </div>
          {message && <p className="gt-auth-feedback" role="status">{message}</p>}
          {error && <p className="gt-auth-error" role="alert">{error}</p>}
        </form>
        <p className="gt-auth-footnote">A tua conta Go Trade é independente da conta Deriv. Primeiro entra na Go Trade; depois poderás ligar a Deriv.</p>
      </section>
    </main>
  )
  return <>{children}</>
}
