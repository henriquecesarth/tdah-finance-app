# Tarefa 08 — Diagnóstico do registro por voz

Este documento descreve o fluxo ponta a passo do registro por voz, mapeia os pontos de falha observados no código atual, simula 15 frases realistas em português contra as regras implementadas (sem chamar a API real da Groq), propõe correções priorizadas e detalha como decompor `VoiceInputModal.tsx` (857 linhas).

---

## 1. Fluxo completo passo a passo

```text
VoiceFAB.onPointerDown (handlePress)
  -> App.handleVoicePress() -> abre VoiceInputModal
  -> useVoiceRecorder.startListening() [Web Speech API, pt-BR]
  -> VoiceInputModal.processTranscript(transcript)
  -> aiService.parseTransactionWithAI(text)
  -> aiEdgeClient.parseTransactionViaEdgeFunction(text, invoke)
  -> Supabase Edge Function parse-transaction (handler.ts -> Groq llama-3.1-8b-instant)
  -> transactionInterpretation.interpretModelResponse(text, rawContent) [servidor]
  -> aiEdgeClient revalida com parseModelTransaction + validateTransactionContext [cliente]
  -> roteamento:
       - ask_purchase_decision -> PurchaseDecisionModal (simulação pura)
       - log_transaction / impulse_quarantine -> confirmação + UndoSnackbar (3s)
         -> App.handleTransactionSaved -> financeService.addTransaction
         -> fila offline IndexedDB -> RPC execute_financial_command (ou localStorage)
```

### Etapa 1 — Disparo e abertura do modal

1. **`src/components/VoiceFAB.tsx` (`VoiceFAB`, `handlePress`):** o botão flutuante usa `onPointerDown={handlePress}` (linha 55). Ao tocar, dispara vibração curta (`navigator.vibrate(30)`) e chama `onPress?.()`.
2. **`src/App.tsx` (`handleVoicePress`):** define `setIsVoiceModalOpen(true)` (linha 195), montando `<VoiceInputModal isOpen={isVoiceModalOpen} ... />` (linhas 428–433).
3. **`src/components/VoiceInputModal.tsx` (`VoiceInputModal`):**
   - O `useEffect` de abertura/fechamento (linhas 232–241) zera `autoStartedRef.current = false`, define `phase = { tag: 'idle' }` e chama `resetTranscript()`.
   - Um segundo `useEffect` (linhas 244–253) agenda `setTimeout(() => handleStartListening(), 350)` quando `isOpen && !autoStartedRef.current && isSupported`.
   - `handleStartListening()` (linhas 272–276) chama `resetTranscript()`, muda a máquina de estados para `{ tag: 'listening' }` e invoca `startListening()`.

### Etapa 2 — Captura de áudio e transcrição (Web Speech API)

4. **`src/hooks/useVoiceRecorder.ts` (`useVoiceRecorder`):**
   - `isSupported` verifica `window.SpeechRecognition` ou `window.webkitSpeechRecognition` (linhas 96–98).
   - `startListening()` (linhas 125–232) aborta qualquer instância anterior em `recognitionRef.current`, cria uma nova instância e configura:
     - `recognition.lang = 'pt-BR'` (linha 154);
     - `recognition.continuous = false` (linha 155);
     - `recognition.interimResults = true` (linha 156);
     - `recognition.maxAlternatives = 1` (linha 157).
   - **`onstart` (linhas 159–174):** ativa `isListening = true` e cria `silenceTimerRef` de **5.000 ms** que chama `recognitionRef.current.stop()`, seta `isListening = false` e define `error = 'Nenhum som detectado. Que tal tentar de novo?'`.
   - **`onresult` (linhas 176–196):** cancela `silenceTimerRef` no primeiro resultado, percorre `results` a partir de `event.resultIndex`, concatena alternativas com `result.isFinal === true` em `transcript` e as demais em `interimTranscript`.
   - **`onerror` (linhas 198–216):** cancela o timer, marca `isPermissionDenied = true` para `not-allowed` / `service-not-allowed`, traduz códigos conhecidos (`no-speech`, `audio-capture`, `network`, `aborted`, `language-not-supported`) e seta `isListening = false`.
   - **`onend` (linhas 218–222):** cancela o timer, seta `isListening = false` e **zera `interimTranscript`** (`setInterimTranscript('')`).
   - **`stopListening` (linhas 107–116):** limpa o timer e chama `recognitionRef.current.stop()`.

### Etapa 3 — Disparo da interpretação e transporte

