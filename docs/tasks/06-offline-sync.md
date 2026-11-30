# Tarefa 06 — fila offline de comandos financeiros

## Escopo implementado

A fila cobre somente intenções imutáveis de criação:

- `log_transaction`;
- `impulse_quarantine`.

Edição e exclusão de transações, configurações, resolução de itens de impulso e
sincronização bidirecional continuam fora desta fase. Não houve alteração no
service worker nem nos cálculos financeiros.

## Fluxo e persistência

`financeService.addTransaction` valida e normaliza o comando antes de entregá-lo
à fila. Em uma conta Supabase:

1. a `idempotencyKey` é gerada no cliente;
2. o comando é persistido no IndexedDB `tdah-finance-offline`, object store
   `financial-commands`;
3. se houver conexão, o cliente tenta enviá-lo imediatamente;
4. sem conexão ou sem confirmação, a entrada permanece local;
5. a RPC `execute_financial_command` recebe sempre a chave original;
6. somente uma resposta sem erro move a entrada para `synced`.

O estado `synced` é um arquivo local do recibo: a entrada não é apagada
automaticamente. Isso permite tratar respostas repetidas sem repetir efeitos e
atende à regra de não remover uma intenção antes da confirmação do servidor.

No modo de demonstração sem Supabase, o fallback local já existente continua
usando `localStorage`; ele não representa uma fila de sincronização remota.

## Contrato da entrada

Uma entrada contém:

- identificadores: `id`, `userId`, `idempotencyKey`;
- intenção imutável: `commandType` e `payload`;
- entrega: `state`, número de tentativas, datas, lease e próximo retry;
- falha classificada, quando houver;
- resultado e data da confirmação, quando sincronizada.

Os únicos payloads aceitos são allow-lists de campos financeiros:

- transação: valor, descrição, categoria, tipo e tipo de aporte;
- quarentena: valor, descrição e duração.

Tokens/sessões nunca entram no registro; a sessão corrente é consultada apenas no
momento do envio. Áudio, blob e transcrição completa também não são persistidos.
Quando a origem é voz, descrição e campos financeiros normalizados são
suficientes.

## Estados e retry

- `pending`: persistido e aguardando uma tentativa;
- `syncing`: reivindicado atomicamente por uma aba;
- `synced`: confirmado pela RPC e arquivado localmente;
- `failed`: falha temporária aguardando retry ou falha permanente de validação.

Timeout, indisponibilidade de rede, `40001`, classes SQL de conexão e respostas
5xx/429 são temporários. Códigos SQL de dados/validação (`22*`, `23*` e `P0002`)
são permanentes nesta intenção.

O retry automático usa a mesma chave em no máximo cinco tentativas. O backoff é
exponencial, começando em 1 segundo e limitado a 60 segundos. Depois do limite, o
item continua guardado e a interface oferece “Tentar de novo”, que reinicia
somente os metadados de entrega — nunca a chave ou o payload. Erros de validação
não entram em retry automático.

## Concorrência e duas abas

Cada tentativa precisa adquirir, em uma transação `readwrite` do IndexedDB, um
lease de 30 segundos. A transação revalida estado, horário, tentativas e lease
antes de marcar `syncing`. Transações IndexedDB concorrentes são serializadas;
portanto, duas abas podem observar a mesma entrada, mas apenas uma a reivindica.

Um lease expirado pode ser retomado por outra aba com a mesma chave. A garantia
definitiva contra efeito duplicado permanece no recibo PostgreSQL com unicidade
por `(user_id, idempotency_key)`.

Alterações são anunciadas por evento local e `BroadcastChannel`. A aplicação
processa a fila ao montar, quando recebe o evento `online`, quando outra aba
altera a fila e quando chega o horário de um retry.

## Política de conflitos

Nesta fase, um comando é uma intenção de criação imutável:

- a mesma conta, chave, tipo e payload representam a mesma intenção;
- receber novamente essa combinação retorna a entrada existente;
- a mesma chave com tipo ou payload diferente é conflito permanente e não é
  enviada;
- corrigir uma intenção inválida exige uma nova intenção e uma nova chave;
- uma entrada já enviada nunca é editada para representar outro registro;
- não há merge, last-write-wins nem edição concorrente de transações.

Comandos ficam particionados por `userId`. Ao encerrar a sessão, itens pendentes
permanecem no aparelho e não são processados por outra conta. Eles voltam a ser
elegíveis somente quando a mesma conta inicia sessão novamente. Nenhum token de
autenticação é necessário para essa retenção.

## Feedback visual

O banner informa, em linguagem não punitiva:

- que registros ficaram guardados enquanto não há conexão;
- que a sincronização está em andamento;
- que um registro precisa de conferência;
- que tentativas terminaram por enquanto, com ação para tentar novamente.

Confirmações de renda distinguem “atualizada no servidor” de “guardada neste
aparelho”. Itens sincronizados provocam novo carregamento dos dados da Home.

## Testes

`tests/offlineQueue.test.ts` cobre:

1. criação offline e allow-list do payload;
2. fechamento/reabertura sobre o mesmo armazenamento durável;
3. retorno da conexão e arquivamento após confirmação;
4. timeout, backoff e retry com a mesma chave;
5. resposta repetida sem duplicação;
6. validação permanente sem retry;
7. logout, isolamento por usuário e retomada pela mesma conta;
8. duas abas disputando a mesma entrada.

Comando executado:

```powershell
fnm exec --using v24.18.0 node --test --test-isolation=none tests/offlineQueue.test.ts
```

Resultado: 8 testes aprovados.

O teste usa duas instâncias do processador sobre um store durável em memória para
controlar relógio, timeout e concorrência de modo determinístico. A implementação
de produção instancia exclusivamente `IndexedDbOfflineQueueStore`.

Regressão e build executados:

```powershell
fnm exec --using v24.18.0 node --test --test-isolation=none tests/*.test.ts
fnm exec --using v24.18.0 node node_modules/typescript/bin/tsc -b --pretty false --force
fnm exec --using v24.18.0 node node_modules/vite/bin/vite.js build
```

Resultados:

- regressão: 42 aprovados, 1 integração Supabase ignorada por ausência das
  credenciais locais, nenhuma falha;
- typecheck: aprovado;
- build: aprovado; permaneceu o aviso já existente de chunk principal maior que
  500 kB;
- lint: não verificado, pois o repositório não possui `eslint.config.*`.

## Limitações conhecidas

- itens `synced` ainda não têm política de expiração/compactação;
- falhas permanentes ficam preservadas, mas esta fase não oferece uma tela
  detalhada para revisar ou arquivar manualmente cada item;
- a conectividade do navegador é apenas um gatilho; a confirmação real sempre é a
  resposta da RPC;
- não há Background Sync no service worker: a aplicação precisa estar aberta
  para processar a fila;
- não há sincronização bidirecional nem resolução de edições concorrentes.
