# Tarefa 03 — Idempotência de comandos financeiros

## Decisão

Foi escolhida uma tabela central de recibos combinada com uma RPC transacional:

- `public.financial_command_receipts`;
- `public.execute_financial_command(...)`.

Uma coluna somente nas tabelas de destino não protegeria os efeitos compostos já
existentes. Registrar uma entrada pode também incrementar a renda do perfil ou
criar um aporte; comprar um impulso altera o item e cria uma transação; cancelar
uma assinatura arquiva a despesa, cria transação e cria aporte.

A RPC mantém recibo e efeitos na mesma transação PostgreSQL. Uma exceção desfaz
tudo, inclusive o recibo. O ADR curto também está no início da migration
`20260729000200_financial_command_idempotency.sql`.

## Garantia no PostgreSQL

O recibo possui `UNIQUE (user_id, idempotency_key)`. A RPC:

1. obtém o usuário exclusivamente por `auth.uid()`;
2. valida chave, tipo e payload antes de tentar criar o recibo;
3. reivindica a chave com `INSERT ... ON CONFLICT DO NOTHING`;
4. executa todos os efeitos financeiros;
5. grava o JSON de resultado e confirma tudo na mesma transação.

Em concorrência, o índice único serializa as reivindicações. A segunda chamada
aguarda a primeira: se ela confirmar, recebe o resultado armazenado; se ela
reverter, a segunda pode reivindicar a chave e executar com segurança.

Reusar a chave com outro tipo ou payload retorna erro. O recibo não é acessível a
`anon` ou `authenticated`; somente a função `SECURITY DEFINER`, com
`search_path = ''`, é executável por `authenticated`.

## Comandos protegidos

- `log_transaction`: transação e, quando aplicável, incremento de renda ou aporte
  do Pote Futuro.
- `impulse_quarantine`: criação de `impulse_items`.
- `future_contribution`: aporte avulso direto.
- `buy_impulse`: atualização do item e criação da compra.
- `cancel_subscription`: arquivamento, transação Futuro e aporte.

`ask_purchase_decision` continua puramente simulatório e não cria recibo.
Atualizações/deleções por ID e configurações de perfil/potes não criam nova
movimentação e ficaram fora desta RPC.

## Integração do cliente

`createIdempotencyKey()` gera UUID no cliente, com fallback local. A chave é criada
uma vez por intenção e mantida em `useRef` ou no próprio `ParsedTransaction`
durante retries e duplos cliques.

Foram cobertos os fluxos:

- voz, texto manual e decisão de compra;
- renda extra;
- aporte avulso;
- sobra da virada do mês;
- reajuste do Pote Futuro;
- compra de item em quarentena;
- cancelamento de assinatura.

As assinaturas públicas dos serviços foram preservadas. A chave é opcional para
clientes antigos; quando ausente, o serviço gera uma. Para deduplicar um retry, o
cliente antigo precisa preservar a chave gerada. Na fase 03, a fila offline ainda
não havia sido alterada. A fila IndexedDB implementada posteriormente para
`log_transaction` e `impulse_quarantine` está documentada na tarefa 06.

O fallback localStorage mantém recibos locais por usuário e chave, mas a garantia
definitiva está no índice e na transação PostgreSQL.

## Testes

Executado:

```text
node --test --test-isolation=none \
  tests/idempotencyMigration.test.ts \
  tests/idempotency.integration.test.ts
```

Resultado local: 5 testes de contrato aprovados e 1 suíte de integração ignorada
explicitamente por falta das variáveis de ambiente.

A regressão focada completa (`financialCore`, RLS e idempotência) terminou com
20 testes: 19 aprovados, 1 ignorado e nenhuma falha.

Os testes de contrato verificam:

- unicidade por usuário e chave;
- `ON CONFLICT` e retorno do resultado anterior;
- vínculo obrigatório com `auth.uid()`;
- ordem validação → recibo → conclusão;
- roteamento dos cinco comandos pela RPC.

`tests/idempotency.integration.test.ts` cobre em Supabase real:

1. primeira requisição cria um registro;
2. retry retorna o mesmo resultado sem duplicar;
3. oito requisições concorrentes criam um efeito;
4. chaves diferentes criam registros diferentes;
5. usuários diferentes reutilizam a mesma chave;
6. falha de validação permite retry válido com a mesma chave.

Comando reproduzível após aplicar as migrations em ambiente local descartável:

```powershell
$env:TEST_SUPABASE_URL = 'http://127.0.0.1:54321'
$env:TEST_SUPABASE_PUBLISHABLE_KEY = '<local-publishable-key>'
$env:TEST_USER_A_JWT = '<jwt-user-a>'
$env:TEST_USER_B_JWT = '<jwt-user-b>'
node --test --test-isolation=none tests/idempotency.integration.test.ts
```

O teste concorrente não foi executado nesta sessão: Supabase CLI, Docker,
`supabase/config.toml` e credenciais locais de dois usuários não foram encontrados.
Nenhum banco remoto foi acessado e nenhuma migration foi aplicada.

Uma verificação final também confirmou que `supabase`, `docker` e `psql` não estão
instalados ou disponíveis no `PATH`; portanto, não há execução PostgreSQL local
possível sem preparar infraestrutura externa ao repositório.

Validações adicionais:

- `tsc -b --pretty false --force`: aprovado;
- ESLint focado com configuração temporária baseada nos plugins instalados:
  aprovado; a configuração temporária foi removida.

## Compatibilidade e lacunas

- Chamadas novas retornam o mesmo JSON produzido pela primeira execução.
- A rota de renda extra agora usa `log_transaction`; além de incrementar o perfil,
  registra a entrada no histórico de forma atômica.
- Clientes antigos continuam funcionando, mas só recebem deduplicação entre
  retries se reutilizarem a mesma chave.
- Inserts diretos fora da RPC não recebem garantia idempotente; os fluxos
  monetários atuais do serviço foram migrados para a RPC.
- Não há política de expiração/limpeza de recibos. A retenção deve ser definida
  antes de alto volume.
- O comportamento concorrente foi especificado em teste de integração, mas ainda
  precisa ser executado em PostgreSQL/Supabase local.
