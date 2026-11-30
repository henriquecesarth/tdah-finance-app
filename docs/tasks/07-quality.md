# Tarefa 07 — rastreabilidade e qualidade

## Resultado da auditoria

As tabelas existentes não preservavam todo o histórico necessário.

| Operação | Evidência anterior | Lacuna encontrada |
| --- | --- | --- |
| Criação de receita | `transactions` com `type = income` | A alteração acumulada em `profiles.monthly_income` não tinha vínculo imutável com o comando. |
| Criação de despesa | `transactions` com `type = expense` | A linha podia ser atualizada ou excluída e não guardava `requestId`. |
| Aporte ao Futuro | `future_contributions` | Não havia moeda, origem, destino nem chave de requisição; a linha podia ser alterada ou excluída. |
| Retirada do Futuro | Não encontrada | O tipo e o fluxo não existiam. |
| Status da Quarentena | Estado atual em `impulse_items.status` | O `UPDATE` apagava o status anterior e o instante da transição. |
| Economia de assinatura | Arquivamento + transação + aporte | A relação causal entre assinatura, economia e aporte dependia apenas da descrição. |
| Movimentação entre potes | Transação `future` no reajuste sem culpa | A origem e o destino não eram representados; o fluxo era contabilizado como despesa/aporte. |
| Correção ou estorno | `UPDATE` e `DELETE` em `transactions` | O lançamento anterior era sobrescrito ou removido. |

`financial_command_receipts` já protegia cinco comandos contra repetição, mas não
era uma trilha financeira suficiente: não modelava origem/destino, moeda,
correção, estorno ou transições de status. Seu `request_payload` também é dado
operacional de idempotência, não log de observabilidade.

## Estrutura escolhida

Foi adicionada somente `public.financial_events`, na migration
`20260729000300_financial_traceability.sql`.

Cada evento possui:

- `user_id`;
- `event_type`;
- `amount`;
- `currency`, atualmente `BRL`;
- tipo e identificador opcionais das entidades de origem e destino;
- `request_id`, preenchido com a mesma chave de idempotência do comando;
- `occurred_at`;
- `metadata` JSON somente com campos categóricos mínimos;
- `corrects_event_id` para correções e estornos.

A unicidade `(user_id, request_id, event_type)` impede que um retry repita o mesmo
tipo de efeito. Um comando composto pode criar tipos distintos com o mesmo
`request_id`, por exemplo `subscription_savings` e `future_contribution`.

Não foram criadas tabelas separadas por operação. A tabela única é suficiente
para explicar os fluxos atuais sem transformar a aplicação em event sourcing.
As tabelas existentes continuam sendo a projeção operacional usada pela interface
e pelos cálculos.

## Imutabilidade e autorização

`financial_events` é append-only:

- `authenticated` recebe apenas `SELECT`;
- a política RLS permite ler somente eventos cujo `user_id = auth.uid()`;
- inserts acontecem dentro de `execute_financial_command`;
- um trigger rejeita todo `UPDATE` e `DELETE`, inclusive por papéis privilegiados
  que não desativem explicitamente o trigger;
- correção e estorno exigem `corrects_event_id`.

Novos inserts e updates diretos em `transactions`, `future_contributions` e
`impulse_items` foram retirados de `authenticated`; os fluxos financeiros passam
pela RPC. O privilégio de `DELETE` nessas tabelas foi mantido exclusivamente para
não quebrar o fluxo explícito de exclusão de dados da conta. Esse `DELETE` não
remove `financial_events`.

Transações anteriores à migration recebem um evento determinístico de backfill,
com o `created_at` original e `metadata.backfilled = true`. O backfill não tenta
inventar o instante histórico de mudanças de status.

## Correção e estorno

Editar uma transação não altera valor, descrição, categoria ou tipo da linha
original. A RPC:

1. cria uma transação substituta;
2. marca a original com `voided_at`, motivo `corrected` e o ID da substituta;
3. cria o evento de origem da substituta;
4. cria `operation_correction` apontando para o evento corrigido;
5. adiciona compensações no saldo do Futuro ou na renda acumulada, quando
   necessário.

“Excluir” na interface agora é estorno lógico: a linha recebe `voided_at` e
`void_reason = reversed`, deixa de participar das consultas e gera
`operation_reversal`. Nenhuma informação financeira original é removida.

As consultas de gastos, cota diária, histórico e relatório mensal ignoram
transações anuladas. Compensações do Futuro são novos itens negativos de
`future_contributions` com tipo `withdrawal`; contribuições anteriores permanecem
intactas.

## Operações novas ou ajustadas

- `future_withdrawal` registra retirada e uma contribuição negativa.
- `bucket_transfer` registra origem e destino; quando o Futuro participa, cria o
  efeito correspondente em `future_contributions`.
- O reajuste sem culpa usa `bucket_transfer` de `future` para `free`, em vez de
  criar uma despesa `future`.
- `update_impulse_status` substitui o update direto da Quarentena.
- `correct_transaction` e `reverse_transaction` substituem update/delete direto.

O modo local mantém a mesma semântica em `localStorage`, inclusive eventos,
referência de correção e compensações. A garantia concorrente definitiva continua
no PostgreSQL.

## Logs estruturados

`structuredLogger.ts` emite JSON com exatamente:

- `requestId`;
- `operation`;
- `result`;
- `durationMs`;
- `errorCode`.

O logger envolve chamadas financeiras diretas e o envio da fila offline. Ele não
recebe nem serializa payloads, respostas ou mensagens de erro. Portanto não
registra token, secret, áudio, prompt, descrição/valor financeiro completo ou
dados de outro usuário.

## Testes

`tests/financialTraceability.test.ts` verifica por contrato:

- envelope completo do evento;
- cobertura dos nove tipos necessários;
- trigger append-only e ausência de grants de escrita;
- correção/estorno lógico e referência ao evento anterior;
- cobertura do teste SQL;
- allow-list exata dos campos de log, inclusive quando a operação retorna dados
  sensíveis fictícios.

`supabase/tests/financial_traceability.test.sql` verifica em PostgreSQL local:

- rejeição de `UPDATE` e `DELETE`;
- obrigatoriedade de referência em correção;
- leitura RLS isolada entre dois usuários;
- rejeição de insert direto por `authenticated`.

Nenhuma migration foi aplicada a banco remoto por esta tarefa.

Validações executadas nesta sessão:

```powershell
fnm exec --using v24.18.0 node --test --test-isolation=none tests/*.test.ts
fnm exec --using v24.18.0 node node_modules/typescript/bin/tsc -b --pretty false --force
fnm exec --using v24.18.0 node node_modules/vite/bin/vite.js build
git diff --check
```

Resultados: 48 testes aprovados, 1 integração Supabase ignorada por ausência das
credenciais locais, typecheck aprovado, build aprovado e diff sem erros de
whitespace. O build manteve o aviso já existente de chunk principal acima de
500 kB.

O teste SQL não foi executado: `psql` e Supabase CLI não estão disponíveis nesta
sessão. O lint também não foi executado porque o repositório não possui
`eslint.config.*`; a chamada direta ao ESLint 9 confirmou a ausência da
configuração.

## Limites e riscos restantes

- A migration depende das migrations de RLS e idempotência anteriores.
- O backfill explica transações antigas, mas não recupera transições históricas
  que já haviam sido sobrescritas antes da migration.
- Transferências que não envolvem o Futuro são auditáveis, mas os cálculos atuais
  não mantêm saldo acumulado dedicado para Sobrevivência, Livre ou Dízimo.
- O fluxo administrativo de exclusão de dados preserva a trilha financeira. Uma
  política futura de direito ao apagamento precisa definir explicitamente como
  conciliar exclusão da conta e retenção de auditoria.
- A execução dos testes SQL exige PostgreSQL/Supabase local com as migrations
  aplicadas.