5. **`src/components/VoiceInputModal.tsx` (`useEffect` pós-gravação e `processTranscript`):**
   - O `useEffect` das linhas 256–261 observa `[isListening]` e dispara `void processTranscript(transcript)` somente quando `!isListening && transcript && phase.tag === 'listening'`.
   - `processTranscript(text)` (linhas 278–302) valida `text.trim()`, muda para `{ tag: 'processing', transcript: trimmed }` e chama `parseTransactionWithAI(trimmed)`.
   - `src/components/VoiceInputModal.tsx` também aciona `processTranscript` diretamente pelo botão `"Processar com IA ✨"` quando `!isSupported || isPermissionDenied` na fase `idle` (linhas 463–506).
6. **`src/services/aiService.ts` (`parseTransactionWithAI`):** cria o `EdgeFunctionInvoker` com `supabase.functions.invoke` (ou `null` quando não há cliente Supabase configurado) e delega para `parseTransactionViaEdgeFunction(text, invoke)`. (`src/services/groq.ts` é apenas um reexport de compatibilidade).
7. **`src/services/aiEdgeClient.ts` (`parseTransactionViaEdgeFunction`):**
   - Se `invoke === null`, lança `AIServiceError('...', 'edge_function_not_configured')` (linhas 133–138).
   - Chama `invoke('parse-transaction', { body: { text } })` (linha 142).
   - Lê erros via `safeErrorFromPayload` e `readFunctionErrorPayload` (linhas 68–127, 150–162). Para erros de interpretação (`confirmation_required`, `invalid_model_response`, `invalid_domain_response`), descarta a mensagem vinda do servidor e aplica o mapa fixo `validationMessages` (linhas 46–50).
   - Em resposta 200, **revalida no cliente** com `validateTransactionContext(text, parseModelTransaction(JSON.stringify(result.data)))` (linhas 171–175).

### Etapa 4 — Edge Function e validação de domínio

8. **`supabase/functions/parse-transaction/index.ts` e `handler.ts` (`createParseTransactionHandler`):**
   - `index.ts` expõe `serve(createParseTransactionHandler())`.
   - `handler.ts` (linhas 56–167) responde `OPTIONS` com CORS `*`, rejeita métodos diferentes de `POST` (`405`), valida JSON com `text` string não vazia e `<= 500` caracteres (`400`), lê `GROQ_API_KEY` de `Deno.env.get` (`500` se ausente) e faz `fetch` para `https://api.groq.com/openai/v1/chat/completions` com:
     - `model: 'llama-3.1-8b-instant'`
     - `response_format: { type: 'json_object' }`
     - `temperature: 0`
     - `max_tokens: 220`
     - `messages`: `TRANSACTION_SYSTEM_PROMPT` + `text.trim()`.
   - Extrai `choices[0]?.message?.content` e chama `interpretModelResponse(text.trim(), rawContent)` (linha 158). Erros `TransactionInterpretationError` viram HTTP `422` (`confirmation_required`) ou `502` (`invalid_model_response` / `invalid_domain_response`).
9. **`src/domain/transactionInterpretation.ts` (`interpretModelResponse`, `parseModelTransaction`, `validateTransactionContext`):**
   - `parseModelTransaction(rawContent)` (linhas 164–215): exige objeto JSON único sem texto externo, exatamente as 6 chaves (`amount`, `category`, `description`, `intent`, `is_impulse`, `type`), enums válidos, `description` entre 1 e 120 caracteres, `normalizeMoney(amount)` positivo via `toCents`/`fromCents` e invariantes em `assertDomainRules` (linhas 135–158).
   - `validateTransactionContext(text, parsed)` (linhas 318–343): chama `inferTranscriptSignals(text)` (linhas 247–298) usando `extractSourceAmounts` + `parseBrazilianNumber` e regex de palavras-chave de intenção e pote; rejeita se houver ambiguidade ou divergência entre a frase e a saída do modelo.

### Etapa 5 — Confirmação, decisão, undo e persistência

10. **`src/components/VoiceInputModal.tsx` (`processTranscript`, `handleConfirm`, `handleUndo`):**
    - Ao receber `parsed`, anexa `idempotencyKey: createIdempotencyKey()` (linha 288).
    - Se `parsed.intent === 'ask_purchase_decision'`, chama `onPurchaseDecision(parsed)` e `onClose()`, abrindo `src/components/decision/PurchaseDecisionModal.tsx` (simulação pura via `decisionEngine.simulatePurchase`, sem gravar).
    - Caso contrário, vai para `phase = { tag: 'confirming', transcript, parsed }` (linha 295).
    - Ao confirmar (`handleConfirm`, linhas 309–325), entra em `phase = 'success'`, toca som/vibração e inicia `undoTimerRef` de `UNDO_SECONDS = 3` segundos. Ao fim do timer, chama `onTransactionSaved(parsed)` e `onClose()`.
