// The OAuth client ID identifies the public application. PKCE requires no client secret.
export const CLIENT_ID = '35jYO9I2Yt0kuimOAGbC8'
export const REDIRECT_URI = 'https://gotrade.ricardochimuco7.workers.dev'
// Current Options API symbol for Volatility 100 (1-second) Index.
export const SYMBOL = '1HZ100V'
export const MARKET_SYMBOLS = [
  { symbol: '1HZ10V', name: 'Volatility 10 (1s) Index' },
  { symbol: '1HZ15V', name: 'Volatility 15 (1s) Index' },
  { symbol: '1HZ25V', name: 'Volatility 25 (1s) Index' },
  { symbol: '1HZ30V', name: 'Volatility 30 (1s) Index' },
  { symbol: '1HZ50V', name: 'Volatility 50 (1s) Index' },
  { symbol: '1HZ75V', name: 'Volatility 75 (1s) Index' },
  { symbol: '1HZ90V', name: 'Volatility 90 (1s) Index' },
  { symbol: '1HZ100V', name: 'Volatility 100 (1s) Index' },
] as const
export type MarketSymbol = (typeof MARKET_SYMBOLS)[number]['symbol']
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
export type ContractType = 'CALL' | 'PUT' | 'DIGITEVEN' | 'DIGITODD'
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
  if (window.location.origin !== REDIRECT_URI) {
    throw new Error(
      'Entre com a Deriv pelo endereço oficial gotrade.ricardochimuco7.workers.dev.',
    )
  }

  const verifier = randomString(crypto.getRandomValues(new Uint8Array(32)))
  const state = randomString(crypto.getRandomValues(new Uint8Array(32)))
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(verifier),
  )
  // localStorage survives an OAuth round-trip that returns in a new browser tab.
  localStorage.setItem(PKCE, JSON.stringify({ verifier, state }))

  const url = new URL('https://auth.deriv.com/oauth2/auth')
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    scope: 'trade account_manage',
    state,
    code_challenge: randomString(new Uint8Array(digest)),
    code_challenge_method: 'S256',
  }).toString()
  window.location.assign(url)
}

export async function restoreSession(): Promise<Session | null> {
  const url = new URL(window.location.href)
  if (
    !url.searchParams.has('code') &&
    !url.searchParams.has('error') &&
    !url.searchParams.has('state')
  ) {
    const stored = sessionStorage.getItem(SESSION)
    const session: Session | null = stored ? JSON.parse(stored) : null
    if (session?.access_token && session.expiresAt > Date.now()) return session
    sessionStorage.removeItem(SESSION)
    if (session) throw new Error('A sessão da Deriv expirou. Entre novamente.')
    return null
  }

  const { searchParams } = url
  const code = searchParams.get('code')
  const state = searchParams.get('state')
  const error = searchParams.get('error')
  for (const name of [
    'code',
    'state',
    'error',
    'error_description',
    'error_uri',
    'iss',
  ]) {
    searchParams.delete(name)
  }
  window.history.replaceState(
    window.history.state,
    '',
    url.pathname + url.search + url.hash,
  )

  const stored = localStorage.getItem(PKCE) ?? sessionStorage.getItem(PKCE)
  localStorage.removeItem(PKCE)
  sessionStorage.removeItem(PKCE)
  sessionStorage.removeItem(SESSION)
  const attempt: { state: string; verifier: string } | null = stored
    ? JSON.parse(stored)
    : null
  if (
    error === 'access_denied' &&
    attempt &&
    (!state || state === attempt.state)
  ) {
    throw new Error('A autorização na Deriv foi cancelada.')
  }
  if (!attempt?.state || !state || attempt.state !== state) {
    throw new Error(
      'Não foi possível validar o retorno da Deriv. Entre novamente na mesma aba.',
    )
  }
  if (error === 'invalid_scope') {
    throw new Error(
      'A aplicação OAuth da Deriv precisa permitir os âmbitos trade e account_manage. Ative essas permissões no painel de programador da Deriv e tente novamente.',
    )
  }
  if (error || !code || !attempt.verifier) {
    throw new Error('A Deriv não concluiu a autorização. Entre novamente.')
  }

  const response = await fetch('/api/deriv-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, verifier: attempt.verifier }),
    signal: AbortSignal.timeout(15_000),
  })
  const token = (await response.json()) as {
    access_token?: string
    expires_in?: number
    error?: string
  }
  if (!response.ok || !token.access_token || !token.expires_in) {
    throw new Error(
      token.error ||
        'Não foi possível iniciar a sessão na Deriv. Entre novamente.',
    )
  }

  const session = {
    access_token: token.access_token,
    expiresAt: Date.now() + token.expires_in * 1000,
  }
  sessionStorage.setItem(SESSION, JSON.stringify(session))
  return session
}

export function clearSession() {
  sessionStorage.removeItem(SESSION)
  localStorage.removeItem(PKCE)
  sessionStorage.removeItem(PKCE)
}

export class DerivHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message)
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
