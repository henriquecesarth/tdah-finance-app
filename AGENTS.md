# AGENTS.md — Guia de Engenharia do TDAH Finance

Este documento define a stack, os comandos oficiais, a estrutura de pastas e as regras invioláveis para qualquer agente ou pessoa contribuindo neste repositório.

## Stack

- **Frontend:** React 19, TypeScript 5.7 (`strict: true`), Vite 6, Tailwind CSS 4 (`@tailwindcss/vite`), Lucide React, `canvas-confetti`.
- **PWA / Offline:** `vite-plugin-pwa` (Workbox) + fila offline durável em IndexedDB (`tdah-finance-offline`) com lease entre abas via `BroadcastChannel`.
- **Backend / Banco:** Supabase (Auth OTP/Google, PostgreSQL com RLS explícita por operação, RPC transacional `PL/pgSQL` e Edge Functions em Deno).
- **IA:** API Groq (`openai/gpt-oss-20b` em `parse-transaction` e `monthly-reflection`, configurável via secret `GROQ_MODEL`) acessada exclusivamente pelas Edge Functions `parse-transaction` e `monthly-reflection`.
- **Testes:** `node:test` e `node:assert/strict` rodando diretamente arquivos `.ts` no Node.js (testado em Node v24.18.0; requer suporte nativo a TypeScript).

## Comandos

```bash
npm ci           # Instala dependências exatamente conforme package-lock.json
npm run dev      # Servidor Vite local (sem .env do Supabase, roda em modo demo com localStorage)
npm run lint     # Executa ESLint 9 (eslint.config.js) em todo o repositório
npm test         # Executa a suíte node:test em tests/**/*.test.ts (sem chamadas reais à Groq)
npm run build    # Executa tsc -b && vite build
npm run preview  # Pré-visualiza o build gerado em dist/
```

### Validações opcionais com banco local

- **Testes de integração de idempotência (`tests/idempotency.integration.test.ts`):** pulados automaticamente no `npm test` quando as variáveis abaixo não estão definidas. Para rodar contra um Supabase local:
  ```powershell
  $env:TEST_SUPABASE_URL = 'http://127.0.0.1:54321'
  $env:TEST_SUPABASE_PUBLISHABLE_KEY = '<local-publishable-key>'
  $env:TEST_USER_A_JWT = '<jwt-user-a>'
  $env:TEST_USER_B_JWT = '<jwt-user-b>'
  npm test
  ```
- **Testes PostgreSQL (`supabase/tests/financial_rls.test.sql` e `supabase/tests/financial_traceability.test.sql`):** exigem `psql` e instância descartável com as migrations aplicadas em ordem.

## Deploy

- **Frontend (Vercel):** publica apenas a aplicação Vite (`dist/`). A Vercel **não** publica Supabase Edge Functions.
- **Edge Functions (Supabase):** após qualquer alteração em `supabase/functions/` (ou em módulos de domínio importados por elas), publique explicitamente a função via CLI:
  ```bash
  npx supabase functions deploy parse-transaction
  npx supabase functions deploy monthly-reflection
  ```
- **Secrets no Supabase:** `GROQ_API_KEY` (obrigatório) e `GROQ_MODEL` (opcional; padrão `openai/gpt-oss-20b`).

## Estrutura de pastas

