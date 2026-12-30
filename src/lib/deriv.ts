// OAuth client ID is public configuration; PKCE does not use a client secret.
export const CLIENT_ID = '35jYO9I2Yt0kuimOAGbC8'
const PRODUCTION_REDIRECT_URI = 'https://gotrade.ricardochimuco7.workers.dev'

export function getRedirectUri(origin?: string) {
  const currentOrigin = origin ?? (typeof window !== 'undefined' ? window.location.origin : '')
  if (!currentOrigin) return ''
  try {
    const parsed = new URL(currentOrigin)
    // Keep the OAuth redirect identical on the production site and its
    // Worker aliases, so the authorization code is exchanged for the same URI.
    if (parsed.hostname.endsWith('.workers.dev')) return PRODUCTION_REDIRECT_URI
    return parsed.origin
  } catch {
    return ''
  }
}
export const SYMBOL = 'R_100'
export const VOLATILITY_MARKETS = [
  { symbol: 'R_10', label: 'Volatility 10 Index' },
  { symbol: 'R_25', label: 'Volatility 25 Index' },
  { symbol: 'R_50', label: 'Volatility 50 Index' },
  { symbol: 'R_75', label: 'Volatility 75 Index' },
  { symbol: 'R_100', label: 'Volatility 100 Index' },
  { symbol: '1HZ100V', label: 'Volatility 100 (1s) Index' },
  { symbol: '1HZ75V', label: 'Volatility 75 (1s) Index' },
] as const
export type VolatilitySymbol = (typeof VOLATILITY_MARKETS)[number]['symbol']
export const MARKET_SOCKET =
  'wss://api.derivws.com/trading/v1/options/ws/public'
const ACCOUNTS_URL = 'https://api.derivws.com/trading/v1/options/accounts'
const SESSION = 'go-trade.session'
const PKCE = 'go-trade.pkce'

export type Account = {
  account_id: string
  account_type: 'demo' | 'real'
  balance: number
  currency: string
}

type Session = { access_token: string; expiresAt: number }
export type ContractType = 'CALL' | 'PUT' | 'DIGITEVEN' | 'DIGITODD' | 'DIGITMATCH' | 'DIGITDIFF'
export type Tick = { epoch: number; quote: number; pip_size: number }

export type DerivMessage = {
  req_id?: number
  msg_type?: string
  error?: { code: string }
  subscription?: { id: string }
  pip_size?: number
  tick?: Tick
  history?: { times: number[]; prices: number[] }
  balance?: { balance: number | string }
  proposal?: { id: string }
  buy?: {
    contract_id: number
    buy_price?: number | string
    balance_after?: number | string
  }
  proposal_open_contract?: {
    contract_id: number
    is_sold?: number | boolean
    profit?: number | string
    sell_time?: number
  }
}

export function readMessage(data: unknown): DerivMessage | undefined {
  if (typeof data !== 'string') return
  try {
    const message: unknown = JSON.parse(data)
    if (message && typeof message === 'object') return message as DerivMessage
  } catch {
    // Ignore frames that are not Deriv's JSON messages.
  }
}

export function send(socket: WebSocket, message: Record<string, unknown>) {
  socket.send(JSON.stringify(message))
}

function randomString(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

export async function signIn() {
  const redirectUri = getRedirectUri()
  if (!redirectUri) throw new Error('Não foi possível determinar o endereço de acesso.')

  const verifier = randomString(crypto.getRandomValues(new Uint8Array(32)))
  const state = randomString(crypto.getRandomValues(new Uint8Array(32)))
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(verifier),
  )
  const attempt = JSON.stringify({ verifier, state, redirectUri, createdAt: Date.now() })
  // sessionStorage is preferred for the active tab; localStorage is a
  // recovery copy for Android browser hand-offs that return in a new tab.
  sessionStorage.setItem(PKCE, attempt)
  localStorage.setItem(PKCE, attempt)

  const url = new URL('https://auth.deriv.com/oauth2/auth')
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: redirectUri,
    scope: 'trade account_manage',
    state,
    code_challenge: randomString(new Uint8Array(digest)),
    code_challenge_method: 'S256',
  }).toString()
  window.location.assign(url)
}