11. **`src/App.tsx` (`handleTransactionSaved`, linhas 209–229) -> `src/services/financeService.ts` (`addTransaction`, linhas 1461–1715):**
    - Revalida valores em centavos, categoria, intenção e tipo; gera comando `log_transaction` ou `impulse_quarantine` com `idempotencyKey`; enfileira em IndexedDB (`enqueueOfflineFinancialCommand`) e tenta enviar imediatamente (`flushOfflineQueue` -> RPC `execute_financial_command`), ou grava em `localStorage` via `executeLocalFinancialCommand` no modo demo.

---

## 2. Pontos de falha prováveis

### A. Captura na Web Speech API (`useVoiceRecorder.ts` + `VoiceInputModal.tsx`)

1. **Idioma `pt-BR` vs mensagem enganosa:** `recognition.lang = 'pt-BR'` está configurado (`useVoiceRecorder.ts:154`), porém a mensagem quando não há suporte diz `"Use o Chrome no Android"` (`linha 130`), ignorando desktop/iOS e sem orientar o usuário para a digitação alternativa.
2. **`continuous = false` corta frases naturais no meio (`useVoiceRecorder.ts:155`):** qualquer hesitação curta do usuário (ex.: *"Gastei... é... trinta e cinco reais no mercado"*) faz o motor encerrar a sessão após a primeira palavra e enviar um fragmento incompleto sem valor para a IA.
3. **Descarte de `interimTranscript` e congelamento na fase `listening`:**
   - `onresult` só acumula em `transcript` quando `result.isFinal === true` (`linhas 185–194`).
   - `onend` limpa `interimTranscript` (`linha 221`) antes de `VoiceInputModal` reagir.
   - `VoiceInputModal.tsx:256–261` só processa quando `!isListening && transcript && phase.tag === 'listening'`.
   - **Consequências:**
     - Se o usuário clica em `"Parar e processar"` antes do motor emitir `isFinal`, ou se o motor encerra no meio, o trecho parcial em `interimTranscript` é perdido (corta o fim da frase ou perde tudo).
     - Se o usuário clica em `"Parar e processar"` sem ter falado nada (`transcript === ''` e nenhum `onerror` foi emitido), `isListening` vira `false`, o `useEffect` não faz nada e o modal **fica travado na tela `"Ouvindo..."`** com as barras paradas.
4. **Timer de silêncio só atua antes da primeira palavra (`useVoiceRecorder.ts:163–178`):** `silenceTimerRef` dispara em 5s a partir de `onstart`, mas é cancelado no primeiro `onresult` e nunca mais é rearmado. Se a gravação ficar presa esperando resultado final, não há timeout de segurança.
5. **Dependência e cleanup:** `VoiceInputModal.tsx:252` e `260` suprimem `react-hooks/exhaustive-deps`; na linha 261, se `transcript` chegar atrasado após `isListening` mudar para `false`, o efeito não roda de novo. Além disso, `src/utils/mediaCleanup.ts` existe no repo, mas não é importado por nenhum arquivo.

### B. Compatibilidade de navegadores e PWA instalado

6. **Firefox (desktop e Android):** não implementa `SpeechRecognition` nem `webkitSpeechRecognition`. `isSupported` retorna `false`, caindo no fallback manual de `idle` (`VoiceInputModal.tsx:463–506`), porém o texto exibido mistura dois cenários diferentes: *"O microfone está bloqueado nas configurações do seu navegador ou não é suportado."*
7. **iOS / Safari (navegador e PWA `standalone`):**
   - `VoiceInputModal.tsx:247–249` inicia `startListening()` dentro de `setTimeout(..., 350)` em um `useEffect`. No Safari/WebKit, o atraso assíncrono quebra a cadeia de *user gesture* exigida para abrir o microfone/reconhecimento de voz; além disso, `VoiceFAB.tsx:55` usa `onPointerDown` em vez de `onClick` (que não conta de forma consistente como gesto de ativação no iOS).
   - Em PWA instalado no iOS (`apple-mobile-web-app-capable="yes"` em `index.html:16` e `display: 'standalone'` em `vite.config.ts:34`), o WebKit frequentemente bloqueia ou restringe `webkitSpeechRecognition` com `service-not-allowed` / `not-allowed` (ou exige Ditado ativado no sistema).
   - Quando ocorre `not-allowed` ou `service-not-allowed` uma única vez (`useVoiceRecorder.ts:201–203`), `isPermissionDenied` vira `true` e **nunca mais é resetado** naquela sessão, impedindo nova tentativa mesmo se o usuário liberar a permissão depois.
