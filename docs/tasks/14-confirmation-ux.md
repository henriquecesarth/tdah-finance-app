# Tarefa 14 — Confirmação por campo, edição sem regravar e proteção do Undo

Implementa a **Prioridade 4** descrita em [docs/tasks/08-voice-diagnosis.md](08-voice-diagnosis.md), evitando retrabalho ao falar, exibindo mensagens específicas por campo faltante, protegendo os 3 segundos do desfazer e ajustando o padrão de gasolina/combustível.

---

## 1. Resumo das alterações

1. **Mensagens específicas por `confirmationFields` (`src/services/aiEdgeClient.ts` e `src/domain/voiceConfirmation.ts`):**
   - `formatConfirmationMessage(fields)` gera perguntas locais controladas sem nunca repassar texto vindo do servidor:
     - `amount` → `"Não entendi o valor. Quanto foi?"`
     - `intent` → `"Foi um gasto, uma entrada ou você quer saber se pode comprar?"`
     - `context` → `"Em qual pote isso entra?"`
   - Aplicado tanto ao tratar HTTP `422 confirmation_required` da Edge Function quanto na revalidação local da resposta da IA.

2. **Edição inline sem regravar (`src/domain/voiceConfirmation.ts` + `src/components/VoiceInputModal.tsx`):**
   - Criado o módulo puro `src/domain/voiceConfirmation.ts`, isolando classificação de falha (`classifyVoiceFailure`), plano de complementação com pré-preenchimento via `inferTranscriptSignals` (`buildVoiceCompletionPlan`), seleção dos campos faltantes (`resolveVisibleCompletionFields`) e construção/validação em centavos via `toCents`/`fromCents` e `parseModelTransaction` (`buildParsedTransactionFromCompletion`).
   - Em `VoiceInputModal.tsx`, erros de `confirmation_required`, falha de rede ou modo demo entram na fase `completing`, preservando a transcrição em campo editável, exibindo chips com o que já foi inferido e mostrando **apenas os campos faltantes** (Valor, Tipo e/ou Pote).
   - Confirmar nessa tela gera o lançamento pelo mesmo caminho (`idempotencyKey`, `handleConfirm`, janela de 3s do Undo e `onTransactionSaved` → `financeService.addTransaction`).

3. **Proteção da janela do Undo de 3s (`src/components/VoiceInputModal.tsx`):**
   - `canDismissVoiceModalOnBackdrop` e `canDismissVoiceModalOnEscape` bloqueiam o fechamento pelo backdrop, botão de fechar e tecla `Esc` enquanto `phase.tag === 'success'`; apenas clicar em `"Desfazer"` ou aguardar o fim dos 3 segundos encerra a tela.

4. **Textos específicos para receitas/quarentena e aviso de erro ao salvar (`src/components/VoiceInputModal.tsx` e `src/App.tsx`):**
   - `getVoiceConfirmationCopy` exibe títulos, botões e snackbar próprios para **Entrada** (`Confirmar entrada`, `Salvar entrada`, `✅ Entrada registrada!`) e **Quarentena** (`Confirmar quarentena`, `Quarentena 48h`, `🧺 Guardado na quarentena (48h)!`), mantendo os textos de **Gasto** (`✅ Gasto registrado!`).
   - Em `App.tsx`, `handleTransactionSaved` verifica `getTransactionSaveErrorMessage(result)` e mostra um toast de alerta (`role="alert"`) sempre que `addTransaction` retornar `result.success === false`.

5. **Gasolina/combustível padrão `survival` (`src/domain/transactionInterpretation.ts` e `docs/tasks/13-intent-signals.md`):**
   - `gasolina`, `combustível`, `etanol` e `álcool` sem contexto de lazer passam a assumir **`survival`** por padrão (deslocamento do dia a dia), exigindo **`free`** apenas quando acompanhados de `viagem`, `viajar`, `fim de semana`, `passeio`, `passear`, `praia` ou `lazer`.

---

## 2. Checklist manual curto

- [ ] **Sem valor (`"Paguei o mercado"`):** verificar se aparece `"Não entendi o valor. Quanto foi?"`, transcrição editável e **apenas** o campo de valor (com Tipo = Gasto e Pote = Sobrevivência já inferidos).
- [ ] **Sem pote (`"Gastei 45 reais com comida"`):** verificar se aparece `"Em qual pote isso entra?"`, valor `R$ 45` preservado e **apenas** os botões de pote.
- [ ] **Sem intenção (`"50 reais"`):** verificar se pergunta `"Foi um gasto, uma entrada ou você quer saber se pode comprar?"`; ao escolher `Gasto`, aparece a seleção de pote, e ao escolher `Entrada`, não pede pote.
- [ ] **Modo demo / queda de rede:** testar sem `.env` Supabase ou simulando falha na Edge Function após falar `"Gastei 35 reais na padaria"`; confirmar que a frase e os dados inferidos continuam editáveis sem precisar regravar.
- [ ] **Proteção do Undo (3s):** ao confirmar qualquer registro, tentar clicar fora do modal (backdrop) e pressionar `Esc` durante os 3s — o modal só deve fechar ao fim do timer ou ao clicar em `"Desfazer"`.
- [ ] **Receita e Quarentena:** confirmar `"freela 400"` e `"tô querendo um fone de 200"`, validando textos de confirmação e snackbar (`✅ Entrada registrada!` e `🧺 Guardado na quarentena (48h)!`).
- [ ] **Falha ao salvar:** simular `result.success === false` (ex.: sessão expirada / `PLACEHOLDER_USER_ID`) e confirmar o toast de erro vermelho no topo.
- [ ] **Gasolina:** falar `"gasolina 100"` (deve ir para `Sobrevivência`) e `"gasolina pro passeio 80"` (deve ir para `Livre`).

---

## 3. Validação executada

- `npm test`: **165** testes aprovados (`tests/aiService.test.ts`, `tests/voiceConfirmation.test.ts`, `tests/parseTransaction.test.ts` e restante da suíte), **1** teste de integração Supabase pulado (`tests/idempotency.integration.test.ts`), **0** falhas.
- `npm run lint`: aprovado sem erros nem avisos.
- `npm run build`: `tsc -b && vite build` aprovado.