export async function restoreSession(): Promise<Session | null> {
  const url = new URL(window.location.href)
  const query = url.searchParams
  const fragment = new URLSearchParams(url.hash.replace(/^#/, ''))
  const callbackParams = (name: string) => query.get(name) ?? fragment.get(name)
  const code = callbackParams('code')
  const state = callbackParams('state')
  const error = callbackParams('error')
  const errorDescription = callbackParams('error_description')
  const isCallback = Boolean(code || state || error)

  if (!isCallback) {
    const stored = sessionStorage.getItem(SESSION) ?? localStorage.getItem(SESSION)
    let session: Session | null = null
    try {
      session = stored ? JSON.parse(stored) as Session : null
    } catch {
      sessionStorage.removeItem(SESSION)
      localStorage.removeItem(SESSION)
    }
    if (session?.access_token && session.expiresAt > Date.now()) {
      // Keep both stores in sync so Android OAuth tab hand-offs can recover
      // the same authorized session in the tab the user returns to.
      sessionStorage.setItem(SESSION, JSON.stringify(session))
      localStorage.setItem(SESSION, JSON.stringify(session))
      return session
    }
    sessionStorage.removeItem(SESSION)
    localStorage.removeItem(SESSION)
    if (session) throw new Error('A sessão da Deriv expirou. Entre novamente.')
    return null
  }

  // Read the OAuth response before cleaning the URL. Some Android browser
  // hand-offs preserve callback parameters in the fragment instead of query.
  for (const name of ['code', 'state', 'error', 'error_description', 'error_uri', 'iss']) {
    query.delete(name)
    fragment.delete(name)
  }
  const cleanHash = fragment.toString()
  window.history.replaceState(
    window.history.state,
    '',
    url.pathname + (query.size ? `?${query.toString()}` : '') + (cleanHash ? `#${cleanHash}` : ''),
  )

  // Android can retain an older sessionStorage value when OAuth returns
  // through another tab. Test both copies and select only the attempt whose
  // state matches this callback; never let a stale tab shadow the new PKCE.
  const candidates = [sessionStorage.getItem(PKCE), localStorage.getItem(PKCE)]
  let attempt: { state: string; verifier: string; redirectUri?: string; createdAt?: number } | null = null
  for (const stored of candidates) {
    if (!stored) continue
    try {
      const candidate: { state?: string; verifier?: string; redirectUri?: string; createdAt?: number } = JSON.parse(stored)
      if (
        candidate?.state &&
        candidate.state === state &&
        candidate.verifier &&
        candidate.redirectUri &&
        candidate.createdAt &&
        Date.now() - candidate.createdAt >= 0 &&
        Date.now() - candidate.createdAt < 15 * 60 * 1000
      ) {
        attempt = candidate
        break
      }
    } catch {
      // Ignore malformed copies and continue checking the other storage.
    }
  }
  if (!attempt) {
    sessionStorage.removeItem(PKCE)
    localStorage.removeItem(PKCE)
    throw new Error('A autorização voltou, mas o pedido PKCE correspondente não foi encontrado. Fecha os separadores antigos da Go Trade e inicia uma nova ligação.')
  }
  if (error === 'access_denied' && attempt && (!state || state === attempt.state)) {
    throw new Error('A autorização na Deriv foi cancelada.')
  }
  if (!attempt?.state || !state || attempt.state !== state) {
    throw new Error('Não foi possível validar o retorno da Deriv. Inicia novamente a ligação.')
  }
  if (error === 'invalid_scope') {
    throw new Error('A aplicação OAuth da Deriv precisa permitir os âmbitos trade e account_manage. Ative essas permissões no painel de programador da Deriv e tente novamente.')
  }
  if (error || !code || !attempt.verifier || !attempt.redirectUri) {
    const detail = errorDescription?.replace(/[<>]/g, '').slice(0, 240)
    throw new Error(detail ? `A Deriv recusou a autorização (${error}): ${detail}` : 'A Deriv não concluiu a autorização. Entre novamente.')
  }

  const response = await fetch('/api/deriv-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code,
      verifier: attempt.verifier,
      redirectUri: attempt.redirectUri,
    }),
    signal: AbortSignal.timeout(20_000),
  })
  const token = (await response.json()) as {
    access_token?: string
    expires_in?: number
    error?: string
    error_description?: string
  }
  if (!response.ok || !token.access_token || !token.expires_in) {
    const detail = [token.error, token.error_description].filter(Boolean).join(': ').replace(/[<>]/g, '').slice(0, 240)
    throw new Error(detail || 'Não foi possível iniciar a sessão na Deriv. Entre novamente.')
  }

  const session = {
    access_token: token.access_token,
    expiresAt: Date.now() + token.expires_in * 1000,
  }
  sessionStorage.setItem(SESSION, JSON.stringify(session))
  localStorage.setItem(SESSION, JSON.stringify(session))
  sessionStorage.removeItem(PKCE)
  localStorage.removeItem(PKCE)
  return session
}

