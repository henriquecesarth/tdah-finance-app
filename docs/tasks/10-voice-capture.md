# Tarefa 10 — Estabilização da captura de voz

Implementa a **Prioridade 1** descrita em [docs/tasks/08-voice-diagnosis.md](08-voice-diagnosis.md), estabilizando a sessão da Web Speech API sem fragmentar `VoiceInputModal.tsx` em novos subcomponentes (etapa reservada para a Prioridade 5).

---

## O que mudou

1. **Decisão pura de fim de captura (`src/domain/voiceCapture.ts` + `tests/voiceCapture.test.ts`):**
   - `INITIAL_SILENCE_TIMEOUT_MS = 5_000` e `POST_SPEECH_SILENCE_DEBOUNCE_MS = 2_000`.
   - `mergeVoiceTranscripts(finalTranscript, interimTranscript)` usa o texto parcial como fallback quando o final está vazio, preserva a cauda ainda não consolidada e evita duplicação de prefixos em WebKit/Safari.
   - `resolveVoiceCaptureEnd(...)` decide deterministicamente entre `process_transcript`, `show_error` e `offer_manual_input` para qualquer motivo de encerramento (`initial_silence`, `silence_after_speech`, `manual_stop`, `engine_end` e `error`), impedindo que o modal fique preso em `"Ouvindo..."`.
   - `shouldAutoStartVoice({ isOnline, isSupported })` só autoriza início automático da escuta quando há conexão e suporte à Web Speech API.

2. **Gravador Web Speech (`src/hooks/useVoiceRecorder.ts`):**
   - Configurado com `recognition.continuous = true`, `recognition.lang = 'pt-BR'` e `recognition.interimResults = true`.
   - Guarda `finalTranscriptRef` e `interimTranscriptRef` sincronizados para leitura no `onend` antes de limpar `interimTranscript`.
   - Mantém timeout de **5s** para `"Nenhum som detectado"` antes da primeira fala e aplica **debounce de 2s** após o último `onresult` com texto, evitando cortes em pausas naturais no meio da frase.
   - Reconstrói resultados contínuos de `0..results.length - 1`, isola sessões por referência ativa (ignorando `onend` atrasado de sessão abortada), inclui watchdog de 800ms após `stop()` e chama `onCaptureEnd` exatamente uma vez por sessão.
   - Reseta `isPermissionDenied` para `false` no início de `startListening()`, permitindo tentar o microfone novamente após liberar permissão.

3. **Início no gesto do usuário e fallback sem travamento (`VoiceFAB.tsx`, `App.tsx`, `VoiceInputModal.tsx`):**
   - `VoiceFAB.tsx`: adicionado `type="button"` e trocado `onPointerDown` por `onClick`.
   - `App.tsx` + `VoiceInputModal.tsx`: removido o `setTimeout(350)` de auto-start; `VoiceInputModal` expõe `startFromUserGesture()` via `ref`, acionado sincronicamente dentro do `onClick` do FAB.
   - Quando offline (`!isOnline`) ou sem suporte (`!isSupported`), o modal **não** tenta iniciar o microfone e exibe diretamente o formulário offline ou a entrada de texto manual (`phase.tag === 'manual_input'`).
   - Removidos os `useEffect` legados com `eslint-disable-next-line react-hooks/exhaustive-deps`; adicionados botão `"Tentar usar o microfone"` na tela manual (quando suportado) e `"Digitar em vez de falar"` na tela de erro.

---

## Validação automatizada executada

- `npm test`: **82** testes aprovados (incluindo os 10 novos testes unitários de `tests/voiceCapture.test.ts`), **1** teste de integração Supabase (`tests/idempotency.integration.test.ts`) pulado por falta de variáveis `TEST_SUPABASE_*`, **0** falhas.
- `npm run lint`: aprovado sem erros nem avisos.
- `npm run build`: `tsc -b && vite build` aprovado com geração de service worker PWA.

---

