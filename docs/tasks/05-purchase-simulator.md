# Tarefa 05 — Simulador de compra

## Resultado

O fluxo “Dá para comprar isto hoje?” é somente uma projeção. A interface envia o
valor da compra, a Cota Diária corrente e os dias restantes para
`decisionEngine.simulatePurchase`. A fachada apenas converte valores na fronteira;
todo cálculo monetário é delegado a `financialCore.simulatePurchaseImpact`, em
centavos inteiros.

O simulador não importa nem chama `financeService`, Supabase, `localStorage`,
comandos idempotentes ou qualquer função de escrita. O modal também não recebe
callbacks de compra, quarentena ou aporte. Registrar uma transação ou guardar um
desejo continua sendo uma ação separada, fora deste fluxo.

## Contrato da resposta

```ts
interface PurchaseSimulation {
  isSimulation: true
  purchaseAmount: number
  dailyAllowanceBefore: number
  dailyAllowanceAfter: number
  differencePerDay: number
  daysRemaining: number
  canAfford: boolean
  remainingFreeTotal: number
  overflowAmount: number
}
```

Os valores em reais são exclusivamente uma representação de saída. Compra, Cota
anterior, nova Cota, diferença diária, saldo projetado e excesso são calculados no
núcleo determinístico. Dias inválidos são protegidos com mínimo de um.

## Ausência de efeitos

Executar a simulação:

- não cria `transactions`;
- não cria `impulse_items`;
- não cria `future_contributions`;
- não altera potes nem saldo;
- não mantém estado entre chamadas;
- não carrega registros ou identificadores de usuário.

O isolamento entre usuários vem de duas fronteiras: os dados financeiros que
alimentam a Home já são consultados com o usuário ativo, e o simulador é uma
função pura que recebe somente os três valores necessários. A resposta não contém
perfil, registros ou identificadores capazes de misturar contextos.

## Interface

O modal preserva a linguagem acolhedora e identifica explicitamente que nenhum
valor foi movimentado. Ele exibe valor da compra, dias considerados, Cota Diária
antes e depois e diferença diária. A única ação disponível é fechar a simulação.

## Testes

`tests/purchaseSimulator.test.ts` cobre:

- contagem de registros antes e depois da simulação;
- preservação de saldos e potes;
- compra com saldo suficiente;
- compra com saldo insuficiente;
- duas simulações consecutivas sem efeitos acumulados;
- independência de chamadas com contextos financeiros de usuários distintos.

## Validação executada

- Testes focados:
  `node --test --test-isolation=none tests/purchaseSimulator.test.ts tests/financialCore.test.ts`
  — 14 testes aprovados.
- Suíte completa:
  `node --test --test-isolation=none tests/*.test.ts`
  — 34 testes aprovados e 1 teste de integração ignorado por exigir credenciais
  explícitas do Supabase.
- Typecheck:
  `node node_modules/typescript/bin/tsc -b --pretty false`
  — aprovado sem diagnósticos.
- Build:
  `node node_modules/vite/bin/vite.js build`
  — aprovado; o Vite manteve o aviso preexistente de chunk JavaScript maior que
  500 kB.
