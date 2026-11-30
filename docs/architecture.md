# Arquitetura existente

## Visão geral

É uma SPA React/Vite. `src/main.tsx` monta `App` dentro de `AuthGuard`. Não há
roteador: `App.tsx` mantém a aba atual e os estados de modais, voz, virada de mês,
notificações e sincronização. Biblioteca de estado global: **não encontrada**.

```text
main.tsx
└─ AuthGuard
   └─ App.tsx
      ├─ hooks
      ├─ components por funcionalidade
      ├─ services (Supabase/localStorage/APIs)
      └─ utils (cálculos puros)
```

## Camada de apresentação

`src/components` é dividido em `auth`, `budget`, `decision`, `future`, `history`,
`impulse`, `navigation`, `onboarding`, `reports`, `rollover`, `settings`,
`subscriptions` e `ui`, além de componentes de Home no nível superior.

O tema usa `src/theme.ts`, atributos no documento e variáveis CSS em
`src/index.css`. Tailwind 4 é carregado pelo plugin do Vite. Ícones vêm de
Lucide; celebrações usam canvas-confetti.

## Estado e composição

- `App.tsx` é o coordenador central e renderiza telas por estado.
- `useHomeData` agrega perfil, despesas, transações, potes e cálculos da Home.
- `useAuth` acompanha sessão e expõe login por OTP/Google e logout.
- `useTheme` e `useOnlineStatus` tratam preferências e conectividade.
- Context API de aplicação, Redux, Zustand ou equivalente: **não encontrado**.

## Domínio e acesso a dados

- `src/types/finance.ts` concentra os tipos financeiros.
- `src/utils/financeEngine.ts` contém os cálculos mensais e de potes.
- `src/services/decisionEngine.ts` simula compras sem persistência.
- `src/services/financeService.ts` concentra leitura/escrita financeira.
- `src/services/userService.ts` contém operações do perfil/usuário.
- `src/lib/supabase.ts` cria o cliente e mantém tipos manuais do banco.

Quando as variáveis Supabase não existem, os serviços usam localStorage e um UUID
fixo de demonstração. Com Supabase configurado, a fila offline em IndexedDB cobre
somente criações `log_transaction` e `impulse_quarantine`. Ela usa comandos
imutáveis, idempotência ponta a ponta, retry limitado e lease entre abas.
Atualizações, exclusões e configurações permanecem fora da fila.

## Inteligência artificial

`aiService` invoca exclusivamente a Edge Function `parse-transaction`. Falhas de
configuração, transporte ou provedor retornam erros controlados, sem fallback de
rede ou parser heurístico no cliente. O relatório mensal invoca
`monthly-reflection`.

As duas Edge Functions são Deno HTTP, chamam a API Groq com
`llama-3.1-8b-instant` e retornam JSON ao cliente.

## PWA

`vite.config.ts` usa `VitePWA` com atualização automática, manifesto e service
worker Workbox. Há cache de fontes e estratégia Network First para Supabase. Não
existe rota do provedor de IA no service worker. As notificações locais são
agendadas pelo cliente enquanto a aplicação está ativa; servidor de push: **não
encontrado**.

## Banco e SQL

O esquema mais abrangente está em `supabase/schema_security.sql`; há também
`supabase-migration.sql`, mais antigo. Migrações versionadas em diretório próprio:
**não encontradas**. Tipos Supabase gerados automaticamente: **não encontrados**.

## Qualidade

TypeScript está em modo estrito e o build combina `tsc -b` com Vite. Configuração
ESLint, testes automatizados e CI: **não encontrados**.
