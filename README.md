# Go Trade V2

Terminal de negociação em português, tema escuro e mobile-first para acompanhar índices de volatilidade e operar contratos de Par ou Ímpar pelo robô/manual, ou CALL/PUT pela IA Híbrida, na Deriv. O bot só começa quando o utilizador configura Take Profit e Stop Loss e carrega explicitamente em **Iniciar bot**. A conta demo é selecionada por padrão.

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
- Mantenha o domínio oficial `go-trade-v2.netlify.app` e a Redirect URI OAuth exatamente iguais.
- `netlify.toml` configura Node.js 24 e o comando `vite build`.
- Depois da publicação, teste login, criação/seleção demo, seleção manual real, desconexão, reconexão e o bot primeiro em demo.

## Estrutura do terminal

- **Painel:** resumo da conta, saldo, lucro da sessão, stake e estado do mercado.
- **Negociar:** modos Manual, Robô e IA Híbrida, com cotações ao vivo.
- **Estratégias:** quatro regras iniciais de paridade, criação de regras personalizadas entre 2 e 10 ticks, ativação individual ou combinada e assertividade calculada apenas a partir de operações concluídas.
- **Gestão de risco:** stake inicial/máxima, multiplicador Martingale, máximo de passos, limite de perdas consecutivas, Take Profit e Stop Loss.
- **Histórico:** até 500 operações concluídas guardadas localmente, separadas por conta DEMO/REAL e moeda. O histórico local não substitui o extrato oficial da Deriv.
- **Configurações:** mercado padrão e resumo das preferências guardadas no navegador.

## IA Híbrida

- A análise utiliza cotações reais recebidas da Deriv e compara EMA 9/21, RSI 14 e inclinação recente dos preços.
- A IA recomenda CALL, PUT ou AGUARDAR; a recomendação exige pelo menos duas leituras técnicas alinhadas.
- A execução automática começa desativada. Para iniciar, o utilizador tem de marcar a autorização explícita, preencher os limites de risco e confirmar a sessão numa janela de confirmação. Em conta REAL, a confirmação identifica claramente que existe dinheiro real em risco.
- A IA só considera um sinal associado a um tick novo, evita repetir a mesma cotação e respeita os controlos da sessão: stake máxima, Take Profit, Stop Loss, perdas consecutivas, saldo e paragem manual.
- Os indicadores técnicos não representam probabilidade de lucro e não garantem vantagem estatística. Teste em DEMO antes de considerar uma conta REAL.

## Segurança e risco

- O token Deriv fica apenas em `sessionStorage`; o código OAuth é trocado por uma rota server-side e o `code_verifier` nunca é enviado ao navegador da Deriv após a troca.
- O bot opera um contrato de cada vez. Se a compra ficar incerta ou o estado do contrato não puder ser confirmado, o bot pausa e pede revisão em vez de duplicar a ordem.
- O Martingale tem no máximo 7 passos, stake máxima configurável e limite de perdas consecutivas. O bot também para se a próxima stake exceder o saldo disponível. Isto não elimina o risco de perda.
- O painel usa o lucro liquidado pela Deriv para calcular o resultado da sessão.
- A mensagem de markup de 1,5% é condicional. A cobrança só ocorre se a percentagem estiver configurada e aprovada na aplicação Deriv. O código não tenta adicionar markup por parâmetro de proposta. Não publique a aplicação como cobrando markup até confirmar essa configuração no painel de programador da Deriv.

Trading envolve risco de perda, inclusive perda rápida do capital. Teste em demo antes de considerar uma conta real.


## Estratégia automática de sequência PAR/ÍMPAR

- Três resultados pares consecutivos acionam uma entrada de ÍMPAR; três ímpares consecutivos acionam PAR.
- Quatro resultados pares consecutivos também acionam ÍMPAR; quatro ímpares consecutivos acionam PAR.
- Os sinais são processados um de cada vez e respeitam as proteções da sessão.
- A sequência anterior não garante que o próximo dígito será diferente nem demonstra vantagem estatística ou lucro. Teste primeiro numa conta Demo.


## Testes automatizados

Executa os testes das sequências PAR/ÍMPAR e das proteções que impedem novas propostas após um pedido de paragem:

```bash
pnpm run test
```

O workflow do GitHub executa estes testes juntamente com o build de produção e a validação TypeScript.
