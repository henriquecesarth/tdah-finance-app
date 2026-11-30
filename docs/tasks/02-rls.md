# Tarefa 02 — Proteção RLS financeira

## Tabelas auditadas

| Tabela | SQL onde foi encontrada | Identidade de posse |
| --- | --- | --- |
| `profiles` | `supabase-migration.sql`, `supabase/schema_security.sql` | `id = auth.uid()` |
| `transactions` | `supabase-migration.sql`, `supabase/schema_security.sql` | `user_id = auth.uid()` |
| `impulse_items` | `supabase-migration.sql`, `supabase/schema_security.sql` | `user_id = auth.uid()` |
| `fixed_expenses` | `supabase-migration.sql`, `supabase/schema_security.sql` | `user_id = auth.uid()` |
| `custom_buckets` | `supabase/schema_security.sql` | `user_id = auth.uid()` |
| `future_contributions` | `supabase/schema_security.sql` | `user_id = auth.uid()` |

As seis tabelas esperadas pelo domínio existem no esquema mais completo. O arquivo
legado `supabase-migration.sql` contém somente as quatro primeiras.

Em `profiles`, `id` já é usado pelo trigger e pelos serviços como o UUID do usuário
autenticado. Não foi encontrada uma FK de `profiles.id` para `auth.users.id` nos
SQLs do repositório. O modelo foi preservado; adicionar essa FK exige auditoria de
dados órfãos e migration separada.

FKs para `auth.users(id)` foram encontradas em `custom_buckets.user_id` e
`future_contributions.user_id`. Não foram encontradas em `transactions`,
`impulse_items` ou `fixed_expenses`.

## Migration e políticas adicionadas

Migration:
`supabase/migrations/20260729000100_financial_rls.sql`.

Ela:

- falha de forma explícita se alguma das seis tabelas estiver ausente;
- habilita RLS nas seis tabelas;
- remove políticas anteriores dessas tabelas, evitando combinação por `OR` com
  políticas antigas de desenvolvimento ou `FOR ALL`;
- revoga DML de `PUBLIC` e `anon`;
- concede somente `SELECT`, `INSERT`, `UPDATE` e `DELETE` a `authenticated` e
  `service_role`;
- cria 24 políticas, quatro por tabela e uma por operação.

Padrão das políticas:

- `<tabela>_select_own`: `USING (auth.uid() = owner)`;
- `<tabela>_insert_own`: `WITH CHECK (auth.uid() = owner)`;
- `<tabela>_update_own`: `USING` e `WITH CHECK`;
- `<tabela>_delete_own`: `USING (auth.uid() = owner)`.

O `owner` é `profiles.id`; nas demais tabelas é `user_id`. O `WITH CHECK` de
INSERT/UPDATE impede criar ou transferir uma linha para outro usuário.

## Validação automatizada

Teste de contrato executado:

```text
node --test --test-isolation=none tests/rlsMigration.test.ts
```

Resultado: 4 testes aprovados. Eles verificam as 24 políticas explícitas,
expressões com `auth.uid()`, ausência de `FOR ALL`/`USING (true)`, revogação de
`anon` e cobertura dos cenários multiusuário no teste SQL.

Teste PostgreSQL criado:
`supabase/tests/financial_rls.test.sql`.

Ele usa uma transação com rollback e duas identidades JWT estáveis para validar:

1. A lê e atualiza suas linhas nas seis tabelas;
2. A não lê linhas de B;
3. A não atualiza linhas de B;
4. A não insere linhas atribuídas a B nas seis tabelas;
5. B continua lendo suas próprias linhas.

Também confere RLS habilitado, quatro políticas por tabela e ausência de DML para
`anon`. O teste não cria usuários reais em `auth.users`; ele simula os sujeitos JWT
consumidos por `auth.uid()` e desabilita triggers de constraint somente durante a
criação das fixtures, dentro da transação local.

Comando reproduzível em um Supabase/PostgreSQL local e descartável:

```powershell
& psql $env:LOCAL_SUPABASE_DB_URL -v ON_ERROR_STOP=1 `
  -f supabase/migrations/20260729000100_financial_rls.sql `
  -f supabase/tests/financial_rls.test.sql
```

Esse teste de banco não foi executado nesta sessão: `psql`, Docker, Supabase CLI e
`supabase/config.toml` não foram encontrados. Nenhum banco remoto foi acessado.

## Edge Functions e service role

`parse-transaction` e `monthly-reflection` apenas chamam a Groq e não consultam
tabelas financeiras. Nenhuma operação das Edge Functions encontradas depende de
`service_role`.

O trigger `handle_new_user` insere `profiles` como função `SECURITY DEFINER`; ele
não usa uma chave service role. A migration mantém privilégios explícitos para
`service_role` para operações futuras estritamente server-side. Nenhuma chave
service role foi encontrada no frontend; o cliente usa
`VITE_SUPABASE_PUBLISHABLE_KEY`.

## Lacunas restantes

- Não há infraestrutura local Supabase/PostgreSQL no repositório para executar o
  teste de isolamento real em CI.
- Os SQLs monolíticos antigos ainda contêm grants para `anon` e políticas
  genéricas; a nova migration deve ser aplicada depois deles.
- `profiles.id`, `transactions.user_id`, `impulse_items.user_id` e
  `fixed_expenses.user_id` não possuem FK para `auth.users` nos SQLs encontrados.
- `custom_buckets.user_id` e `future_contributions.user_id` não são `NOT NULL` no
  esquema encontrado, embora as políticas impeçam inserts autenticados com NULL.
- A exigência de JWT nas Edge Functions não é confirmável sem a configuração
  remota ou `supabase/config.toml`.
