# Segurança existente

## Autenticação

`useAuth` usa a sessão do Supabase Auth, escuta `onAuthStateChange` e oferece:

- magic link/OTP por e-mail;
- OAuth com Google;
- encerramento de sessão.

`AuthGuard` mostra login sem sessão, mas também oferece modo de demonstração local.
Sem configuração do Supabase, os métodos simulam sucesso e a persistência usa
localStorage. Autorização adicional por papel/perfil: **não encontrada**.

## Configuração do Supabase

O cliente lê `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`. Quando uma
delas não existe, `supabase` é `null`. Os tipos do banco são declarados manualmente
em `src/lib/supabase.ts`.

`.env.example` declara somente a URL e a chave publicável do Supabase. A chave
privada do provedor de IA não faz parte da configuração Vite nem do ambiente do
navegador.

## Tabelas pertencentes ao usuário

Confirmadas no esquema SQL mais completo:

| Tabela | Coluna de posse | Vínculo encontrado |
| --- | --- | --- |
| `profiles` | `id` | FK para `auth.users(id)`, cascade |
| `custom_buckets` | `user_id` | FK para `auth.users(id)`, cascade |
| `future_contributions` | `user_id` | FK para `auth.users(id)`, cascade |
| `fixed_expenses` | `user_id` | UUID; FK para `auth.users`: **não encontrada** |
| `transactions` | `user_id` | UUID; FK para `auth.users`: **não encontrada** |
| `impulse_items` | `user_id` | UUID; FK para `auth.users`: **não encontrada** |

No modo local, um UUID fixo representa o usuário de demonstração.

## RLS e privilégios encontrados

`supabase/schema_security.sql` habilita RLS em todas as seis tabelas.

- `profiles`: política `FOR ALL TO authenticated`, com
  `auth.uid() = id` em `USING` e `WITH CHECK`.
- As outras cinco tabelas: política `FOR ALL TO authenticated`, com
  `auth.uid() = user_id` em `USING` e `WITH CHECK`.

O arquivo concede `ALL` das tabelas a `authenticated` e também a `anon`. As
políticas encontradas só incluem `authenticated`; política permissiva para
`anon`: **não encontrada**. Políticas separadas por operação: **não encontradas**.

Há um trigger `handle_new_user` que cria `profiles` após inclusão em `auth.users`.
Teste automatizado das políticas RLS: **não encontrado**.

## Edge Functions e secrets

Funções encontradas:

- `parse-transaction`: interpreta voz/texto em intenção financeira.
- `monthly-reflection`: gera uma reflexão a partir do resumo mensal.

Ambas leem `GROQ_API_KEY` por `Deno.env.get`, chamam `api.groq.com` e respondem com
CORS `Access-Control-Allow-Origin: *`. Validação explícita do JWT no corpo das
funções: **não encontrada**; a eventual exigência no gateway/configuração remota
não pode ser confirmada pelo repositório.

Rate limiting, auditoria e rotação de secrets: **não encontrados**. O frontend
invoca somente as Edge Functions; `src/services/groq.ts` é uma camada temporária
de compatibilidade que delega ao `aiService` e não contém URL, header ou chave do
provedor.

## Divergências confirmadas

- `supabase-migration.sql` não contém todas as colunas/tabelas usadas atualmente.
- Em `schema_security.sql`, alterações de `fixed_expenses` aparecem antes da
  criação da tabela, o que pode impedir execução limpa do arquivo.
- O trigger de novo perfil usa 160 horas mensais; tipos e motor usam 220 como
  padrão/fallback.
- Tipos do Supabase são mantidos à mão, sem geração/verificação automática
  encontrada.