8. **Atalho PWA `/?action=voice` inativo:** `vite.config.ts:73` registra o shortcut de aplicativo com `url: '/?action=voice'`, mas nem `App.tsx` nem `VoiceInputModal.tsx` leem `window.location.search` para abrir o modal automaticamente ao tocar no atalho.

### C. Rejeição determinística em `src/domain/transactionInterpretation.ts`

9. **Números falados por extenso não são extraídos (`extractSourceAmounts`, linhas 231–237):**
   - A regex busca apenas algarismos (`\d`). Quando o reconhecimento de voz (ou o usuário digitando) produz `"trinta e cinco reais"`, `"dois e cinquenta"` ou `"mil e duzentos"`, `extractSourceAmounts` retorna `[]`.
   - Como `amounts.length !== 1` (linha 252), `validateTransactionContext` sempre lança `422 confirmation_required` com `fields: ['amount']`, **mesmo que a Groq tenha entendido e retornado o número exato**.
10. **Valores compostos com `"e"` viram dois números separados:**
    - Se a Web Speech API transcrever `"dois e cinquenta"` como `"2 e 50"` ou `"trinta e cinco e cinquenta"` como `"35 e 50"` ou `"35 reais e 50 centavos"`, `extractSourceAmounts` extrai `[200n, 5000n]` ou `[3500n, 5000n]`. Como `amounts.length === 2 !== 1`, a frase é rejeitada em `amount`.
11. **Bug de parse em milhares com ponto sem vírgula (`parseBrazilianNumber`, linhas 217–229):**
    - `extractSourceAmounts` captura `"1.200"` (forma padrão como o Google Speech `pt-BR` transcreve `"mil e duzentos"`).
    - Em `parseBrazilianNumber`, pontos só são removidos quando `compact.includes(',') && compact.includes('.')` (linha 221). Para `"1.200"` (só ponto, sem vírgula), cai em `toCents("1.200")`, que interpreta `.200` como fração decimal e retorna **`120n` (R$ 1,20)**!
    - A IA retorna `1200` (`120000n`), a comparação `signals.amountCents !== toCents(parsed.amount)` (linha 331) falha e a frase é rejeitada como `amount`.
12. **Qualquer quantidade ou outro número na frase bloqueia o lançamento:**
    - Frases naturais como `"Comprei 2 cafés por 18 reais"` ou `"Paguei 3 parcelas de 50 reais"` produzem `amounts.length === 2`, caindo em `amounts.length !== 1` (linha 252) e exigindo confirmação de valor.
13. **Vocabulário estreito para intenção e contexto (`inferTranscriptSignals`, linhas 254–297):**
    - `loggedExpense` aceita apenas 8 verbos (`gastei|paguei|comprei|abasteci|guardei|reservei|mandei|coloquei`), `income` apenas 6 termos (`recebi|ganhei|vendi|entrou|trabalho extra|bico`), e `hasRecognizableExpenseContext` apenas 7 substantivos (`gasolina|combustível|combustivel|mercado|supermercado|fone|tênis|tenis`).
    - Frases nominais diretas como `"Almoço 35 reais no restaurante do pote livre"` (que é **literalmente o placeholder do modal** na linha 484!) ou `"Uber 22,90"` ficam com `uniqueIntents = []` e falham na linha 281 (`fields: ['intent']`).
    - Rendas coloquiais sem aqueles 6 termos (ex.: `"Caiu um pix de 150"`, `"Fiz uma venda de 80"`) ficam com `signals.type = 'expense'` (linha 293) e `uniqueIntents = []`, falhando em `intent`.
    - Falso conflito de categorias: `"conta"` está em `survival` (linha 267) e `"restaurante"` em `free` (linha 268), fazendo `"Paguei a conta do restaurante, 80 reais"` gerar `uniqueCategories = ['survival', 'free']` (`length > 1`, erro em `context`).
    - `"comida"` está em `contextSensitive` (linha 284), mas não há palavras como `"ifood"`, `"delivery"`, `"almoço"`, `"lanche"` ou `"padaria"` em `free` ou `survival`, fazendo `"Gastei 45 reais com comida no iFood"` falhar em `context`.

