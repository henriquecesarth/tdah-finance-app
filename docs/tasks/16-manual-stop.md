# Tarefa 16 — Parada manual incondicional em `"Parar e processar"`

Corrige o bug reportado no checklist da Tarefa 10 ([10-voice-capture.md](10-voice-capture.md)), em que tocar em `"Parar e processar"` em silêncio (antes de 5s) no Android Chrome deixava o modal preso em `"Ouvindo..."`.

---

## 1. Causa raiz diagnosticada

Na versão anterior de `src/hooks/useVoiceRecorder.ts` (`requestGracefulStop`), o botão `"Parar e processar"` dependia de retorno assíncrono do motor Web Speech para sair do estado `listening`:

1. **Cancelamento do timeout de 5s + espera passiva por `onend`:** o clique executava `clearAllTimers()` (desarmando o timeout inicial de 5s) e chamava `recognition.stop()`, aguardando `onend` ou um watchdog de 800ms. No Android Chrome com `continuous = true`, quando nenhum áudio foi reconhecido ainda, o serviço nativo pode atrasar ou omitir `onend`.
2. **Toques repetidos limpando o watchdog:** como a UI continuava em `"Ouvindo..."`, o usuário tocava novamente no botão, e cada novo clique chamava `clearAllTimers()`, zerando o watchdog de 800ms indefinidamente.
3. **`stop()` antes de `onstart`:** enquanto o bind IPC nativo ainda estava iniciando, o navegador podia ignorar `stop()` sem emitir `onend`, e o timer de 5s só era armado em `onstart`.
4. **Ref nula / sessão dessincronizada / `aborted`:** se `stopCurrentSessionRef.current` fosse `null` (ex.: cleanup em remontagem) ou `hasFinalizedRef` estivesse marcado sem ter fechado o modal, o clique virava *no-op*. Além disso, `onerror('aborted')` após `stop()` em silêncio podia ser ignorado quando marcado como abort intencional.

Nos outros testes do checklist havia fala prévia (`onresult`), então o próprio debounce de 2s ou o flush final do motor já encerravam a sessão e mascaravam o problema.

---

## 2. Correção aplicada

1. **Controlador imperativo testável (`src/services/voiceSessionController.ts`):**
   - Isola cada gravação com um `sessionId` próprio (`voice-session-N`), ignorando qualquer evento atrasado (`onstart`, `onresult`, `onerror`, `onend`) de sessões encerradas.
   - Arma o timer inicial de 5s já na chamada a `start()` (renovando em `onstart`).
   - **`stop()` manual síncrono e incondicional:** ao tocar em `"Parar e processar"`, finaliza a sessão no **mesmo tick** com `resolveVoiceCaptureEnd({ finalTranscript, interimTranscript, reason: 'manual_stop' })`, limpa timers, desacopla handlers, chama `stop()` + `abort()` de segurança no motor e marca a sessão como `stopped`.
   - **Sem sessão ativa (`idle`):** `stop()` ainda resolve `resolveVoiceCaptureEnd` para o erro amigável (mostrando `"Tentar novamente"` e `"Digitar em vez de falar"`).
   - **Idempotência:** toques repetidos em `stop()` retornam `null`, sem reiniciar timers, sem reiniciar microfone e sem sobrescrever o estado seguinte.
2. **Garantia dupla na UI (`src/hooks/useVoiceRecorder.ts` + `src/hooks/useVoiceModalState.ts` + `type="button"`):**
   - `useVoiceRecorder` delega ao `createVoiceSessionController`.
   - `useVoiceModalState` acompanha `phaseRef` sincronizado; `handleStopListening` ignora toques repetidos quando `phaseRef.current.tag !== 'listening'` e garante saída imediata da fase `listening` em qualquer cenário.

---

## 3. Logs de depuração em aparelho (`?debugVoice=1`)

- Adicionados `emitStructuredOperationLog` e `isVoiceDebugEnabled` em `src/services/structuredLogger.ts`.
- Ativos **somente** em desenvolvimento (`import.meta.env.DEV`) **ou** quando a URL contém `?debugVoice=1` (ex.: `https://<seu-dominio>/?debugVoice=1`).
- Emitem JSON estritamente na allow-list (`requestId`, `operation`, `result`, `durationMs`, `errorCode`) para `voice.start`, `voice.onstart`, `voice.onresult`, `voice.onerror`, `voice.onend`, `voice.finalize` e `voice.stop` — **nunca** registram transcrições nem dados financeiros.

---

## 4. Roteiro curto de reteste no Android Chrome

1. Abrir o app (normal ou com `/?debugVoice=1` ligado no `chrome://inspect`).
2. Tocar no `VoiceFAB` → confirmar tela `"Ouvindo..."`.
3. Ficar em silêncio e tocar em `"Parar e processar"` antes de 5s (e testar também toque duplo rápido).
4. Confirmar que o modal sai imediatamente de `"Ouvindo..."` e exibe a tela com `"Tentar novamente"` e `"Digitar em vez de falar"`.

---

## 5. Validação automatizada

- `tests/voiceManualStop.test.ts` (sem `jsdom`, usando `FakeSpeechRecognition` e `FakeTimerScheduler` controláveis):
  - `stop()` antes de `onstart`, `stop()` em silêncio após `onstart`, motor que nunca dispara `onend`, toque duplo/triplo, `stop()` com texto parcial, `stop()` em `idle` + ciclo `dispose()` do `StrictMode`, e allow-list/`?debugVoice=1` sem vazamento de transcrição.
- `npm run lint`: aprovado sem erros nem avisos.
- `npm test`: **174** testes aprovados, **1** integração Supabase pulado (`tests/idempotency.integration.test.ts`), **0** falhas.
- `npm run build`: `tsc -b && vite build` aprovado.
