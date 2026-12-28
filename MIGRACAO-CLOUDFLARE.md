# Go Trade V2 — Cloudflare Workers (produção)

## Endereço oficial
**https://gotrade.ricardochimuco7.workers.dev**

A migração para Cloudflare Workers está concluída e a produção é publicada pelo workflow do GitHub Actions quando há um push aprovado para `main`. O Worker de produção chama-se `gotrade`.

Não uses o endereço antigo da Netlify para operar ou testar a versão atual. O Worker de preview `gotrade-preview` é apenas para validações isoladas; não é o endereço oficial.

## Publicação
- Repositório: https://github.com/ricardochimuco7-hub/go-trade-v2
- Workflow: `.github/workflows/deploy-cloudflare.yml`
- Branch de produção: `main`
- Configuração do Worker: `wrangler.jsonc`
- O workflow executa testes, build e verificação TypeScript antes de executar `wrangler deploy`.

## OAuth Deriv — configuração obrigatória
O código calcula a Redirect URI a partir da origem que o utilizador está a visitar. Para produção, a aplicação OAuth Go Trade na Deriv deve permitir exatamente esta Redirect URI:

`https://gotrade.ricardochimuco7.workers.dev`

Mantém os âmbitos `trade` e `account_manage`. A rota `/api/deriv-token` faz a troca OAuth server-side com PKCE e valida que o pedido vem da mesma origem. Se o login Deriv falhar, confirma primeiro a Redirect URI permitida na configuração da aplicação Deriv.

Não removas uma URI antiga da lista da Deriv antes de confirmares que o login funciona na origem nova; mas não uses a origem antiga para entrar na plataforma atual.

## Variáveis e segredos do GitHub
- Variable `VITE_DERIV_CLIENT_ID`: Client ID público da aplicação OAuth Go Trade.
- Secret `CLOUDFLARE_API_TOKEN`: token de deploy do Worker.
- Secret `CLOUDFLARE_ACCOUNT_ID`: Account ID Cloudflare.
- Não guardes tokens de acesso dos utilizadores, OTPs ou verificadores PKCE no repositório.

## Teste funcional seguro
1. Abre apenas https://gotrade.ricardochimuco7.workers.dev.
2. Confirma que o painel, Estratégias e Histórico carregam.
3. Liga a Deriv numa conta DEMO e confirma o retorno OAuth para o mesmo endereço.
4. Confirma os ticks ao vivo e a seleção de mercado.
5. Testa uma operação DEMO e confirma o resultado no histórico.
6. Carrega em STOP e confirma que não são enviadas novas ordens.
7. Não uses dinheiro real para validar correções ou a migração.

## Limites e observabilidade
A observabilidade do Worker está ativa. Mede o consumo de CPU e os pedidos reais antes de concluir que o plano Free é suficiente; não assumas limites sem consultar o painel Cloudflare da conta.
