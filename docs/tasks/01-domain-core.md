# Tarefa 01 — Núcleo financeiro determinístico

## Resultado

O domínio financeiro puro está em `src/domain/financialCore.ts`. Ele não importa
React, Supabase, Groq, Edge Functions nem APIs de navegador. Os serviços existentes
continuam entregando valores em reais para a interface, mas delegam as operações
monetárias ao núcleo em centavos.

## Funções públicas

- `toCents`: converte entrada decimal em centavos sem multiplicação de ponto
  flutuante.
- `fromCents`: converte centavos para o contrato legado em reais, somente na
  fronteira da UI/serviço.
- `sumMoney`: soma valores não negativos em centavos.
- `percentageToBasisPoints`: normaliza percentuais para pontos-base e limita o
  intervalo a 0%–100%.
- `calculatePercentageAmount`: aplica um percentual a um valor monetário.
- `calculateIncome`: resolve renda fixa, variável por hora ou esporádica.
- `calculateDailyAllowance`: divide o saldo Livre pelos dias restantes.
- `calculateFinancialCore`: calcula renda, Dízimo, Sobrevivência, Futuro, Livre,
  saldo Livre e Cota Diária.
- `simulatePurchaseImpact`: simula compra, nova cota, redução diária e excesso sem
  persistência.

`calculateFinancialSummary` e `simulatePurchase` foram mantidas como fachadas
compatíveis para os consumidores existentes.

## Regra monetária e arredondamento

- Toda aritmética monetária do domínio usa `bigint` em centavos inteiros.
- Decimais de entrada são interpretados como texto; não há `valor * 100` com
  `number`.
- Percentuais usam pontos-base: uma unidade representa 0,01%.
- Divisões e valores com fração de centavo arredondam para o centavo mais próximo;
  empates são arredondados para longe de zero.
- A conversão para `number` ocorre apenas na saída legada e rejeita valores além do
  intervalo seguro do JavaScript.

## Datas, último dia e saldo negativo

- A data permanece responsabilidade da fachada: ela calcula os dias restantes
  incluindo o dia atual e os fornece ao núcleo.
- O núcleo normaliza dias ausentes, fracionários, zero ou negativos para pelo menos
  um dia.
- No último dia do mês, todo o saldo Livre não negativo vira a Cota Diária.
- O orçamento Livre inicial nunca fica abaixo de zero.
- Gastos podem deixar o saldo Livre negativo; nesse caso o saldo negativo é
  preservado para diagnóstico, a Cota Diária fica em zero e o sinalizador negativo
  é ativado.
- Uma simulação que excede o saldo informa o valor excedente, mas nunca produz
  Cota Diária negativa.

## Comportamentos preservados

- Dízimo opcional com padrão de 10% quando habilitado e sem percentual informado.
- Dízimo e meta do Futuro são calculados sobre a renda mensal bruta.
- Ordem do Livre: renda menos Dízimo, despesas de Sobrevivência e meta do Futuro.
- Despesas e gastos negativos são tratados como zero.
- Percentuais são limitados a 0%–100%.
- Dias restantes incluem o dia atual e nunca ficam abaixo de um.
- Saldo Livre negativo é mantido, enquanto a Cota Diária exibida fica em zero.
- Ausência de horas válidas usa 220 horas mensais.
- Ausência de taxa horária no resumo mantém o fallback histórico de R$ 25/h.
- Contratos públicos em reais de `financeEngine` e `decisionEngine` foram mantidos.

## Validação executada

- Testes focados:
  `node --test --test-isolation=none tests/financialCore.test.ts`
  — 10 testes aprovados.
- Typecheck:
  `node node_modules/typescript/bin/tsc -b --pretty false`
  — aprovado sem diagnósticos.
- Lint focado:
  `node node_modules/eslint/bin/eslint.js --config .eslint-task.config.mjs <arquivos>`
  — aprovado sem diagnósticos, usando configuração temporária porque o repositório
  não contém `eslint.config.*`; o arquivo temporário foi removido após a execução.

O modo padrão isolado do test runner falhou inicialmente com `spawn EPERM` no
sandbox. A execução sem isolamento de subprocesso usa a mesma suíte e foi aprovada.
