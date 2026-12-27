# Go Trade V2

Terminal de negociação em português, tema escuro e mobile-first para acompanhar índices de volatilidade e operar contratos de Par ou Ímpar na Deriv. O bot só começa quando o utilizador configura Take Profit e Stop Loss e carrega explicitamente em Iniciar bot. A conta demo é selecionada por padrão.

## Desenvolvimento local
Use Node.js 24 e pnpm.
- Instalação: pnpm install
- Desenvolvimento: pnpm dev
- Build: pnpm run build (vite build)
- Deploy: pnpm exec wrangler deploy

## Publicação — Cloudflare Workers
O projeto usa TanStack Start + React com SSR. O runtime é Cloudflare Workers, não Cloudflare Pages estático. O plugin Cloudflare gera a integração dos assets do build; não configurar assets manualmente.

O workflow .github/workflows/deploy-cloudflare.yml valida e executa dry-run na branch cloudflare-migration; publica apenas em push para main.

## Variáveis
- VITE_DERIV_CLIENT_ID: variável pública de build; configurar em GitHub Actions → Variables.
- CLOUDFLARE_API_TOKEN e CLOUDFLARE_ACCOUNT_ID: GitHub Actions → Secrets.
- Secrets de runtime do Worker: nenhum obrigatório no código atual. OAuth usa PKCE e não requer client secret.

Ver MIGRACAO-CLOUDFLARE.md para os passos da conta, token, GitHub Secrets, domínio e testes.

## Integração Deriv
O Client ID é público e configurável por VITE_DERIV_CLIENT_ID. A Redirect URI é calculada pela origem atual, permitindo testar em preview e domínio próprio; regista essa mesma origem na aplicação OAuth Deriv. A rota server-side /api/deriv-token troca o código OAuth por token usando PKCE. A ligação WebSocket usa endpoints oficiais Deriv e não depende do domínio de alojamento.

## Segurança e risco
O token Deriv fica apenas em sessionStorage. O bot opera um contrato de cada vez e pausa se o estado de uma compra ficar incerto. Testa primeiro em conta DEMO. Não existe garantia de lucro ou vantagem estatística.
