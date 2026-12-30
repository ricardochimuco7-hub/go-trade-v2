import { createFileRoute } from '@tanstack/react-router'

import { CLIENT_ID, getRedirectUri } from '../lib/deriv'

const authHeaders = { 'Cache-Control': 'no-store', Pragma: 'no-cache' }

function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status, headers: authHeaders })
}

export const Route = createFileRoute('/api/deriv-token')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const redirectUri = getRedirectUri(new URL(request.url).origin)
        if (request.headers.get('Origin') !== redirectUri) {
          return json({ error: 'Origem de autorização inválida.' }, 403)
        }
        if (
          request.headers.get('Content-Type')?.split(';')[0] !==
          'application/json'
        ) {
          return json({ error: 'Pedido de autorização inválido.' }, 415)
        }

        const params = (await request.json().catch(() => null)) as {
          code?: unknown
          verifier?: unknown
          redirectUri?: unknown
        } | null
        if (
          typeof params?.code !== 'string' ||
          !params.code ||
          params.code.length > 2048 ||
          typeof params.verifier !== 'string' ||
          !/^[A-Za-z0-9._~-]{43,128}$/.test(params.verifier) ||
          (params.redirectUri !== undefined && params.redirectUri !== redirectUri)
        ) {
          return json(
            { error: 'O código de autorização da Deriv é inválido.' },
            400,
          )
        }

        try {
          const response = await fetch('https://auth.deriv.com/oauth2/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              grant_type: 'authorization_code',
              client_id: CLIENT_ID,
              redirect_uri: redirectUri,
              code: params.code,
              code_verifier: params.verifier,
            }),
            redirect: 'error',
            signal: AbortSignal.timeout(10_000),
          })
          if (!response.ok) {
            return json(
              { error: 'A Deriv recusou a autorização. Entre novamente.' },
              response.status >= 500 ? 502 : 400,
            )
          }
          const token = (await response.json()) as {
            access_token?: unknown
            expires_in?: unknown
          }
          if (
            typeof token.access_token !== 'string' ||
            !token.access_token ||
            typeof token.expires_in !== 'number' ||
            !Number.isFinite(token.expires_in) ||
            token.expires_in <= 0
          ) {
            return json({ error: 'A Deriv retornou uma sessão inválida.' }, 502)
          }
          return json({
            access_token: token.access_token,
            expires_in: token.expires_in,
          })
        } catch {
          return json(
            {
              error:
                'Não foi possível falar com a Deriv. Tente entrar novamente.',
            },
            502,
          )
        }
      },
    },
  },
})