## Checklist de teste manual em dispositivos físicos

> **Nota:** o comportamento real de microfone, áudio e Web Speech API depende de hardware, sistema operacional e navegador, e precisa ser validado manualmente nos aparelhos abaixo.

### 1. Android Chrome (aba do navegador)
- [ ok ] **Início imediato:** tocar no botão flutuante de microfone (`VoiceFAB`) abre o modal já em `"Ouvindo..."` e solicita permissão na primeira vez sem erro.
- [ ok ] **Pausa no meio da frase (`continuous = true` + debounce 2s):** falar `"Gastei..."`, fazer uma pausa de ~1,5 segundo e completar `"...50 reais no mercado"`. Verificar que o gravador **não** corta na pausa e só envia à IA cerca de 2 segundos após terminar de falar.
- [ ok ] **Parada manual com texto parcial:** falar `"Café 12 reais"` e tocar imediatamente em `"Parar e processar"` antes de o texto ficar em negrito (`isFinal`). Confirmar que o texto parcial é aproveitado e processado pela IA.
- [ ] *(corrigido na Tarefa 16 — pendente de reteste; ver [16-manual-stop.md](16-manual-stop.md))* **Parada manual em silêncio:** tocar no botão, não dizer nada e clicar em `"Parar e processar"` antes de 5s. Confirmar que o modal **não fica preso** em `"Ouvindo..."` e mostra erro com opções `"Tentar novamente"` e `"Digitar em vez de falar"`.
- [ ok ] **Silêncio inicial de 5s:** abrir o microfone, ficar em silêncio por 5 segundos e confirmar encerramento automático com `"Nenhum som detectado. Que tal tentar de novo?"`.
- [ ok ] **Permissão negada e retomada:** negar o microfone no prompt do Android -> confirmar queda para tela de digitação manual -> liberar a permissão no cadeado da URL -> tocar em `"Tentar usar o microfone"` -> confirmar que volta a gravar sem precisar recarregar a página.
- [ ok ] **Modo avião / offline:** ativar modo avião, tocar no `VoiceFAB` e confirmar que abre o formulário offline **sem** ativar o ícone de microfone do Android.

### 2. iOS Safari (aba do navegador)
- [ ] **Ativação por gesto direto:** tocar no `VoiceFAB` no iPhone/iPad (com Ditado ativado em Ajustes -> Geral -> Teclado) e verificar que `webkitSpeechRecognition.start()` abre sem erro silencioso nem necessidade de segundo toque.
- [ ] **Sem duplicação no texto contínuo:** falar `"Gastei 35 reais no restaurante"` pausando 1 segundo no meio; verificar na caixa de transcrição ao vivo e na tela `"Entendendo..."` se palavras não aparecem duplicadas.
- [ ] **Parada rápida:** falar uma frase curta e clicar logo em `"Parar e processar"` para confirmar que o fallback de `interimTranscript` e o watchdog de 800ms evitam travamento caso o Safari atrase/omita `onend`.
- [ ] **Permissão bloqueada -> fallback manual:** negar acesso ao microfone no Safari e confirmar transição imediata para digitação manual com envio funcionando normalmente.

### 3. PWA instalado (`standalone` — Tela Inicial)
- [ ok ] **Android PWA instalado:** abrir pela tela inicial, testar fluxo completo de voz (início no toque, pausa de 1,5s, parada manual, silêncio 5s) e testar com modo avião ligado (formulário offline sem microfone em segundo plano).
- [ ] **iOS PWA instalado (`apple-mobile-web-app-capable`):** abrir o app salvo na Tela de Início e tocar no `VoiceFAB`:
  - Se o iOS permitir Web Speech no modo `standalone`, validar o ciclo completo até a confirmação;
  - Se o WebKit bloquear com `service-not-allowed` / `not-allowed`, confirmar que o modal **não trava** e cai imediatamente para `"Vamos registrar digitando!"` permitindo concluir o lançamento por texto.
