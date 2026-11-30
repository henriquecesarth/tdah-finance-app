# Fase 4 — Fronteira entre IA e execução financeira

## Objetivo

A IA interpreta linguagem natural, mas não executa regras financeiras nem grava
dados. Toda saída do modelo é tratada como entrada não confiável até passar por
validação estrutural, validação de domínio e comparação determinística com a frase
original.

## Contrato da interpretação

Uma resposta válida possui exatamente seis propriedades:

```json
{
  "intent": "log_transaction | impulse_quarantine | ask_purchase_decision",
  "type": "expense | income",
  "amount": 50,
  "description": "texto",
  "category": "survival | free | future | extra_income",
  "is_impulse": false
}
```

Não são aceitos:

- propriedades ausentes ou adicionais;
- aliases, defaults ou enums desconhecidos;
- `amount` como string, `NaN`, infinito, zero ou valor negativo;
- descrição vazia;
- arrays ou outro valor na raiz;
- markdown, comentários ou qualquer texto antes/depois do JSON;
- combinações que violem as regras do domínio.

Espaços externos ao documento JSON continuam válidos porque fazem parte da
gramática JSON. O conteúdo precisa, porém, ser consumido integralmente por
`JSON.parse`.

## Camadas

### 1. Chamada e transporte

`supabase/functions/parse-transaction/handler.ts`:

- valida a requisição HTTP;
- obtém `GROQ_API_KEY` somente do ambiente da Edge Function;
- chama a Groq com `response_format: json_object`;
- extrai o conteúdo da resposta do provedor;
- converte falhas do provedor em erros estáveis;
- devolve somente a interpretação já validada.

O `fetch` e a leitura da chave são dependências injetáveis. A suíte usa um mock de
`fetch` e nunca acessa a Groq real.

`supabase/functions/parse-transaction/index.ts` somente conecta o handler ao
runtime Deno.

### 2. Parse e validação

`src/domain/transactionInterpretation.ts` não tem acesso ao Supabase nem a
persistência. Ele:

1. exige um único documento JSON;
2. exige as seis chaves exatas e seus tipos/enums;
3. valida invariantes de domínio;
4. normaliza `amount` com `toCents`/`fromCents`, seguindo a Fase 1;
5. compara valor, intenção, tipo e contexto com sinais determinísticos da frase.

Exemplos de invariantes:

- renda sempre é `log_transaction`, `extra_income` e nunca impulso;
- uma despesa não usa `extra_income`;
- `impulse_quarantine` exige `is_impulse: true`;
- `is_impulse: true` não é aceito em outra intenção.

A comparação com a frase impede que um valor inventado pelo modelo seja aceito.
Valores distintos ou ausentes, sinais contraditórios de intenção e contextos
sensíveis sem indicação suficiente resultam em pedido de confirmação.

### 3. Confirmação no frontend

Erros esperados usam este envelope:

```json
{
  "error": {
    "code": "confirmation_required",
    "message": "Preciso que você confirme o valor.",
    "confirmation_required": true,
    "fields": ["amount"]
  }
}
```

Campos possíveis: `amount`, `intent` e `context`. O status HTTP é `422`.
Respostas malformadas do modelo usam `invalid_model_response`; combinações
estruturalmente válidas, mas proibidas pelo domínio, usam
`invalid_domain_response`. Ambas retornam `502` e nunca recebem correção
silenciosa no cliente.

`aiService.ts` preserva os erros de validação da Edge Function para que
`VoiceInputModal` mostre a mensagem e peça nova fala/confirmacão. Um erro de
validação não ativa fallback.

O cliente não possui chave, URL ou header de autorização do provedor. Falhas da
Edge Function são convertidas em mensagens controladas por código, sem propagar
mensagens, headers ou corpos recebidos. Não há fallback direto ao provedor nem
parser heurístico no navegador.

### 4. Execução financeira

Depois da interpretação, o frontend mostra a confirmação. Somente uma ação do
usuário encaminha o comando para `financeService.addTransaction`.

O serviço determinístico:

- renormaliza o valor em centavos;
- valida categoria, intenção, tipo e coerência de renda/quarentena;
- rejeita `ask_purchase_decision`, pois simulação não é persistência;
- retorna `confirmationRequired` e `fields` em comandos incompletos;
- somente então executa o comando idempotente local ou a RPC validada.

Uma decisão de compra continua usando `decisionEngine` para simular impacto e Cota
Diária. A Edge Function não importa esses motores, não calcula saldo e não grava
em `transactions` ou `impulse_items`.

## Fluxo

