# Regras de domínio encontradas

Este documento descreve o comportamento implementado. Onde o código não permite
confirmar uma regra, a lacuna está marcada como **não encontrado**.

## Tipos de renda

O contrato `IncomeType` aceita:

- `fixed`: renda mensal fixa. No onboarding, a renda mensal informada é mantida e
  a taxa horária é derivada por `renda mensal / horas mensais`.
- `variable_hourly`: renda por hora. No onboarding, a projeção mensal é
  `taxa horária * horas mensais`.
- `sporadic`: renda avulsa. O onboarding mantém a estimativa mensal informada e
  deriva uma taxa horária para as visualizações.

Horas mensais inválidas ou ausentes caem para 220 no motor atual. Se não há taxa
horária nem renda suficiente para derivá-la, o motor usa 25 como taxa de fallback.
Justificativa de negócio para esses fallbacks: **não encontrada**.

Transações `income` não entram na soma de gastos. Entradas categorizadas como
`extra_income` também aumentam `monthly_income` do perfil no fluxo do serviço.

## Potes

### Sobrevivência (`survival`)

- Limite exibido: soma das despesas fixas ativas.
- Uso exibido: transações de despesa da categoria `survival` no mês.
- Despesas fixas arquivadas são excluídas dos totais.
- O código não confirma que uma despesa fixa gere automaticamente uma transação.

### Futuro (`future`)

- Meta mensal: `renda mensal * savings_goal_percent / 100`.
- Uso mensal exibido: transações de despesa da categoria `future`.
- Saldo acumulado dedicado:
  `initial_future_balance + soma(future_contributions)`.
- Tipos de aporte aceitos: `monthly_quota`, `adhoc_deposit` e
  `month_end_savings`.
- Criação automática recorrente de um aporte `monthly_quota`: **não encontrada**.

### Livre (`free`)

O orçamento mensal livre é:

`max(0, renda - dízimo - despesas fixas - meta mensal do Futuro)`.

Seu saldo mensal é `orçamento livre - despesas free`; esse saldo pode ficar
negativo. Transações de outras categorias não são descontadas novamente do Livre.

### Dízimo (`tithe`)

Quando `enable_tithe` é verdadeiro:

`dízimo = renda mensal * clamp(tithe_percentage, 0, 100) / 100`.

O valor é reservado antes da apuração do orçamento Livre. O pote só é exibido
quando habilitado e não possui movimentação própria confirmada no motor: seu
`spent` é apresentado como zero. Histórico dedicado de contribuições: **não
encontrado**.

Potes personalizados possuem nome, ícone e percentual-alvo. O valor-alvo exibido é
`renda mensal * percentual / 100`, mas esse percentual não reduz o orçamento Livre
no motor atual.

## Cota Diária

O motor inclui o dia atual:

`dias restantes = max(1, dias no mês - dia atual + 1)`.

Se o Livre restante for negativo, a cota bruta é zero e o estado de orçamento
negativo é sinalizado. Caso contrário:

`cota diária = Livre restante / dias restantes`.

O valor retornado é arredondado para duas casas. A simulação de compra reutiliza a
cota corrente:

`novo Livre = cota atual * dias restantes - valor da compra`

`nova cota = max(0, novo Livre / dias restantes)`.

O número de dias é protegido com mínimo 1. A simulação não altera banco ou estado
financeiro persistente.

## Desejo, simulação e transação

- **Desejo/quarentena:** `intent = impulse_quarantine` ou `is_impulse = true`.
  O item é salvo em `impulse_items`, não em `transactions`. O prazo padrão
  encontrado é 48 horas; alguns fluxos de decisão podem informar 72 horas.
- **Simulação:** `intent = ask_purchase_decision`. Calcula impacto sobre a cota e
  abre uma decisão. Não persiste até uma ação explícita.
- **Transação:** `intent = log_transaction`. Após confirmação, persiste em
  `transactions`, exceto se os sinalizadores de impulso a redirecionarem.
- Comprar um item da quarentena altera seu status e gera uma transação; cancelar
  apenas altera o status.

## Invariantes financeiras confirmadas

- Valores de transação, despesa fixa e impulso são positivos no SQL encontrado.
- Entradas não são somadas como gastos.
- Percentuais de dízimo e meta do Futuro são limitados a 0–100 no cálculo.
- Renda, despesas fixas e aportes são normalizados para valores não negativos no
  motor antes do cálculo.
- O orçamento Livre nunca nasce negativo, mas seu saldo após gastos pode ficar.
- Dias restantes nunca são menores que 1.
- Um aporte ao Futuro criado pelo fluxo de transação registra também uma
  `future_contribution`.
- Aportes acumulados são separados do cálculo de gasto mensal do pote Futuro.
- Regra para reconciliar duplicidade entre transação `future` e aporte: **não
  encontrada**.
- Regra de alocação dos percentuais de potes personalizados no orçamento: **não
  encontrada**.