export function clearSession() {
  sessionStorage.removeItem(SESSION)
  localStorage.removeItem(SESSION)
  sessionStorage.removeItem(PKCE)
  localStorage.removeItem(PKCE)
}

export class DerivHttpError extends Error {
  public readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function accountRequest<T>(
  path: string,
  token: string,
  method: 'GET' | 'POST',
  signal: AbortSignal,
) {
  const response = await fetch(`${ACCOUNTS_URL}${path}`, {
    method,
    signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  })
  if (response.status === 401)
    throw new DerivHttpError(
      401,
      'A sessão da Deriv expirou. Saia e entre novamente.',
    )
  if (response.status === 403)
    throw new DerivHttpError(
      403,
      'A Deriv não autorizou operações nesta sessão. Verifique o acesso de negociação da conta.',
    )
  if (!response.ok)
    throw new DerivHttpError(
      response.status,
      method === 'GET'
        ? 'Não foi possível carregar as contas da Deriv.'
        : 'Não foi possível conectar a conta de negociação da Deriv.',
    )
  return ((await response.json()) as { data?: T }).data
}

export async function getAccounts(
  token: string,
  signal: AbortSignal,
): Promise<Account[]> {
  // The Options API may serialize balances as numbers or numeric strings.
  // Normalize them before validating so valid DOT accounts are not discarded.
  const payload = await accountRequest<
    Array<Partial<Account> & { status?: string }> |
    (Partial<Account> & { status?: string })
  >('', token, 'GET', signal)
  const rows = Array.isArray(payload) ? payload : payload ? [payload] : []
  return rows.flatMap((item) => {
    const balance = Number(item.balance)
    const accountId = item.account_id
    const currency = item.currency
    const accountType = item.account_type
    if (
      item.status !== 'active' ||
      (accountType !== 'demo' && accountType !== 'real') ||
      typeof accountId !== 'string' ||
      !accountId.trim() ||
      typeof currency !== 'string' ||
      !/^[a-z0-9]{2,20}$/i.test(currency) ||
      !Number.isFinite(balance)
    ) return []
    return [{
      account_id: accountId,
      account_type: accountType,
      balance,
      currency,
    }]
  })
}

async function createOptionsAccount(
  token: string,
  accountType: 'demo' | 'real',
  signal: AbortSignal,
): Promise<void> {
  const response = await fetch(ACCOUNTS_URL, {
    method: 'POST',
    signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    cache: 'no-store',
    body: JSON.stringify({
      currency: 'USD',
      group: 'row',
      account_type: accountType,
    }),
  })

  if (response.status === 401) {
    throw new DerivHttpError(
      401,
      'A sessão da Deriv expirou. Saia e entre novamente.',
    )
  }
  if (response.status === 403) {
    throw new DerivHttpError(
      403,
      'A Deriv não autorizou a criação desta conta. Confirme se a aplicação Go Trade tem a permissão account_manage ativa.',
    )
  }
  if (!response.ok) {
    throw new DerivHttpError(
      response.status,
      accountType === 'demo'
        ? 'A Deriv não conseguiu criar a conta demo automaticamente. Tente novamente ou contacte o suporte Deriv.'
        : 'A Deriv não autorizou a criação da conta real. Verifique a elegibilidade, a verificação de identidade e os requisitos da sua conta.',
    )
  }

  const payload = (await response.json()) as { data?: unknown }
  const created = Array.isArray(payload.data) ? payload.data[0] : payload.data
  if (
    !created ||
    typeof created !== 'object' ||
    !('account_id' in created) ||
    typeof created.account_id !== 'string'
  ) {
    throw new Error('A Deriv respondeu sem confirmar a criação da conta.')
  }
}

export function createDemoAccount(token: string, signal: AbortSignal) {
  return createOptionsAccount(token, 'demo', signal)
}

export function createRealAccount(token: string, signal: AbortSignal) {
  return createOptionsAccount(token, 'real', signal)
}

export async function getTradingUrl(
  account: Account,
  token: string,
  signal: AbortSignal,
) {
  const data = await accountRequest<{ url?: string }>(
    `/${encodeURIComponent(account.account_id)}/otp`,
    token,
    'POST',
    signal,
  )
  const address = data?.url
  const url = address && URL.canParse(address) ? new URL(address) : null
  if (
    url?.origin !== 'wss://api.derivws.com' ||
    url.pathname !== `/trading/v1/options/ws/${account.account_type}` ||
    !url.searchParams.get('otp')
  ) {
    throw new DerivHttpError(
      422,
      'A Deriv retornou uma conexão inválida para esta conta.',
    )
  }
  return url.href
}
