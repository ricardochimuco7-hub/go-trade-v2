# Go Trade V2

This repository is the Portuguese, dark-theme, mobile-first Go Trade V2 Deriv trading dashboard.

- `src/routes/index.tsx` renders the dashboard, account selection, risk controls, and trade history.
- `src/routes/api.deriv-token.ts` performs the OAuth authorization-code exchange server-side.
- `src/lib/deriv.ts` owns PKCE, Deriv account REST calls, and OTP WebSocket URL setup.
- `src/lib/trading.ts` owns the one-contract-at-a-time Even/Odd trading state machine.
- `src/lib/use-market.ts` streams public R_100 ticks; `src/components/market-panel.tsx` visualizes the last 100 ticks.
- `src/styles.css` owns the responsive dark visual system.
- Keep all trading disabled until the user explicitly presses Start and fills both session limits.
- Demo is the default account. Never silently switch to a real account or start real-money trading.
- Demo Options account creation may be requested after login only if the Deriv account list contains no active demo account. Real-account creation must remain behind an explicit confirmation and Deriv eligibility checks.
- Never log access tokens, PKCE verifiers, OTPs, or account secrets.
- The OAuth application must allow `trade` and `account_manage`; the redirect URI must exactly match `https://gotrade.ricardochimuco7.workers.dev`.
- Keep the markup disclaimer conditional unless the 1.5% rate is confirmed in the registered Deriv application settings.
- Use Node.js 24 and pnpm. Run `pnpm typecheck` and `pnpm build` before deployment.
