# Migração Go Trade V2 — Cloudflare Workers

Esta branch prepara o Go Trade para Cloudflare Workers, mantendo TanStack Start, React e SSR. Não publica a partir de cloudflare-migration. A publicação automática só acontece quando um commit chega à main.

## 1. Criar a conta Cloudflare
1. Abre https://dash.cloudflare.com/sign-up.
2. Cria a conta e confirma o e-mail.
3. Entra em https://dash.cloudflare.com.
4. Não desligues ainda o Netlify nem alteres o domínio atual.

## 2. Encontrar o Account ID
1. Abre Workers & Pages → Overview.
2. Localiza Account ID nos detalhes da conta.
3. Copia o identificador para o GitHub Secret no passo 4. Não o publiques no chat.

## 3. Criar o API Token
1. Abre o avatar/perfil → My Profile → API Tokens.
2. Carrega em Create Token.
3. Escolhe Edit Cloudflare Workers, se disponível. Se criares um token personalizado, define Account → Workers Scripts → Edit.
4. Em Account Resources, restringe o token à conta Go Trade.
5. Continua em Continue to summary → Create Token.
6. Copia o token e guarda-o em segurança. Não o envies no chat nem o coloques no repositório.

## 4. Adicionar GitHub Secrets e Variable
1. Abre https://github.com/ricardochimuco7-hub/go-trade-v2.
2. Entra em Settings → Secrets and variables → Actions.
3. Em Secrets, carrega New repository secret.
4. Nome: CLOUDFLARE_API_TOKEN. Valor: cola o API Token.
5. Cria outro secret: CLOUDFLARE_ACCOUNT_ID. Valor: cola o Account ID.
6. Abre o separador Variables e carrega New repository variable.
7. Nome: VITE_DERIV_CLIENT_ID. Valor: Client ID público da aplicação OAuth Go Trade na Deriv.
8. Não coloques tokens Deriv dos utilizadores nos Secrets. OAuth usa PKCE e não tem client secret.

## 5. Testar a branch sem publicar
1. No GitHub, abre Actions → Cloudflare Workers.
2. Abre a execução do push na branch cloudflare-migration.
3. Confirma os testes, TypeScript, build e wrangler deploy --dry-run.
4. O dry-run valida o bundle; não cria nem atualiza o Worker.

## 6. Ligar domínio (só depois da aprovação)
1. Abre Cloudflare → Workers & Pages → gotrade → Settings → Domains & Routes.
2. Escolhe Add → Custom Domain.
3. Introduz o domínio escolhido e confirma. Se a zona já estiver na Cloudflare, os registos DNS necessários serão criados.
4. Se o domínio ainda estiver noutro fornecedor DNS, abre Websites → Add a site e adiciona o domínio.
5. A Cloudflare apresenta os nameservers atribuídos. Abre o painel do registrador onde compraste o domínio e substitui os nameservers antigos pelos dois indicados.
6. Guarda e aguarda a ativação da zona. A mudança de nameservers pode afetar e-mail e outros registos DNS; confirma-os antes da troca.
7. Não alteres nameservers nem domínio antes de aprovares a migração.

## 7. Atualizar OAuth na Deriv
1. Abre o painel de programador Deriv e seleciona a aplicação Go Trade.
2. Adiciona como Redirect URI exatamente a origem final do Worker, sem caminho.
3. Mantém os âmbitos trade e account_manage.
4. O Go Trade usa automaticamente a origem atual do navegador como Redirect URI.
5. Testa o login na nova origem antes de remover a URI antiga.

## 8. Testes funcionais antes de produção
- Abrir a página inicial e navegar Painel, Estratégias e Histórico.
- Entrar na Deriv com uma conta DEMO.
- Confirmar a troca OAuth em /api/deriv-token.
- Confirmar ticks em tempo real no WebSocket da Deriv e alternar mercados.
- Fazer uma operação DEMO e confirmar o resultado no histórico.
- Confirmar que Parar interrompe novas operações.
- Não testar com dinheiro real durante a migração.

## 9. Limites Workers Free e CPU
O plano Free limita cada pedido HTTP dinâmico a 10 ms de CPU e a 100.000 pedidos dinâmicos por dia (confirma os limites vigentes na tua conta). O tempo de espera de rede não é CPU. A observabilidade fica ativa para recolher métricas. Ainda não foi possível medir o CPU time desta aplicação: não assumas que está abaixo de 10 ms até medir tráfego representativo e p95/p99. Se exceder ou se aproximar frequentemente de 10 ms, considera Workers Paid antes do merge.

## 10. Variáveis
- Build pública: VITE_DERIV_CLIENT_ID (GitHub Actions Variables).
- Secrets do workflow: CLOUDFLARE_API_TOKEN e CLOUDFLARE_ACCOUNT_ID (GitHub Actions Secrets).
- Secrets de runtime do Worker: nenhum obrigatório no código atual. OAuth PKCE não requer client secret.