### D. Mensagens de erro, UX de confirmação e comportamento offline

14. **`aiEdgeClient.ts` apaga a explicação do erro de validação:** as linhas 46–50 e 72–82 substituem a `message` específica de `TransactionInterpretationError` pela string fixa `"Preciso que você confirme os dados antes de continuar."`. O usuário não sabe se faltou valor, intenção ou contexto.
15. **Tela de erro sem edição nem fallback manual:** quando ocorre `confirmation_required` (ou qualquer erro), `VoiceInputModal.tsx:296–301` joga fora a transcrição e os `confirmationFields`, mostrando apenas `"Algo deu errado"` + botão `"Tentar novamente"` por voz. Não há como editar o texto transcrito nem completar o campo que faltou (ex.: informar o valor ou escolher o pote).
16. **Backdrop fecha e cancela silenciosamente durante o Undo:** na fase `success` (`"✅ Gasto registrado!"`), `showCloseButton` oculta o botão `X` (`VoiceInputModal.tsx:797`), mas o backdrop (`linha 805`) continua com `onClick={handleClose}` (só desabilitado quando `phase.tag === 'listening'`). Se um usuário com TDAH tocar fora do sheet durante os 3 segundos da animação, `handleClose()` (linhas 357–361) cancela `undoTimerRef` e limpa `pendingTransactionRef.current = null` — **o gasto nunca é salvo**, embora a tela já tenha mostrado `"✅ Gasto registrado!"`.
17. **Cópias fixas e falha silenciosa ao persistir:**
    - `VoiceInputModal.tsx:163` (`"✅ Gasto registrado!"`) e `714` (`"Salvar gasto"`) tratam receitas (`extra_income`) como gasto.
    - `App.tsx:209–229` (`handleTransactionSaved`) não trata `result.success === false`: se `addTransaction` falhar (por exemplo, usuário em `PLACEHOLDER_USER_ID` ou erro na fila IndexedDB), nada é exibido ao usuário após o modal já ter fechado com `"✅ Gasto registrado!"`.
18. **Comportamento offline e modo demo sem Supabase:**
    - Quando `!isOnline`, `VoiceInputModal` renderiza o formulário offline (`linhas 368–457`), **mas o `useEffect` de auto-start (linhas 244–253) não verifica `isOnline`**: ele abre o microfone em segundo plano enquanto o formulário offline é exibido.
    - O formulário offline não contempla `extra_income` (só `survival`, `future`, `free`) e usa `<input type="number">` sem `inputMode="decimal"`.
    - No cenário "falso online" (`navigator.onLine === true` sem internet real, ou rede bloqueando Edge Function) ou no modo demonstração sem `.env` do Supabase (`edge_function_not_configured`), `VoiceInputModal` entra na tela de erro sem oferecer o formulário manual/offline como alternativa imediata.
19. **Ausência de timeout explícito na chamada à Groq (`handler.ts:94–110`):** `fetchGroq` não define `AbortSignal.timeout`, podendo deixar o modal preso em `"Entendendo..."` até o timeout padrão do runtime.

---

## 3. Simulação de 15 frases realistas em português

Análise estática baseada na leitura de `supabase/functions/parse-transaction/handler.ts`, `src/domain/transactionInterpretation.ts`, `src/services/aiEdgeClient.ts`, `src/components/VoiceInputModal.tsx` e dos contratos já verificados em `tests/parseTransaction.test.ts` (sem chamar a API real da Groq).

> **Nota sobre o erro exibido ao usuário:** em **todos** os casos em que o backend retorna HTTP `422 confirmation_required`, `aiEdgeClient.ts:47,77-81` substitui a mensagem detalhada por `"Preciso que você confirme os dados antes de continuar."`.

