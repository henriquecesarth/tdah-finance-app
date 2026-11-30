# Tarefa 11 — Valores falados por extenso e desambiguação na frase

Implementa a **Prioridade 2** descrita em [docs/tasks/08-voice-diagnosis.md](08-voice-diagnosis.md), adicionando suporte determinístico a valores falados por extenso em português e escolha segura do valor monetário quando a frase contém horários, datas ou quantidades.

---

## 1. Conversor puro por extenso (`src/domain/spokenAmount.ts`)

- Sem dependências externas nem aritmética em ponto flutuante: toda saída é montada como decimal canônico e convertida via `toCents` (`bigint` em centavos) de `src/domain/financialCore.ts`.
- Limite explícito: valores até `MAX_SPOKEN_REAIS = 999_999`. Expressões acima de 999.999 ou contendo escalas maiores (`milhão`, `milhões`, `bilhão`, `bilhões`, `trilhão`, `trilhões`) retornam `null`.
- Formas suportadas em `parseSpokenAmount`:
  - cardinais de `1` a `999.999` (com ou sem acento: `"trinta reais"`, `"trinta e cinco"`, `"cento e vinte"`, `"mil e duzentos"`, `"dois mil e quinhentos"`, `"um real"`);
  - centavos isolados (`"cinquenta centavos"` -> `50n`);
  - formas compostas ou mistas (`"35 reais e 50 centavos"` -> `3550n`);
  - forma coloquial implícita `<1..99> e <10..99>` (`"dois e cinquenta"` -> `250n`), distinguida de cardinais compostos como `"trinta e cinco"` (`3500n`);
  - expressões não monetárias (`"meia dúzia"`, `"cento"`, `"zero reais"`) retornam `null`.
- `extractSpokenAmountSpans(text)` ignora artigos indefinidos soltos (`"um"`/`"uma"` sem `real/reais`, `centavos`, `mil` ou `e <centavos>`), evitando falso positivo em `"Comprei um fone"` ou `"um trabalho extra"`.

---

## 2. Escolha do valor e revisão da Tarefa 09 (`src/domain/transactionInterpretation.ts`)

`resolveTranscriptAmount(text)` substitui a antiga rejeição global quando há múltiplos números ou tokens não monetários:

1. **Revisão da regra da Tarefa 09 (tokens não monetários):**
   - Antes da extração de candidatos, horários (`"às 19.30"`, `"19:30"`, `"19h30"`, `"duas horas"`), datas (`"dia 15"`, `"10/11"`, `"5 de novembro"`) e unidades físicas/percentuais (`"1.5 litro"`, `"2 kg"`, `"500 ml"`, `"10%"`) são mascarados com espaços preservando índices.
   - Com isso, `"gastei 30 no mercado às 19.30"` descarta `"às 19.30"` e resolve `3000n` sem que o ponto da hora invalide a frase inteira.
   - Em contrapartida, pontos ambíguos ligados a dinheiro ou sem contexto não monetário (`"Gastei 1.5 reais"`, `"Gastei 10.99 reais"`, `"Gastei 0.500 reais"`, `"Gastei 1,200.50 reais"`) continuam retornando `null` e pedindo confirmação (`422 confirmation_required`, `fields: ['amount']`).
2. **Bloqueio de divisão/parcelamento:** frases com `dividi`, `rachei`, `parcelei`, `em <N>x/vezes/parcelas` ou `<N>x/vezes/parcelas de` (ex.: `"dividi 100 reais em 4"`) retornam `null` para confirmar se o valor é o total ou a parcela.
3. **Prioridade entre múltiplos candidatos:**
   - se houver exatamente um candidato com marcador monetário explícito (`R$`, `real`, `reais`, `centavo`, `centavos`), ele é escolhido (`"2 cafés por 18 reais"` -> `1800n`);
   - sem marcador de moeda único, prefere candidato único precedido por `"por"` e, em seguida, por `"de"`;
   - empates (ex.: `"Gastei 20 reais e 30 reais"`), disjunções com `"ou"` (`"50 ou 60 reais"`) ou frases com `"cada"` retornam `null` (pedindo confirmação).

---

## 3. Prompt da Groq e Edge Function

- **Não foram alterados:** o modelo `llama-3.1-8b-instant` em `supabase/functions/parse-transaction/handler.ts` já extrai valores por extenso e desconsidera horários/quantidades no JSON de saída; toda a restrição estava na camada determinística de `src/domain/transactionInterpretation.ts`.

---

## 4. Validação executada

- `tests/spokenAmount.test.ts`: escritos primeiro em etapa RED (falha inicial `ERR_MODULE_NOT_FOUND` antes da criação de `src/domain/spokenAmount.ts`).
- `npm test`: **104** testes aprovados (incluindo os 22 casos/subtestes de `tests/spokenAmount.test.ts` e toda a regressão de `tests/parseTransaction.test.ts`), **1** teste de integração Supabase pulado (`tests/idempotency.integration.test.ts`), **0** falhas.
- `npm run lint`: aprovado sem erros nem avisos.
- `npm run build`: `tsc -b && vite build` aprovado.
