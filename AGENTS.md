# Go Trade V2

This repository is the Portuguese, dark-theme, mobile-first Go Trade V2 Deriv trading dashboard.

- src/routes/api.deriv-token.ts performs the OAuth authorization-code exchange server-side.
- src/lib/deriv.ts owns PKCE, Deriv account REST calls, and OTP WebSocket URL setup.
- src/lib/trading.ts owns the one-contract-at-a-time Even/Odd trading state machine.
- src/lib/use-market.ts streams live Deriv ticks.
- Keep all trading disabled until the user explicitly presses Start and fills both session limits.
- Demo is the default account. Never silently switch to a real account or start real-money trading.
- Never log access tokens, PKCE verifiers, OTPs, or account secrets.
- OAuth redirect URI must equal the current public origin; update the Deriv application allowlist before using a new domain.
- Use Node.js 24 and pnpm. Run pnpm typecheck, pnpm test, and pnpm build before deployment.
- Cloudflare Workers deployment uses TanStack Start SSR, @cloudflare/vite-plugin, and Wrangler. Do not convert the app to a static SPA.
