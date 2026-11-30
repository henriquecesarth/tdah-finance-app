# TDAH Finance

PWA de finanças pessoais pensado para pessoas com TDAH. Em vez de planilhas e categorias demais, o app mostra quanto dá para gastar hoje, separa o dinheiro em três potes e deixa registrar gastos falando, em linguagem natural.

> **Status:** em desenvolvimento. O núcleo financeiro, a fila offline e a sincronização funcionam. O registro por voz ainda está sendo ajustado.

## Por que existe

Criei o app para uma pessoa próxima que tem TDAH e não conseguia manter controle financeiro com apps tradicionais. As decisões de produto partem disso: poucas telas, feedback visual imediato e nenhuma etapa que dependa de disciplina para funcionar.

## Funcionalidades

- **Termômetro do dia:** valor disponível para gastar hoje, com uma barra estilo "bateria" mostrando quanto da cota diária já foi usada.
- **Três potes:** Sobrevivência (contas fixas), Futuro (reserva) e Livre (lazer).
- **Registro por voz e texto:** frases como "gastei 30 no mercado" viram uma transação estruturada por IA (Groq, via Supabase Edge Function).
- **Quarentena de impulso:** compras por impulso ficam em espera antes de serem liberadas.
- **Simulador de compra:** mostra o impacto de uma compra antes de ela acontecer, sem gravar nada.
- **Virada de mês e reflexão mensal:** fechamento do mês com um resumo gerado por IA.
- **Funciona offline:** instalável como PWA. Lançamentos feitos sem internet entram numa fila e são sincronizados depois.

## Destaques técnicos

- **Fila offline com idempotência ponta a ponta:** comandos financeiros imutáveis em IndexedDB, retry limitado e lease entre abas. Um mesmo lançamento nunca é gravado duas vezes, mesmo com novas tentativas ou requisições concorrentes.
- **Segurança no banco:** autenticação do Supabase (OTP e Google) e Row Level Security em PostgreSQL. Cada usuário só acessa os próprios dados.
- **IA com fronteira clara:** o cliente só chama Edge Functions. Falhas do provedor retornam erros controlados, sem parser improvisado no navegador.
- **Modo demonstração:** sem variáveis do Supabase, o app roda com localStorage.
- **Testes:** núcleo financeiro, fila offline, idempotência, RLS, simulador e interpretação de transações (`node:test`).

## Tecnologias

React 19, TypeScript, Vite, Tailwind CSS 4, vite-plugin-pwa (Workbox), Supabase (Auth, PostgreSQL, RLS, Edge Functions em Deno), Groq API e Lucide.

## Como executar

Pré-requisito: Node.js com npm.

```bash
npm ci
cp .env.example .env   # opcional: sem Supabase, o app usa localStorage
npm run dev
```

Variáveis (veja `.env.example`):

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

As migrations e as Edge Functions ficam em `supabase/`.

## Documentação

- [Arquitetura](docs/architecture.md)
- [Regras de domínio](docs/domain-rules.md)
- [Segurança](docs/security.md)

## Próximos passos

- Melhorar a precisão do registro por voz.
- Levar atualizações e exclusões para a fila offline.
- Publicar uma versão de demonstração.
