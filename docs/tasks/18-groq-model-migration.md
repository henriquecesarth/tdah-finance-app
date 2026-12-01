# Tarefa 18 — Migração do modelo da Groq em `parse-transaction`

## Contexto e Causa Raiz

Em produção, toda chamada à Edge Function `parse-transaction` passou a falhar com HTTP `502 provider_unavailable`.

- **Causa raiz:** A Groq descomissionou o modelo `llama-3.1-8b-instant` em **16/08/2026** (para o tier gratuito / developer, conforme `https://console.groq.com/docs/deprecations`). Chamadas com esse ID retornavam HTTP `400` (`error.code = "model_decommissioned"`), que o handler convertia diretamente em `502 provider_unavailable` sem registrar o código retornado no console da função.
- **Substituto oficial recomendado pela Groq:** `openai/gpt-oss-20b`.

---

## Verificação na Documentação Oficial da Groq (`openai/gpt-oss-20b`)

Consultada a documentação da Groq (`docs/model/openai/gpt-oss-20b`, `docs/structured-outputs`, `docs/reasoning` e `docs/api-reference`):

- **`response_format: { type: 'json_object' }`:** suportado pelo `openai/gpt-oss-20b` (JSON Object Mode). Exige instrução explícita para retornar JSON no prompt, já presente em `TRANSACTION_SYSTEM_PROMPT` (`src/domain/transactionInterpretation.ts`).
- **`reasoning_effort` e isolamento do raciocínio:** o `openai/gpt-oss-20b` é um modelo de raciocínio e aceita `reasoning_effort` com valores `'low' | 'medium' | 'high'` (padrão `'medium'`). Quando JSON mode está ativo, o raciocínio não é misturado em tags `<think>` dentro de `choices[0].message.content`.
- **`max_tokens`:** como os tokens internos de raciocínio consomem parte do orçamento de geração antes da resposta JSON final, o limite foi elevado de `220` para `1024` (com `reasoning_effort: 'low'`) para evitar truncamento.
- **Validação de domínio:** toda a validação estrita de 6 chaves, invariantes financeiras e comparação determinística em `src/domain/transactionInterpretation.ts` permaneceu intacta.

---

## Alterações Implementadas

1. **Modelo configurável e parâmetros de raciocínio (`supabase/functions/parse-transaction/handler.ts`):**
   - Extraídas as constantes `DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b'`, `GROQ_MODEL = (typeof Deno !== 'undefined' ? Deno.env.get('GROQ_MODEL') : undefined)?.trim() || DEFAULT_GROQ_MODEL` (com guarda para execução direta no Node.js durante os testes), `GROQ_REASONING_EFFORT = 'low'` e `GROQ_MAX_TOKENS = 1024`.
   - `createParseTransactionHandler` aceita também `getModel` opcional em `HandlerDependencies` e envia `model`, `response_format: { type: 'json_object' }`, `reasoning_effort: 'low'`, `temperature: 0` e `max_tokens: 1024`.

2. **Observabilidade segura em erros `!ok` da Groq (`supabase/functions/parse-transaction/handler.ts`):**
   - Quando `!groqResponse.ok`, `readSafeGroqErrorCode` lê apenas `error.code` validado por allow-list regex (`^[a-z0-9_.:-]{1,64}$`) e bloqueando padrões de segredo (`gsk_|bearer|authorization`).
   - Registra `JSON.stringify({ scope: 'parse-transaction', status: groqResponse.status, errorCode })` via `console.error`, sem nunca registrar texto do usuário, `GROQ_API_KEY`, headers ou `error.message` do provedor.
   - Para erros não-429, mantém a resposta HTTP `502` com `code: 'provider_unavailable'` e a mesma mensagem genérica ao cliente.

3. **Tratamento dedicado de rate limit `429` (`handler.ts`, `src/services/aiEdgeClient.ts`, `src/domain/voiceConfirmation.ts`):**
   - Quando `groqResponse.status === 429`, a Edge Function responde HTTP `429` com `code: 'rate_limited'` e a mensagem `"Muitos registros seguidos. Espere um minuto ou complete os campos abaixo."`.
   - `AIServiceErrorCode` e `safeErrorFromPayload` em `src/services/aiEdgeClient.ts` mapeiam `'rate_limited'` para `RATE_LIMITED_VOICE_MESSAGE` sem propagar texto remoto.
   - `classifyVoiceFailure` em `src/domain/voiceConfirmation.ts` trata `code === 'rate_limited'` explicitamente, preservando o fluxo de edição inline (`CompletionForm`) com transcrição e campos já inferidos deterministicamente.

4. **Testes automatizados com `fetch` mockado (`tests/parseTransaction.test.ts`, `tests/aiService.test.ts`, `tests/voiceConfirmation.test.ts`):**
   - Verificação do payload enviado para a Groq (`openai/gpt-oss-20b`, `reasoning_effort: 'low'`, `max_tokens: 1024`, `response_format: { type: 'json_object' }`) e override por `GROQ_MODEL`.
   - Simulação de HTTP `400` com `error.code: 'model_decommissioned'` confirmando log seguro (`status: 400`, `errorCode: 'model_decommissioned'`) sem vazamento de texto/chave e retorno `502 provider_unavailable`.
   - Simulação de HTTP `429` ponta a ponta confirmando log seguro, retorno `429 rate_limited`, conversão em `AIServiceError` e geração do `VoiceCompletionPlan` com a mensagem própria.

5. **Documentação de deploy (`README.md` e `AGENTS.md`):**
   - Adicionada a seção `## Deploy` deixando explícito que a Vercel publica apenas o frontend (`dist/`) e não publica Supabase Edge Functions, sendo obrigatório rodar `npx supabase functions deploy parse-transaction` após alterações em `supabase/functions/`.

---

## Validação Executada

- `npm run lint`: aprovado sem erros nem avisos.
- `npm test`: **188** testes aprovados (`tests/parseTransaction.test.ts`, `tests/aiService.test.ts`, `tests/voiceConfirmation.test.ts` e restante da suíte), **1** teste de integração local do Supabase pulado (`tests/idempotency.integration.test.ts` sem variáveis `TEST_SUPABASE_*`), **0** falhas.
- `npm run build`: `tsc -b && vite build` aprovado.

---

## Passo Manual Pós-Merge

1. Publicar a Edge Function atualizada no projeto Supabase de produção:
   ```bash
   npx supabase functions deploy parse-transaction
   ```
2. (Opcional) Caso deseje fixar ou testar outro modelo sem novo deploy de código, definir o secret `GROQ_MODEL` no Supabase (`npx supabase secrets set GROQ_MODEL=openai/gpt-oss-20b`).
3. Executar smoke test de voz/texto autenticado em produção e conferir os logs da função no Dashboard do Supabase.
