# Go Trade V2

Terminal de negociação em português, tema escuro e mobile-first para acompanhar índices de volatilidade e operar contratos de Par ou Ímpar na Deriv.

## Endereço oficial
**Produção:** https://gotrade.ricardochimuco7.workers.dev

Este é o endereço oficial do Go Trade V2. Usa sempre este endereço para abrir e testar a plataforma. O endereço antigo da Netlify não é o endereço de produção e não deve ser usado.

## Publicação — Cloudflare Workers
O projeto usa TanStack Start + React com SSR no Cloudflare Workers (não Cloudflare Pages estático). O Worker de produção chama-se `gotrade`. O workflow `.github/workflows/deploy-cloudflare.yml` publica automaticamente quando há um push aprovado para `main`.

## Desenvolvimento local
Usa Node.js 24 e pnpm.
- Instalação: `pnpm install`
- Desenvolvimento: `pnpm dev`
- Build: `pnpm run build`
- Testes: `pnpm test`
- TypeScript: `pnpm typecheck`
- Deploy: `pnpm exec wrangler deploy`

## Variáveis e segredos
- `VITE_DERIV_CLIENT_ID`: variável pública de build em GitHub Actions → Variables.
- `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`: GitHub Actions → Secrets.
- OAuth usa PKCE; não é necessário guardar client secret nem tokens Deriv dos utilizadores no repositório.

## Integração Deriv
A Redirect URI é calculada pela origem atual do navegador. Na aplicação OAuth Go Trade da Deriv, a origem de produção permitida deve incluir exatamente:
`https://gotrade.ricardochimuco7.workers.dev`

Mantém os âmbitos `trade` e `account_manage`. A rota server-side `/api/deriv-token` troca o código OAuth por token usando PKCE. O WebSocket e as APIs de negociação ligam-se aos serviços oficiais da Deriv.

## Segurança e risco
A conta DEMO é o ambiente de teste. O bot opera um contrato de cada vez e deve parar de enviar novas ordens quando STOP é acionado. Não existe garantia de lucro ou vantagem estatística.