| # | Frase dita / transcrita | Sinais extraídos por `inferTranscriptSignals` | Saída esperada do modelo (Groq) | Resultado no código atual | Motivo técnico exato |
| --- | --- | --- | --- | --- | --- |
| 1 | `"Gastei 50 reais no mercado"` | `amountCents=5000n`, `intent=log_transaction`, `type=expense`, `category=survival` | `log_transaction`, `expense`, `50`, `survival`, `false` | **200 OK** (vai para confirmação) | Coberto em `tests/parseTransaction.test.ts`. |
| 2 | `"Gastei trinta e cinco reais na padaria"` | `amounts=[]` -> `ambiguous=['amount']`; `intent=log_transaction` | `log_transaction`, `expense`, `35`, `free`, `false` | **422 `confirmation_required`** (`fields: ['amount']`) | `extractSourceAmounts` não lê números por extenso (`\d` apenas). |
| 3 | `"Paguei dois e cinquenta no café"` | Se `"dois e cinquenta"`: `amounts=[]`; se `"2 e 50"`: `amounts=[200n, 5000n]` | `log_transaction`, `expense`, `2.5`, `free`, `false` | **422 `confirmation_required`** (`fields: ['amount']`) | Extenso não extraído, ou `"2 e 50"` gera 2 números (`length !== 1`). |
| 4 | `"Recebi mil e duzentos de um bico"` | Se `"mil e duzentos"`: `amounts=[]`; se `"1.200"` (Google Speech): `parseBrazilianNumber("1.200")=120n` (R$ 1,20) | `log_transaction`, `income`, `1200`, `extra_income`, `false` | **422 `confirmation_required`** (`fields: ['amount']`) | Extenso não extraído; se vier `"1.200"`, `120n !== 120000n` falha na linha 331. |
| 5 | `"Almoço 35 reais no restaurante do pote livre"` | `amountCents=3500n`, `category=free`, `uniqueIntents=[]` -> `ambiguous=['intent']` | `log_transaction`, `expense`, `35`, `free`, `false` | **422 `confirmation_required`** (`fields: ['intent']`) | Placeholder do modal falha na linha 281: sem verbo de `loggedExpense` e sem palavra de `hasRecognizableExpenseContext`. |
| 6 | `"Uber 22,90"` | `amountCents=2290n`, `uniqueIntents=[]` -> `ambiguous=['intent']` | `log_transaction`, `expense`, `22.9`, `free`, `false` | **422 `confirmation_required`** (`fields: ['intent']`) | Sem verbo de intenção e `"uber"` não está em `hasRecognizableExpenseContext`. |
| 7 | `"Comprei 2 cafés por 18 reais"` | `amounts=[200n, 1800n]` (`length=2`) -> `ambiguous=['amount']` | `log_transaction`, `expense`, `18`, `free`, `false` | **422 `confirmation_required`** (`fields: ['amount']`) | Quantidade `"2"` é extraída como segundo valor monetário, falhando em `amounts.length !== 1`. |
| 8 | `"Paguei a conta do restaurante, 80 reais"` | `amountCents=8000n`, `intent=log_transaction`, `uniqueCategories=['survival', 'free']` -> `ambiguous=['context']` | `log_transaction`, `expense`, `80`, `free`, `false` | **422 `confirmation_required`** (`fields: ['context']`) | `"conta"` casa `survival` e `"restaurante"` casa `free`, gerando conflito na linha 282. |
| 9 | `"Gastei 45 reais com comida no iFood"` | `amountCents=4500n`, `intent=log_transaction`, `contextSensitive=true` (`comida`), `uniqueCategories=[]` | `log_transaction`, `expense`, `45`, `free`, `false` | **422 `confirmation_required`** (`fields: ['context']`) | `"comida"` exige categoria explícita (linha 285), mas `"ifood"` não está mapeado em `free`. |
| 10 | `"Gasolina de 100 reais"` | `amountCents=10000n`, `intent=log_transaction` (via `hasRecognizableExpenseContext`), `contextSensitive=true`, `uniqueCategories=[]` | `log_transaction`, `expense`, `100`, `survival` ou `free`, `false` | **422 `confirmation_required`** (`fields: ['context']`) | Comportamento intencional coberto em `tests/parseTransaction.test.ts` (falta indicar trabalho vs lazer). |
| 11 | `"Gasolina para ir trabalhar, 100 reais"` | `amountCents=10000n`, `intent=log_transaction`, `category=survival` | `log_transaction`, `expense`, `100`, `survival`, `false` | **200 OK** (vai para confirmação) | Coberto em `tests/parseTransaction.test.ts`. |
| 12 | `"Caiu um pix de 150 reais da minha mãe"` | `amountCents=15000n`, `uniqueIntents=[]`, `type='expense'` -> `ambiguous=['intent']` | `log_transaction`, `income`, `150`, `extra_income`, `false` | **422 `confirmation_required`** (`fields: ['intent']`) | `"caiu"` / `"pix"` não casam `income`; além de falhar na linha 281, `signals.type` fica `'expense'` e divergiria na linha 333. |
| 13 | `"Recebi 300 reais de um trabalho extra"` | `amountCents=30000n`, `intent=log_transaction`, `type=income`, `category=extra_income` | `log_transaction`, `income`, `300`, `extra_income`, `false` | **200 OK** (vai para confirmação) | Coberto em `tests/parseTransaction.test.ts`; `income` ignora `"trabalho"` de `survival` (linha 269). |
| 14 | `"Tô pensando em comprar um fone de 200 reais"` | `amountCents=20000n`, `intent=impulse_quarantine`, `category=free` | `impulse_quarantine`, `expense`, `200`, `free`, `true` | **200 OK** (vai para confirmação 48h) | `\bpensando em comprar\b` e `\bfone\b` casam normalmente. |
| 15 | `"Será que dá pra comprar um tênis de 250 reais hoje?"` | `amountCents=25000n`, `intent=ask_purchase_decision`, `category=free` | `ask_purchase_decision`, `expense`, `250`, `free`, `false` | **200 OK** (abre `PurchaseDecisionModal`) | `\bdá\s+pra\b` casa `decision` e abre simulação sem persistir. |

