# Go Trade V2

Painel em português, tema escuro e mobile-first para acompanhar o índice Volatility 100 (R_100) e operar contratos de Par ou Ímpar de 1 tick na Deriv. O bot só começa quando o utilizador configura Take Profit e Stop Loss e carrega explicitamente em **Iniciar bot**. A conta demo é selecionada por padrão.

## Desenvolvimento local

Use Node.js 24 e pnpm.

```sh
pnpm install
pnpm dev
```

Abra http://localhost:3000. O login OAuth de produção exige que a URI `https://go-trade-v2.netlify.app` esteja registada exatamente na aplicação Deriv.

## Configuração obrigatória da aplicação Deriv

1. Confirme que o Client ID em `src/lib/deriv.ts` corresponde à aplicação OAuth registada.
2. Na configuração da aplicação Deriv, permita os âmbitos `trade` e `account_manage`. O primeiro permite consultar contas e negociar; o segundo permite criar contas Options. Se `account_manage` não estiver autorizado na aplicação, a criação automática da demo será recusada.
3. Registe exatamente `https://go-trade-v2.netlify.app` como Redirect URI.
4. O Go Trade consulta primeiro as contas Options existentes. A Deriv normalmente já fornece uma conta demo padrão. Só se não existir uma demo ativa, o Go Trade solicita a criação de uma conta demo USD, grupo `row`.
5. A conta real nunca é criada silenciosamente: o utilizador tem de carregar em **Solicitar conta real**, confirmar a ação e cumprir a elegibilidade/verificação exigida pela Deriv. A criação não inicia operações.

## Publicação no Netlify

- Ligue o repositório Git do projeto ao site Netlify existente; este projeto usa TanStack Start e inclui uma rota server-side para trocar o código OAuth.
- Mantenha o domínio `go-trade-landing.netlify.app` e a Redirect URI OAuth exatamente iguais.
- `netlify.toml` configura Node.js 24 e o comando `vite build`.
- Depois da publicação, teste login, criação/seleção demo, seleção manual real, desconexão, reconexão e o bot primeiro em demo.

## Segurança e risco

- O token Deriv fica apenas em `sessionStorage`; o código OAuth é trocado por uma rota server-side e o `code_verifier` nunca é enviado ao navegador da Deriv após a troca.
- O bot opera um contrato de cada vez. Se a compra ficar incerta ou o estado do contrato não puder ser confirmado, o bot pausa e pede revisão em vez de duplicar a ordem.
- O Martingale tem no máximo 7 passos, stake máxima configurável e limite de perdas consecutivas. O bot também para se a próxima stake exceder o saldo disponível. Isto não elimina o risco de perda.
- O painel usa o lucro liquidado pela Deriv para calcular o resultado da sessão.
- A mensagem de markup de 1,5% é condicional. A cobrança só ocorre se a percentagem estiver configurada e aprovada na aplicação Deriv. O código não tenta adicionar markup por parâmetro de proposta. Não publique a aplicação como cobrando markup até confirmar essa configuração no painel de programador da Deriv.

Trading envolve risco de perda, inclusive perda rápida do capital. Teste em demo antes de considerar uma conta real.


## Análise técnica e modo IA híbrida

- O painel Mercado calcula uma leitura técnica com EMA 9/21, RSI 14 e inclinação dos últimos 15 ticks, além de classificar a amplitude recente.
- As três leituras são comparadas e o painel apresenta a confluência e as razões. O resultado é um indicador experimental baseado em regras, não uma previsão, probabilidade de acerto ou garantia de vantagem estatística.
- Com menos de 30 cotações válidas, a análise recomenda aguardar dados. Quando os critérios não estão alinhados, o viés permanece **AGUARDAR**.
- A análise não envia ordens, não altera stakes e não ativa execução automática. Os modos Manual e Robô continuam separados e mantêm as respetivas proteções.
- A leitura de distribuição Par/Ímpar é apenas descritiva; não é usada como sinal preditivo.
- Valide qualquer alteração primeiro numa conta demo. Trading envolve risco de perda.


## Testes automatizados

Executa os testes de análise técnica e das proteções que impedem novas propostas após um pedido de paragem:

```bash
pnpm run test
```

O workflow do GitHub executa estes testes juntamente com o build de produção e a validação TypeScript.