```text
src/
├─ domain/          # Núcleo puro e determinístico (sem React, Supabase, fetch ou APIs de navegador)
│  ├─ financialCore.ts             # Cálculos monetários em bigint (centavos) e pontos-base
│  └─ transactionInterpretation.ts # Contrato estrito, regras de domínio e validação da saída da IA
├─ services/        # Acesso a dados, fachadas de cálculo, IA, fila offline e observabilidade
│  ├─ aiEdgeClient.ts / aiService.ts / groq.ts  # Invocação exclusiva de Edge Functions
│  ├─ financeEngine.ts / decisionEngine.ts      # Fachadas em reais delegando ao financialCore.ts
│  ├─ financeService.ts / userService.ts        # CRUD, RPC idempotente e fallback localStorage
│  ├─ offlineQueue.ts / offlineSync.ts          # Fila IndexedDB imutável, retry e lease
│  ├─ idempotency.ts / structuredLogger.ts      # Chaves por intenção e logs com allow-list
│  └─ monthRollover.ts / monthlyReport.ts / notificationService.ts
├─ hooks/           # Hooks de estado (useAuth, useHomeData, useVoiceRecorder, useOnlineStatus, etc.)
├─ components/      # UI dividida por funcionalidade + modais e cards da Home
│  ├─ auth/ budget/ decision/ future/ history/ impulse/ navigation/
│  └─ onboarding/ reports/ rollover/ settings/ subscriptions/ ui/
├─ lib/supabase.ts  # Cliente Supabase e tipos manuais do banco
├─ types/finance.ts # Contratos TypeScript de entidades financeiras e ViewModels
├─ utils/           # Feedback sonoro/háptico, exportação JSON e limpeza de mídia
├─ App.tsx          # Coordenador central de abas, modais, sincronização e toasts (sem roteador)
└─ main.tsx         # Ponto de entrada com AuthGuard

supabase/
├─ migrations/      # Migrations SQL versionadas (RLS, RPC idempotente, trilha financial_events)
├─ functions/       # Edge Functions Deno (parse-transaction, monthly-reflection)
└─ tests/           # Testes SQL de isolamento RLS e imutabilidade append-only

tests/              # Testes unitários e de contrato executados com node:test
docs/               # Arquitetura, regras de domínio, segurança e histórico em docs/tasks/
```

## Regras invioláveis

1. **Valores monetários somente em centavos via `src/domain/financialCore.ts`:**
   - Toda aritmética monetária de domínio deve usar `bigint` em centavos inteiros no `financialCore.ts`.
   - É proibido fazer contas financeiras com ponto flutuante (`number`) ou `valor * 100`. Use `toCents` na entrada e `fromCents` apenas na fronteira de saída para a UI/serviço legado; percentuais usam pontos-base (`0,01%`).

2. **Escritas financeiras somente pela RPC idempotente:**
   - Toda operação persistente que cria ou altera movimentações financeiras (`log_transaction`, `impulse_quarantine`, `future_contribution`, `future_withdrawal`, `buy_impulse`, `update_impulse_status`, `cancel_subscription`, `bucket_transfer`, `correct_transaction`, `reverse_transaction`) deve passar por `public.execute_financial_command` (e pela fila IndexedDB no caso de `log_transaction` e `impulse_quarantine` com Supabase).
   - Nunca faça `INSERT`, `UPDATE` ou `DELETE` direto nas tabelas movimentadas para alterar saldo ou histórico. Cada intenção gera uma `idempotencyKey` única reutilizada em retries, grava recibo em `financial_command_receipts` e registra trilha append-only em `financial_events` (edições e exclusões são sempre correções/estornos lógicos).

3. **IA nunca grava dados nem calcula; toda saída passa por `src/domain/transactionInterpretation.ts`:**
   - A IA apenas interpreta linguagem natural via Edge Function (`parse-transaction`). O frontend não pode ter chave privada, URL direta da Groq, header de autorização nem fallback heurístico local.
   - A Edge Function e o cliente nunca calculam saldos, potes ou Cota Diária e nunca gravam em tabelas financeiras.
   - Toda saída do modelo é tratada como não confiável e deve passar obrigatoriamente por `src/domain/transactionInterpretation.ts` (JSON estrito de 6 chaves, invariantes de domínio, normalização em centavos e comparação determinística com a frase original).
   - Toda ação persistente exige confirmação explícita do usuário na interface; `ask_purchase_decision` é apenas simulação pura sem persistência.

4. **Nunca alterar migrations já existentes:**
   - Arquivos já existentes em `supabase/migrations/` são imutáveis. Qualquer alteração de esquema, RLS, índice ou RPC deve ser adicionada em uma nova migration com timestamp posterior.

5. **Nunca commitar `.env` nem vazar segredos/dados sensíveis:**
   - `.env` e `.env.*` (exceto `.env.example`) não podem ser versionados. `GROQ_API_KEY` e chaves `service_role` pertencem exclusivamente ao ambiente seguro do servidor/Supabase.
   - Logs operacionais devem usar `src/services/structuredLogger.ts` com a allow-list estrita (`requestId`, `operation`, `result`, `durationMs`, `errorCode`), sem registrar tokens, headers, prompts, transcrições de áudio ou corpos de erro do provedor.
