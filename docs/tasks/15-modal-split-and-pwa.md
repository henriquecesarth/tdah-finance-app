# Tarefa 15 — Decomposição do `VoiceInputModal`, timeout na Edge Function e higiene PWA

Implementa a **Prioridade 5** descrita em [docs/tasks/08-voice-diagnosis.md](08-voice-diagnosis.md), concluindo o ciclo de melhorias do registro por voz (tarefas 08 a 15).

---

## 1. Decomposição pura do `VoiceInputModal.tsx`

- Reduzido de **1.252** linhas para **230 linhas** em `src/components/VoiceInputModal.tsx`, preservando todos os textos, fluxos, IDs e regras existentes:
  - `src/hooks/useVoiceModalState.ts`: máquina de estados (`ModalPhase`), refs, timers (incluindo janela de 3s do Undo), listeners (`Escape` bloqueado em `'success'`, queda offline) e handlers.
  - `src/components/voice/voiceMeta.ts`: `CATEGORY_META`, `OPERATION_OPTIONS`, `OPERATION_LABELS`, `UNDO_SECONDS`, mensagens padrão e `formatCurrency`.
  - `src/components/voice/ListeningView.tsx`: `SoundWave`, `LiveTranscript`, tela `idle` (`"Pronto para ouvir"`) e gravação ativa `listening`.
  - `src/components/voice/ProcessingView.tsx`: estado `"Entendendo..."` com a transcrição capturada.
  - `src/components/voice/ConfirmView.tsx`: confirmação final com título/botão dinâmicos e callout de quarentena.
  - `src/components/voice/CompletionForm.tsx`: edição inline da Tarefa 14 sem regravar (transcrição editável, chips inferidos e apenas os campos faltantes).
  - `src/components/voice/SuccessView.tsx`: checkmark animado e `UndoSnackbar` com barra drenando em 3s.
  - `src/components/voice/ManualInputView.tsx`: fallback por digitação (`manual_input`, sem suporte ou permissão negada).
  - `src/components/voice/OfflineQuickForm.tsx`: formulário rápido offline.
  - `src/components/voice/ErrorView.tsx`: tela de erro com retry por voz ou digitação manual.

---

## 2. Timeout de 12s na Edge Function (`supabase/functions/parse-transaction/handler.ts`)

- Exportado `GROQ_TIMEOUT_MS = 12_000` (parametrizável via `HandlerDependencies.timeoutMs` para testes rápidos).
- A chamada `fetchGroq` envia `signal: AbortSignal.timeout(timeoutMs)`.
- Ao exceder o prazo, a requisição é abortada e cai no retorno controlado HTTP `502 provider_unavailable`, fazendo o frontend entrar automaticamente no fluxo de completar sem regravar (Tarefa 14) preservando transcrição e campos já inferidos.
- Testado com `fetch` mockado lento em `tests/parseTransaction.test.ts`.

---

## 3. Atalho PWA `/?action=voice` em `idle`

- `src/domain/voiceCapture.ts`: adicionados `consumeVoiceShortcutUrl(search, pathname, hash)` e parâmetro opcional `allowAutoStart` em `shouldAutoStartVoice`.
- `src/App.tsx`: ao carregar fora do wizard de onboarding, lê `/?action=voice`, limpa o parâmetro com `window.history.replaceState` e abre `VoiceInputModal` com `autoStartOnOpen={false}`.
- **Compatibilidade iOS/Safari:** como a abertura veio da navegação e não de um gesto direto no botão, o modal abre em `idle` com `"🎙️ Iniciar gravação"` (ou em `manual_input` caso não haja suporte à Web Speech API), sem tentar auto-start.

---

## 4. Higiene de código e documentação

- **`src/utils/mediaCleanup.ts` removido:** verificado em todo o repositório que o arquivo não possuía nenhum import; o app usa Web Speech API (`recognition.abort()` em `useVoiceRecorder.ts`) em vez de `getUserMedia`/`MediaStream`, e `src/utils/feedback.ts` já fecha o próprio `AudioContext` após tocar os chimes.
- **`README.md` atualizado:** reflete as entregas 08–15 no status, o requisito de Node.js 24 LTS (`.nvmrc`) e os novos próximos passos.

---

## 5. Validação executada

- `npm run lint`: aprovado sem erros nem avisos.
- `npm test`: **167** testes aprovados (incluindo timeout com `fetch` mockado em `tests/parseTransaction.test.ts` e `consumeVoiceShortcutUrl` / `allowAutoStart` em `tests/voiceCapture.test.ts`), **1** integração Supabase pulada (`tests/idempotency.integration.test.ts`), **0** falhas.
- `npm run build`: `tsc -b && vite build` aprovado.