```text
frase
  -> Edge Function parse-transaction
  -> provedor de IA (interpretação, somente no ambiente seguro)
  -> parse JSON exato
  -> validação de domínio
  -> validação contra a frase + normalização em centavos
  -> confirmação/simulação no frontend
  -> financeService (execução determinística e idempotente)
  -> persistência
```

Uma falha em qualquer etapa anterior à confirmação encerra o fluxo sem efeitos
financeiros.

## Testes

`tests/parseTransaction.test.ts` cobre, com Groq mockada:

- “Gastei 50 reais no mercado”;
- “Recebi 300 reais de um trabalho extra”;
- “Estou pensando em comprar um fone de 200 reais”;
- “Dá para comprar um tênis de 250 reais hoje?”;
- gasolina para trabalho e para viagem/fim de semana;
- as duas frases de gasolina sem valor, sem aceitar valor inventado;
- outra frase sem valor;
- valor negativo;
- arredondamento monetário da Fase 1;
- resposta não JSON, markdown ou texto extra;
- JSON incompleto, propriedade extra e enums desconhecidos;
- conflitos de domínio, intenção e contexto.

Comando previsto:

```powershell
node --test --test-isolation=none tests/parseTransaction.test.ts
```

Nenhuma chamada real à Groq é necessária ou permitida durante a suíte.

## Correção de segurança C1

### Arquivos modificados

- `.env` local e `.env.example`: removida a configuração privada do frontend;
- `src/services/aiEdgeClient.ts`: transporte exclusivo e erros sanitizados da
  Edge Function;
- `src/services/aiService.ts`: integração única com `parse-transaction`;
- `src/services/groq.ts`: compatibilidade pública sem URL, chave, `fetch` ou
  parser local;
- `supabase/functions/monthly-reflection/index.ts` e `handler.ts`: resposta
  controlada sem refletir erros do provedor;
- `vite.config.ts`: removida a rota do provedor no service worker;
- `tests/aiService.test.ts`, `tests/parseTransaction.test.ts` e
  `tests/monthlyReflection.test.ts`: contratos de transporte, erro, ausência de
  fallback e não vazamento;
- `docs/security.md`, `docs/architecture.md` e `CONTEXTO.md`: orientação insegura
  ou desatualizada removida.

### Fluxo anterior

`VoiceInputModal` chamava `aiService`; uma falha ou ausência do Supabase levava a
`groq.ts`, que lia uma variável pública do Vite, fazia `fetch` direto ao provedor
com header de autorização e ainda podia cair no parser heurístico local. A URL do
provedor também fazia parte da configuração gerada do service worker.

### Novo fluxo

`VoiceInputModal -> aiService -> aiEdgeClient -> Supabase Edge Function
parse-transaction -> provedor`. O navegador conhece somente o endpoint Supabase.
Ausência do cliente Supabase, falta do secret servidor, erro HTTP, indisponibilidade
e resposta vazia produzem erros tipados e mensagens locais controladas. Mensagens
remotas, headers e corpos de erro não são registrados nem propagados. Não existe
fallback direto ou heurístico.

### Testes e inspeção executados

```powershell
fnm exec --using v24.18.0 node --test --test-isolation=none tests/aiService.test.ts tests/parseTransaction.test.ts tests/monthlyReflection.test.ts
fnm exec --using v24.18.0 node --test --test-isolation=none tests/*.test.ts
fnm exec --using v24.18.0 node node_modules/typescript/bin/tsc -b --pretty false --force
fnm exec --using v24.18.0 node node_modules/vite/bin/vite.js build
```

Resultados: 21/21 testes focados aprovados; suíte completa com 58 testes
aprovados e 1 integração Supabase ignorada por falta das credenciais locais;
typecheck e build aprovados. O build manteve somente o aviso preexistente de
chunk principal acima de 500 kB.

A inspeção recursiva de `dist` não encontrou identificador público legado, domínio
ou endpoint do provedor, nem padrão de chave privada. A mesma busca no repositório
confirmou a remoção total do identificador público legado, e a busca em
`src`, `public`, `dist`, `index.html` e `vite.config.ts` não encontrou URL direta
do provedor.

### Passos manuais restantes

1. Revogar ou rotacionar no console do provedor qualquer chave que já tenha sido
   publicada em bundle ou ambiente de frontend; esta tarefa não alterou chaves.
2. Configurar `GROQ_API_KEY` como secret do projeto Supabase usado pelas Edge
   Functions, pelo Dashboard ou pela CLI, sem colocar o valor em arquivo Vite.
3. Publicar as versões revisadas de `parse-transaction` e `monthly-reflection` no
   ambiente alvo e fazer uma chamada autenticada de smoke test. Nenhum deploy ou
   alteração de secret remoto foi executado nesta tarefa.
