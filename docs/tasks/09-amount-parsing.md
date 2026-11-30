# Tarefa 09 — Interpretação determinística de valores brasileiros

## Causa raiz corrigida

Em `src/domain/transactionInterpretation.ts`, `parseBrazilianNumber` removia os pontos apenas quando a string continha vírgula e ponto simultaneamente. Com isso:

- `"1.200"` (ponto de milhar sem vírgula, comum na transcrição de voz `pt-BR`) era enviado como `"1.200"` para `toCents`, resultando em `120n` (R$ 1,20) em vez de `120000n` (R$ 1.200,00);
- `"12.345.678"` falhava no parse decimal de `toCents`, retornando `0n` e sendo descartado por `extractSourceAmounts`;
- decimais com ponto no estilo inglês (`"1.5"`, `"10.99"`) não eram bloqueados como ambíguos na extração.

## Gramática aceita em `pt-BR`

Toda conversão monetária continua delegada exclusivamente a `toCents` (`bigint` em centavos) de `src/domain/financialCore.ts`.

`parseBrazilianNumber` aceita sinal opcional (`+` / `-`) e prefixo monetário opcional (`R$` com ou sem espaço) antes de um destes quatro formatos não ambíguos:

| Formato | Expressão regular (sem sinal/`R$`) | Exemplo | Normalização para `toCents` | Centavos (`bigint`) |
| --- | --- | --- | --- | --- |
| Inteiro simples | `^\d+$` | `"30"` | `"30"` | `3000n` |
| Decimal com vírgula | `^\d+,\d+$` | `"2,50"` | `"2.50"` | `250n` |
| Milhar com ponto e centavos opcionais | `^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$` | `"1.200"`, `"R$ 1.200"`, `"1.200,50"`, `"12.345.678"` | `"1200"`, `"1200.50"`, `"12345678"` | `120000n`, `120050n`, `1234567800n` |
| Milhar com espaço e centavos opcionais | `^[1-9]\d{0,2}(?:[\t \u00A0\u202F]\d{3})+(?:,\d+)?$` | `"1 200"` | `"1200"` | `120000n` |

`extractSourceAmounts` usa `SOURCE_NUMERIC_TOKEN_REGEX` para capturar tokens numéricos completos (incluindo múltiplos grupos de milhar com ponto ou espaço, prefixo `R$` e sinal negativo) sem partir números no meio.

## Regra para formatos ambíguos

No padrão brasileiro, o separador decimal é a vírgula (`,`) e o ponto (`.`) é reservado a agrupamentos exatos de três dígitos sem zero à esquerda no primeiro bloco.

- Qualquer número fora dos quatro padrões acima — como `"1.5"`, `"10.99"`, `"0.500"`, `"1,200.50"` ou `"1.200.50"` — retorna `null` em `parseBrazilianNumber`.
- Se qualquer token numérico encontrado na frase resultar em `null`, `extractSourceAmounts` retorna `[]` imediatamente.
- Em `validateTransactionContext`, isso dispara `422 confirmation_required` com `fields: ['amount']`, preferindo pedir confirmação explícita ao usuário a adivinhar entre decimal em inglês e milhar incompleto.

## Escopo fora desta tarefa

- Números por extenso (ex.: `"trinta reais"`, `"dois e cinquenta"`, `"mil e duzentos"`) continuam fora desta etapa e serão tratados em tarefa própria.

## Validação executada

- Testes TDD em `tests/parseTransaction.test.ts` (Groq mockada):
  - Etapa RED: `"1.200"`, `"12.345.678"` e `"R$ 1.200"` falharam com HTTP `422` antes da correção.
  - Etapa GREEN (`npm test`): 72 aprovados, 1 teste de integração Supabase (`tests/idempotency.integration.test.ts`) pulado por falta de variáveis `TEST_SUPABASE_*`, 0 falhas.
- Requisito de runtime adicionado ao `package.json`: `"engines": { "node": ">=22" }`.