**Resumo da simulação:** apenas **5 de 15** frases realistas passam pelo fluxo completo sem erro hoje; **10 de 15** caem em `422 confirmation_required` (9 delas por limitações de extração numérica ou vocabulário de intenção/categoria, e 1 por ambiguidade legítima de `"Gasolina de 100 reais"`).

---

## 4. Correções propostas em ordem de prioridade

Cada item abaixo foi dimensionado para virar uma tarefa pequena e independente, preservando as regras de `AGENTS.md`:

### Prioridade 1 — Estabilizar captura Web Speech, fim de fala e gesto de usuário
- **Arquivos:** `src/hooks/useVoiceRecorder.ts`, `src/components/VoiceInputModal.tsx`, `src/components/VoiceFAB.tsx`.
- **Mudanças:**
  - Manter `interimTranscript` acessível via ref/estado até o `onend` e usá-lo como fallback caso `transcript` esteja vazio ao parar (`"Parar e processar"` ou corte do motor).
  - Tratar `onend` sem nenhum texto (parada em silêncio) saindo da fase `listening` para erro amigável ou entrada manual, evitando congelamento.
  - Não executar auto-start de gravação quando `!isOnline` ou `!isSupported`.
  - Iniciar gravação diretamente no clique do usuário (ou usar `onClick` no FAB + botão de captura sem `setTimeout(350)`) para preservar ativação de mídia no Safari/iOS, e resetar `isPermissionDenied` quando o usuário tentar novamente.
  - Avaliar `continuous = true` com debounce curto de silêncio pós-fala (ex.: 1,5s–2s após último `onresult`) para não cortar pausas de TDAH no meio da frase.

### Prioridade 2 — Corrigir e expandir o parser determinístico de valores em português
- **Arquivos:** `src/domain/transactionInterpretation.ts`, `tests/parseTransaction.test.ts`.
- **Mudanças:**
  - Corrigir `parseBrazilianNumber` para tratar grupos de milhar com ponto sem vírgula (`^\d{1,3}(?:\.\d{3})+$`, ex.: `"1.200"` -> `120000n`).
  - Implementar conversor puro de numerais em português por extenso e expressões monetárias compostas (`"trinta e cinco reais"`, `"dois e cinquenta"`, `"35 reais e 50 centavos"`, `"mil e duzentos"`).
  - Quando houver múltiplos números na frase (ex.: `"2 cafés por 18 reais"`), priorizar ou casar o valor associado a marcadores monetários (`reais`, `R$`, `centavos`, `por <valor>`, `de <valor>`) antes de marcar `amount` como ambíguo.
  - Cobrir todos esses casos em `tests/parseTransaction.test.ts` (com Groq mockada).

### Prioridade 3 — Ampliar sinais determinísticos de intenção e contexto
- **Arquivos:** `src/domain/transactionInterpretation.ts`, `tests/parseTransaction.test.ts`.
- **Mudanças:**
  - Aceitar frases nominais curtas com valor explícito e sem sinal de dúvida/desejo (ex.: `"Almoço 35 reais..."`, `"Uber 22,90"`) como `log_transaction` padrão.
  - Ampliar sinais de `income` para expressões coloquiais (`caiu`, `pix recebido`, `salário`, `freela`, `reembolso`, `depósito`).
  - Resolver falsos conflitos de categoria (`"conta do restaurante/bar/café"` não deve ativar `survival` pelo substantivo `"conta"`) e mapear termos comuns como `"ifood"`, `"delivery"`, `"lanche"`, `"padaria"`, `"uber"`, `"farmácia"`.

