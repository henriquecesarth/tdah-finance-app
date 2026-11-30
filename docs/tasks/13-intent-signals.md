# Tarefa 13 — Sinais de intenção e categoria

Implementa a **Prioridade 3** descrita em [docs/tasks/08-voice-diagnosis.md](08-voice-diagnosis.md), ampliando os sinais determinísticos de intenção e categoria em `src/domain/transactionInterpretation.ts` (sem alterar `src/domain/spokenAmount.ts`) e alinhando `TRANSACTION_SYSTEM_PROMPT` ao novo vocabulário.

---

## 1. Sinais de intenção (`inferTranscriptSignals`)

Todas as expressões em `inferTranscriptSignals` passaram a usar fronteiras Unicode (`(?<![\p{L}\p{N}])...(?![\p{L}\p{N}])` com flag `/u`), evitando falhas do `\b` do JavaScript em palavras acentuadas (`água`, `tô`, `café`).

- **Frases nominais com valor explícito → `log_transaction` / `expense`:**
  - Quando `resolveTranscriptAmount` extrai um valor positivo (`amountCents !== null`), não há sinal de dúvida, quarentena ou receita, a frase não termina em `?` e `hasNominalDescription` identifica ao menos uma palavra descritiva fora do número/moeda/preposição, a intenção padrão é `log_transaction` e `type = 'expense'` (`"almoço 35 reais"`, `"uber 22,90"`, `"35 e 90 no almoço"`, `"ifood 48"`).
  - Valores isolados sem item nem verbo (ex.: `"50 reais"`) continuam exigindo confirmação em `intent`.
- **Receita (`log_transaction` / `income` / `extra_income`):**
  - **Fortes:** `recebi`, `ganhei`, `vendi`, `entrou`, `caiu`, `pix recebido`, `recebi [um] pix`, `transferência recebida`, `depósito recebido`, `me pagaram`, `pagaram-me`.
  - **Nominais (quando não acompanhados de verbo de gasto ou `future`):** `salário`, `freela`, `freelance`, `bico`, `trabalho extra`, `renda extra`, `hora extra`, `reembolso`, `depósito`.
  - Conflitos explícitos entre receita forte e despesa continuam pedindo confirmação em `intent`.
- **Dúvida e desejo preservados:**
  - `ask_purchase_decision`: `posso`, `devo`, `pode`, `dá para`/`dá pra`, `cabe`, `será que dá/posso/devo/cabe/compro/compensa/rola`, `compensa comprar`, `vale a pena comprar` (ex.: `"posso comprar um tênis de 300?"`).
  - `impulse_quarantine`: `pensando em comprar/pegar/trocar`, `quero comprar`, `tô/estou querendo`, `querendo comprar`, `queria comprar`, `vontade de comprar/pegar/pedir/ter`, `quarentena`, `de olho em` (ex.: `"tô querendo um fone de 200"`).

---

## 2. Falsos conflitos de `"conta"` e desambiguação do app `99`

- **Falsos conflitos de `"conta"`:**
  - Contas essenciais explícitas (`luz`, `água`, `energia`, `gás`, `internet`, `aluguel`, `condomínio`) mantêm `survival` (`"conta de luz 150"`, `"conta de água 90"`).
  - O termo genérico `conta`/`contas` **não** ativa `survival` quando há estabelecimento de alimentação/lazer (`restaurante`, `bar`, `boteco`, `pub`, `lanchonete`, `pizzaria`, `hamburgueria`, `churrascaria`, `cafeteria`, `padaria`, `balada`) ou `"pote livre"`, permitindo que `"conta do restaurante 120"` e `"conta do bar 80"` resolvam para `free` sem conflito.
- **App `99` (`NON_MONETARY_SPAN_PATTERNS` + `hasApp99`):**
  - Referências de transporte ao app `99` (`"99 22,90"`, `"paguei 25 na 99"`, `"99pop"`, `"corrida da 99"`) são mascaradas antes da extração numérica em `resolveTranscriptAmount` e reconhecidas por `hasApp99`.
  - Usos monetários como `"gastei 99 reais no mercado"` ou `"1 e 99"` continuam sendo tratados normalmente como valor, sem disparar `99` como aplicativo de transporte.

---

## 3. Tabela de vocabulário e categorias

| Termo na frase | Categoria esperada | Observação |
| --- | --- | --- |
| `ifood` | `free` | Delivery / alimentação fora (Cota Diária). |
| `delivery` | `free` | Pedido por entrega (Cota Diária). |
| `lanche` | `free` | Alimentação rápida na rua (Cota Diária). |
| `padaria` | `free` | Consumo diário avulso (Cota Diária). |
| `uber` | `free` *(padrão)* / `survival` *(trabalho)* | `free` quando avulso (`"uber 22,90"`); `survival` com contexto explícito de trabalho. |
| `99` (app) | `free` *(padrão)* / `survival` *(trabalho)* | Apenas em contexto de app (`"99 22,90"`, `"na 99"`, `"99pop"`). |
| `farmácia` (`farmacia`) | `survival` | Saúde e medicamentos essenciais. |
| `mercado` (`supermercado`) | `survival` | Abastecimento básico da casa. |
| `gasolina` (`combustível`) | `survival` *(padrão)* / `free` *(viagem, passeio ou lazer)* | Atualizado na Tarefa 14: sem contexto assume `survival` (deslocamento do dia a dia); `free` apenas com `viagem`, `passeio` ou `lazer`. |
| `aluguel` | `survival` | Moradia / despesa essencial. |
| `internet` | `survival` | Serviço essencial / despesa fixa. |

---

## 4. Fronteira com a IA e prompt

- `validateTransactionContext` nunca sobrescreve a resposta do modelo: quando a saída da Groq diverge de `signals` (ex.: `"ifood 48"` classificado como `survival`, `"conta do restaurante 120"` como `survival` ou `"freela 400"` como `expense`), a validação lança HTTP `422 confirmation_required` apontando o campo divergente.
- Em commit separado, `TRANSACTION_SYSTEM_PROMPT` em `src/domain/transactionInterpretation.ts` (consumido por `supabase/functions/parse-transaction/handler.ts`) foi alinhado com o vocabulário ampliado e os exemplos de frases nominais e receitas.

---

## 5. Validação executada

- **TDD:** os novos testes em `tests/parseTransaction.test.ts` foram adicionados primeiro e falharam antes da implementação (31 falhas iniciais na etapa RED).
- `npm test`: **151** testes aprovados (incluindo os novos blocos em `tests/parseTransaction.test.ts` e a regressão de `tests/spokenAmount.test.ts`), **1** teste de integração Supabase pulado (`tests/idempotency.integration.test.ts`), **0** falhas.
- `npm run lint`: aprovado sem erros nem avisos.
- `npm run build`: `tsc -b && vite build` aprovado.