### Prioridade 4 — Mensagens de confirmação por campo, fallback editável e proteção do Undo
- **Arquivos:** `src/services/aiEdgeClient.ts`, `src/components/VoiceInputModal.tsx`, `src/App.tsx`.
- **Mudanças:**
  - Em `aiEdgeClient.ts`, gerar mensagens controladas e específicas a partir de `error.confirmationFields` (ex.: distinguir falta de `amount`, `intent` ou `context` sem propagar texto remoto).
  - Em `VoiceInputModal.tsx`, preservar a transcrição e os dados parciais em caso de `confirmation_required` ou falha de rede/demo, permitindo editar valor/descrição/pote ou digitar o texto sem precisar regravar.
  - Desabilitar fechamento pelo backdrop durante `phase.tag === 'success'` para que o usuário não cancele sem querer o lançamento nos 3s do snackbar.
  - Ajustar textos de confirmação/snackbar para receitas (`extra_income`) e quarentena, e exibir feedback caso `handleTransactionSaved` receba `result.success === false`.

### Prioridade 5 — Modularização do modal, timeout na Edge Function e higiene PWA
- **Arquivos:** `src/components/VoiceInputModal.tsx` (quebra descrita na seção 5), `supabase/functions/parse-transaction/handler.ts`, `src/App.tsx`, `src/utils/mediaCleanup.ts`.
- **Mudanças:**
  - Aplicar a decomposição do `VoiceInputModal.tsx` sugerida abaixo.
  - Adicionar `signal: AbortSignal.timeout(12_000)` na chamada `fetchGroq` em `handler.ts` para evitar espera infinita.
  - Ler `/?action=voice` em `App.tsx` para suportar o shortcut já declarado no manifesto PWA (`vite.config.ts:73`), e remover ou integrar `src/utils/mediaCleanup.ts`.

---

## 5. Sugestão de decomposição do `VoiceInputModal.tsx` (857 linhas)

Hoje `src/components/VoiceInputModal.tsx` concentra em um único arquivo: máquina de estados da gravação, 4 subcomponentes inline (`SoundWave`, `LiveTranscript`, `UndoSnackbar`, `CATEGORY_META`), lógica de timer de undo, fallback offline completo, fallback manual para erro de permissão/suporte e renderização de todas as 6 fases.

Sugestão de separação mantendo a interface pública `VoiceInputModalProps` compatível com `App.tsx`:

```text
src/
├─ hooks/
│  └─ useVoiceTransactionFlow.ts   # Estado ModalPhase, auto-start seguro, processTranscript,
│                                  # idempotencyKey e timer de confirmação/undo
└─ components/
   ├─ VoiceInputModal.tsx          # Shell do bottom-sheet (backdrop, header, acessibilidade) (~100 linhas)
   └─ voice/
      ├─ categoryMeta.ts           # CATEGORY_META e formatCurrencyBRL compartilhados
      ├─ VoiceListeningView.tsx    # Fases 'idle' (pronto) e 'listening' (SoundWave + LiveTranscript)
      ├─ VoiceProcessingView.tsx   # Fase 'processing' com transcrição exibida
      ├─ VoiceConfirmationCard.tsx # Fase 'confirming' (valor, descrição, pote, aviso de impulso)
      ├─ VoiceSuccessView.tsx      # Fase 'success' + UndoSnackbar com barra drenando
      └─ VoiceManualFallbackForm.tsx # Formulário unificado: offline, sem suporte, permissão negada
                                     # e edição rápida pós-confirmation_required (com suporte a extra_income)
```

### Benefícios da quebra

- Isola a máquina de estados e os efeitos colaterais de timer/microfone em `useVoiceTransactionFlow.ts`, facilitando testes unitários da transição de fases.
- Unifica os dois formulários duplicados hoje dentro do modal (offline estruturado + textarea manual) em `VoiceManualFallbackForm.tsx`, permitindo também reaproveitá-lo quando `aiEdgeClient` retornar `confirmation_required` ou indisponibilidade em modo demo.
- Mantém cada componente visual focado em uma única fase (~60–130 linhas por arquivo).
