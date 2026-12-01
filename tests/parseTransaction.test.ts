import assert from 'node:assert/strict'
import test from 'node:test'

import { toCents } from '../src/domain/financialCore.ts'
import {
  parseModelTransaction,
  TRANSACTION_SYSTEM_PROMPT,
  TransactionInterpretationError,
} from '../src/domain/transactionInterpretation.ts'
import {
  buildVoiceCompletionPlan,
  RATE_LIMITED_VOICE_MESSAGE,
} from '../src/domain/voiceConfirmation.ts'
import {
  AIServiceError,
  parseTransactionViaEdgeFunction,
  type EdgeFunctionInvoker,
} from '../src/services/aiEdgeClient.ts'
import {
  createParseTransactionHandler,
  DEFAULT_GROQ_MODEL,
  GROQ_MAX_TOKENS,
  GROQ_MODEL,
  GROQ_REASONING_EFFORT,
  GROQ_TIMEOUT_MS,
} from '../supabase/functions/parse-transaction/handler.ts'

type ModelTransaction = {
  intent: 'log_transaction' | 'impulse_quarantine' | 'ask_purchase_decision'
  type: 'expense' | 'income'
  amount: number
  description: string
  category: 'survival' | 'free' | 'future' | 'extra_income'
  is_impulse: boolean
}

const expense = (
  overrides: Partial<ModelTransaction> = {},
): ModelTransaction => ({
  intent: 'log_transaction',
  type: 'expense',
  amount: 50,
  description: 'Mercado',
  category: 'survival',
  is_impulse: false,
  ...overrides,
})

function groqPayload(content: string): Response {
  return Response.json({
    choices: [{ message: { content } }],
  })
}

function mockGroq(content: string) {
  let calls = 0
  const fetchGroq = (async () => {
    calls += 1
    return groqPayload(content)
  }) as typeof fetch
  return {
    fetchGroq,
    calls: () => calls,
  }
}

async function invoke(text: string, modelOutput: unknown) {
  const mock = mockGroq(
    typeof modelOutput === 'string' ? modelOutput : JSON.stringify(modelOutput),
  )
  const handler = createParseTransactionHandler({
    fetchGroq: mock.fetchGroq,
    getApiKey: () => 'test-only-key',
  })
  const response = await handler(new Request('http://local/parse-transaction', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  }))
  return {
    response,
    body: await response.json() as Record<string, unknown>,
    calls: mock.calls(),
  }
}

test('interpreta registros, desejos e decisões em português com Groq mockada', async () => {
  const cases: Array<{
    text: string
    output: ModelTransaction
  }> = [
    {
      text: 'Gastei 50 reais no mercado',
      output: expense(),
    },
    {
      text: 'Recebi 300 reais de um trabalho extra',
      output: expense({
        type: 'income',
        amount: 300,
        description: 'Trabalho extra',
        category: 'extra_income',
      }),
    },
    {
      text: 'Estou pensando em comprar um fone de 200 reais',
      output: expense({
        intent: 'impulse_quarantine',
        amount: 200,
        description: 'Fone',
        category: 'free',
        is_impulse: true,
      }),
    },
    {
      text: 'Dá para comprar um tênis de 250 reais hoje?',
      output: expense({
        intent: 'ask_purchase_decision',
        amount: 250,
        description: 'Tênis',
        category: 'free',
      }),
    },
  ]

  for (const scenario of cases) {
    const { response, body, calls } = await invoke(scenario.text, scenario.output)
    assert.equal(response.status, 200, scenario.text)
    assert.deepEqual(body, scenario.output, scenario.text)
    assert.equal(calls, 1)
  }
})

test('usa o contexto para distinguir gasolina de trabalho e de lazer', async () => {
  const work = await invoke(
    'Gasolina para ir trabalhar, 100 reais',
    expense({ amount: 100, description: 'Gasolina', category: 'survival' }),
  )
  assert.equal(work.response.status, 200)
  assert.equal(work.body.category, 'survival')

  const leisure = await invoke(
    'Gasolina para viajar no fim de semana, 100 reais',
    expense({ amount: 100, description: 'Gasolina', category: 'free' }),
  )
  assert.equal(leisure.response.status, 200)
  assert.equal(leisure.body.category, 'free')
})

test('as frases de gasolina sem valor pedem confirmação e não aceitam valor inventado', async () => {
  for (const scenario of [
    ['Gasolina para ir trabalhar', 'survival'],
    ['Gasolina para viajar no fim de semana', 'free'],
  ] as const) {
    const result = await invoke(
      scenario[0],
      expense({ amount: 100, description: 'Gasolina', category: scenario[1] }),
    )
    assert.equal(result.response.status, 422)
    assert.equal(
      (result.body.error as { code: string }).code,
      'confirmation_required',
    )
    assert.deepEqual(
      (result.body.error as { fields: string[] }).fields,
      ['amount'],
    )
  }
})

test('frase sem valor retorna erro acionável para o frontend', async () => {
  const { response, body } = await invoke(
    'Paguei o mercado',
    expense({ amount: 0 }),
  )
  assert.equal(response.status, 422)
  assert.deepEqual(body, {
    error: {
      code: 'confirmation_required',
      message: 'Preciso que você confirme o valor. O valor precisa ser informado como um número maior que zero.',
      confirmation_required: true,
      fields: ['amount'],
    },
  })
})

test('valor negativo é rejeitado e pede correção do valor', async () => {
  const { response, body } = await invoke(
    'Gastei -50 reais no mercado',
    expense({ amount: -50 }),
  )
  assert.equal(response.status, 422)
  assert.equal((body.error as { code: string }).code, 'confirmation_required')
  assert.deepEqual((body.error as { fields: string[] }).fields, ['amount'])
})

test('normaliza dinheiro para centavos usando a regra da Fase 1', async () => {
  const { response, body } = await invoke(
    'Gastei 10,005 reais no mercado',
    expense({ amount: 10.005 }),
  )
  assert.equal(response.status, 200)
  assert.equal(body.amount, 10.01)
})

test('rejeita resposta não JSON ou com texto fora do objeto', async () => {
  for (const output of [
    'não consegui entender',
    `${JSON.stringify(expense())}\nTudo certo!`,
    `\`\`\`json\n${JSON.stringify(expense())}\n\`\`\``,
  ]) {
    const { response, body } = await invoke(
      'Gastei 50 reais no mercado',
      output,
    )
    assert.equal(response.status, 502)
    assert.equal((body.error as { code: string }).code, 'invalid_model_response')
  }
})

test('rejeita JSON incompleto, propriedades extras e enums desconhecidos', () => {
  const invalidValues = [
    { ...expense(), description: undefined },
    { ...expense(), confidence: 0.9 },
    { ...expense(), category: 'other' },
    { ...expense(), intent: 'save_transaction' },
  ]

  for (const value of invalidValues) {
    assert.throws(
      () => parseModelTransaction(JSON.stringify(value)),
      (error: unknown) =>
        error instanceof TransactionInterpretationError
        && error.code === 'invalid_model_response',
    )
  }
})

test('executa validação de domínio depois do parse estrutural', () => {
  assert.throws(
    () => parseModelTransaction(JSON.stringify(expense({
      type: 'income',
      category: 'free',
    }))),
    (error: unknown) =>
      error instanceof TransactionInterpretationError
      && error.code === 'invalid_domain_response',
  )
  assert.throws(
    () => parseModelTransaction(JSON.stringify(expense({
      intent: 'impulse_quarantine',
      is_impulse: false,
    }))),
    (error: unknown) =>
      error instanceof TransactionInterpretationError
      && error.code === 'invalid_domain_response',
  )
})

test('intenção e contexto conflitantes pedem confirmação', async () => {
  const ambiguousIntent = await invoke(
    'Gastei 200 reais e estou pensando em comprar um fone',
    expense({ amount: 200, description: 'Fone', category: 'free' }),
  )
  assert.equal(ambiguousIntent.response.status, 422)
  assert.ok(
    (ambiguousIntent.body.error as { fields: string[] }).fields.includes('intent'),
  )

  const ambiguousContext = await invoke(
    'Gastei 45 reais com comida',
    expense({ amount: 45, description: 'Comida', category: 'free' }),
  )
  assert.equal(ambiguousContext.response.status, 422)
  assert.ok(
    (ambiguousContext.body.error as { fields: string[] }).fields.includes('context'),
  )

  const defaultFuelSurvival = await invoke(
    'Gasolina de 100 reais',
    expense({ amount: 100, description: 'Gasolina', category: 'survival' }),
  )
  assert.equal(defaultFuelSurvival.response.status, 200)
  assert.equal(defaultFuelSurvival.body.category, 'survival')

  const mismatchedFuel = await invoke(
    'Gasolina de 100 reais',
    expense({ amount: 100, description: 'Gasolina', category: 'free' }),
  )
  assert.equal(mismatchedFuel.response.status, 422)
  assert.deepEqual(
    (mismatchedFuel.body.error as { fields: string[] }).fields,
    ['context'],
  )
})

test('a suíte injeta fetch da Groq e nunca depende de chamada real', async () => {
  const mock = mockGroq(JSON.stringify(expense()))
  const handler = createParseTransactionHandler({
    fetchGroq: mock.fetchGroq,
    getApiKey: () => 'test-only-key',
  })
  await handler(new Request('http://local/parse-transaction', {
    method: 'POST',
    body: JSON.stringify({ text: 'Gastei 50 reais no mercado' }),
  }))
  assert.equal(mock.calls(), 1)
})

test('secret ausente retorna erro controlado sem chamar o provedor', async () => {
  let providerCalls = 0
  const handler = createParseTransactionHandler({
    getApiKey: () => undefined,
    fetchGroq: (async () => {
      providerCalls += 1
      throw new Error('não deveria chamar o provedor')
    }) as typeof fetch,
  })

  const response = await handler(new Request('http://local/parse-transaction', {
    method: 'POST',
    body: JSON.stringify({ text: 'Gastei 50 reais no mercado' }),
  }))
  const body = await response.json()

  assert.equal(response.status, 500)
  assert.deepEqual(body, {
    error: {
      code: 'provider_not_configured',
      message: 'O serviço de interpretação não está configurado.',
      confirmation_required: false,
      fields: [],
    },
  })
  assert.equal(providerCalls, 0)
  assert.doesNotMatch(JSON.stringify(body), /gsk_|authorization|bearer/i)
})

test('falha do provedor não expõe secret, header ou corpo em resposta ou log', async () => {
  const secret = 'gsk_edge_secret_that_must_not_escape'
  const logEntries: unknown[][] = []
  const originalConsole = {
    error: console.error,
    info: console.info,
    log: console.log,
    warn: console.warn,
  }

  console.error = (...args: unknown[]) => { logEntries.push(args) }
  console.info = (...args: unknown[]) => { logEntries.push(args) }
  console.log = (...args: unknown[]) => { logEntries.push(args) }
  console.warn = (...args: unknown[]) => { logEntries.push(args) }

  const handler = createParseTransactionHandler({
    getApiKey: () => secret,
    fetchGroq: (async (_input, init) => {
      assert.equal(
        (init?.headers as Record<string, string>).Authorization,
        `Bearer ${secret}`,
      )
      return new Response(
        JSON.stringify({ error: `Authorization: Bearer ${secret}` }),
        { status: 401 },
      )
    }) as typeof fetch,
  })

  let response: Response
  try {
    response = await handler(new Request('http://local/parse-transaction', {
      method: 'POST',
      body: JSON.stringify({ text: 'Gastei 50 reais no mercado' }),
    }))
  } finally {
    console.error = originalConsole.error
    console.info = originalConsole.info
    console.log = originalConsole.log
    console.warn = originalConsole.warn
  }
  const body = await response.json()
  const serialized = JSON.stringify({ body, logEntries })

  assert.equal(response.status, 502)
  assert.equal((body.error as { code: string }).code, 'provider_unavailable')
  assert.doesNotMatch(serialized, /gsk_|authorization|bearer|mercado/i)
  assert.deepEqual(logEntries, [
    [JSON.stringify({ scope: 'parse-transaction', status: 401, errorCode: null })],
  ])
})

test('converte valores em formato brasileiro para centavos com R$, ponto e espaço de milhar', async (t) => {
  const cases: Array<{
    label: string
    phrase: string
    modelAmount: number
    expectedCents: bigint
  }> = [
    {
      label: '"1.200" -> 120000',
      phrase: 'Gastei 1.200 reais no mercado',
      modelAmount: 1200,
      expectedCents: 120_000n,
    },
    {
      label: '"1.200,50" -> 120050',
      phrase: 'Gastei 1.200,50 reais no mercado',
      modelAmount: 1200.5,
      expectedCents: 120_050n,
    },
    {
      label: '"12.345.678" -> 1234567800',
      phrase: 'Gastei 12.345.678 reais no mercado',
      modelAmount: 12_345_678,
      expectedCents: 1_234_567_800n,
    },
    {
      label: '"2,50" -> 250',
      phrase: 'Gastei 2,50 reais no mercado',
      modelAmount: 2.5,
      expectedCents: 250n,
    },
    {
      label: '"30" -> 3000',
      phrase: 'Gastei 30 reais no mercado',
      modelAmount: 30,
      expectedCents: 3_000n,
    },
    {
      label: '"R$ 1.200" -> 120000',
      phrase: 'Gastei R$ 1.200 no mercado',
      modelAmount: 1200,
      expectedCents: 120_000n,
    },
    {
      label: '"1 200" -> 120000',
      phrase: 'Gastei 1 200 reais no mercado',
      modelAmount: 1200,
      expectedCents: 120_000n,
    },
  ]

  for (const scenario of cases) {
    await t.test(scenario.label, async () => {
      const { response, body } = await invoke(
        scenario.phrase,
        expense({ amount: scenario.modelAmount }),
      )
      assert.equal(response.status, 200)
      assert.equal(toCents(body.amount as number), scenario.expectedCents)
    })
  }
})

test('pede confirmação para valores com ponto ambíguo sem adivinhar', async (t) => {
  const ambiguousCases: Array<{
    label: string
    phrase: string
    modelAmount: number
  }> = [
    {
      label: '"1.5" pede confirmação',
      phrase: 'Gastei 1.5 reais no mercado',
      modelAmount: 1.5,
    },
    {
      label: '"10.99" pede confirmação',
      phrase: 'Gastei 10.99 reais no mercado',
      modelAmount: 10.99,
    },
    {
      label: '"0.500" pede confirmação',
      phrase: 'Gastei 0.500 reais no mercado',
      modelAmount: 500,
    },
    {
      label: '"1,200.50" pede confirmação',
      phrase: 'Gastei 1,200.50 reais no mercado',
      modelAmount: 1200.5,
    },
    {
      label: '"50 ou 1.5" pede confirmação',
      phrase: 'Gastei 50 ou 1.5 reais no mercado',
      modelAmount: 50,
    },
  ]

  for (const scenario of ambiguousCases) {
    await t.test(scenario.label, async () => {
      const { response, body } = await invoke(
        scenario.phrase,
        expense({ amount: scenario.modelAmount }),
      )
      assert.equal(response.status, 422)
      const error = body.error as { code: string; fields: string[] }
      assert.equal(error.code, 'confirmation_required')
      assert.deepEqual(error.fields, ['amount'])
    })
  }
})

test('frases nominais com valor explícito sem dúvida ou desejo viram log_transaction/expense', async (t) => {
  const cases = [
    {
      text: 'almoço 35 reais',
      output: expense({ amount: 35, description: 'Almoço', category: 'free' }),
    },
    {
      text: 'uber 22,90',
      output: expense({ amount: 22.9, description: 'Uber', category: 'free' }),
    },
    {
      text: '35 e 90 no almoço',
      output: expense({ amount: 35.9, description: 'Almoço', category: 'free' }),
    },
    {
      text: 'ifood 48',
      output: expense({ amount: 48, description: 'iFood', category: 'free' }),
    },
  ]

  for (const scenario of cases) {
    await t.test(scenario.text, async () => {
      const { response, body } = await invoke(scenario.text, scenario.output)
      assert.equal(response.status, 200)
      assert.deepEqual(body, scenario.output)
    })
  }
})

test('sinais coloquiais e nominais de receita viram income em extra_income', async (t) => {
  const cases = [
    {
      text: 'caiu o salário de 3.000',
      output: expense({
        type: 'income',
        amount: 3000,
        description: 'Salário',
        category: 'extra_income',
      }),
    },
    {
      text: 'pix recebido de 50',
      output: expense({
        type: 'income',
        amount: 50,
        description: 'Pix recebido',
        category: 'extra_income',
      }),
    },
    {
      text: 'freela 400',
      output: expense({
        type: 'income',
        amount: 400,
        description: 'Freela',
        category: 'extra_income',
      }),
    },
    {
      text: 'reembolso de 80',
      output: expense({
        type: 'income',
        amount: 80,
        description: 'Reembolso',
        category: 'extra_income',
      }),
    },
    {
      text: 'depósito de 200',
      output: expense({
        type: 'income',
        amount: 200,
        description: 'Depósito',
        category: 'extra_income',
      }),
    },
    {
      text: 'me pagaram 150',
      output: expense({
        type: 'income',
        amount: 150,
        description: 'Pagamento recebido',
        category: 'extra_income',
      }),
    },
  ]

  for (const scenario of cases) {
    await t.test(scenario.text, async () => {
      const { response, body } = await invoke(scenario.text, scenario.output)
      assert.equal(response.status, 200)
      assert.deepEqual(body, scenario.output)
    })
  }
})

test('dúvida e desejo continuam como ask_purchase_decision ou impulse_quarantine', async () => {
  const decision = await invoke(
    'posso comprar um tênis de 300?',
    expense({
      intent: 'ask_purchase_decision',
      amount: 300,
      description: 'Tênis',
      category: 'free',
      is_impulse: false,
    }),
  )
  assert.equal(decision.response.status, 200)
  assert.equal(decision.body.intent, 'ask_purchase_decision')

  const quarantine = await invoke(
    'tô querendo um fone de 200',
    expense({
      intent: 'impulse_quarantine',
      amount: 200,
      description: 'Fone',
      category: 'free',
      is_impulse: true,
    }),
  )
  assert.equal(quarantine.response.status, 200)
  assert.equal(quarantine.body.intent, 'impulse_quarantine')
  assert.equal(quarantine.body.is_impulse, true)
})

test('resolve falsos conflitos de "conta" entre lazer (free) e utilidades (survival)', async (t) => {
  const cases = [
    {
      text: 'conta do restaurante 120',
      output: expense({ amount: 120, description: 'Conta do restaurante', category: 'free' }),
    },
    {
      text: 'conta do bar 80',
      output: expense({ amount: 80, description: 'Conta do bar', category: 'free' }),
    },
    {
      text: 'conta de luz 150',
      output: expense({ amount: 150, description: 'Conta de luz', category: 'survival' }),
    },
    {
      text: 'conta de água 90',
      output: expense({ amount: 90, description: 'Conta de água', category: 'survival' }),
    },
  ]

  for (const scenario of cases) {
    await t.test(scenario.text, async () => {
      const { response, body } = await invoke(scenario.text, scenario.output)
      assert.equal(response.status, 200)
      assert.equal(body.category, scenario.output.category)
    })
  }
})

test('mapeia vocabulário esperado para cada categoria sem confundir "99" com moeda', async (t) => {
  const vocabularyCases: Array<{
    label: string
    text: string
    amount: number
    description: string
    category: 'survival' | 'free'
  }> = [
    { label: 'ifood -> free', text: 'ifood 48', amount: 48, description: 'iFood', category: 'free' },
    { label: 'delivery -> free', text: 'delivery de pizza 65', amount: 65, description: 'Delivery de pizza', category: 'free' },
    { label: 'lanche -> free', text: 'lanche 25', amount: 25, description: 'Lanche', category: 'free' },
    { label: 'padaria -> free', text: 'padaria 18,50', amount: 18.5, description: 'Padaria', category: 'free' },
    { label: 'uber avulso -> free', text: 'uber 22,90', amount: 22.9, description: 'Uber', category: 'free' },
    { label: 'uber trabalho -> survival', text: 'uber para ir trabalhar 25', amount: 25, description: 'Uber', category: 'survival' },
    { label: '99 início -> free', text: '99 22,90', amount: 22.9, description: '99', category: 'free' },
    { label: 'na 99 -> free', text: 'paguei 25 na 99', amount: 25, description: '99', category: 'free' },
    { label: '99 reais no mercado -> survival', text: 'gastei 99 reais no mercado', amount: 99, description: 'Mercado', category: 'survival' },
    { label: 'farmácia -> survival', text: 'farmácia 42', amount: 42, description: 'Farmácia', category: 'survival' },
    { label: 'mercado -> survival', text: 'mercado 180', amount: 180, description: 'Mercado', category: 'survival' },
    { label: 'gasolina trabalho -> survival', text: 'gasolina para ir trabalhar 100', amount: 100, description: 'Gasolina', category: 'survival' },
    { label: 'gasolina sem contexto -> survival', text: 'gasolina 100', amount: 100, description: 'Gasolina', category: 'survival' },
    { label: 'combustível sem contexto -> survival', text: 'combustível 150', amount: 150, description: 'Combustível', category: 'survival' },
    { label: 'gasolina viagem -> free', text: 'gasolina para viajar 100', amount: 100, description: 'Gasolina', category: 'free' },
    { label: 'gasolina passeio -> free', text: 'gasolina pro passeio 80', amount: 80, description: 'Gasolina', category: 'free' },
    { label: 'gasolina lazer -> free', text: 'gasolina de lazer 90', amount: 90, description: 'Gasolina', category: 'free' },
    { label: 'aluguel -> survival', text: 'aluguel 1.200', amount: 1200, description: 'Aluguel', category: 'survival' },
    { label: 'internet -> survival', text: 'internet 110', amount: 110, description: 'Internet', category: 'survival' },
  ]

  for (const scenario of vocabularyCases) {
    await t.test(scenario.label, async () => {
      const { response, body } = await invoke(
        scenario.text,
        expense({
          amount: scenario.amount,
          description: scenario.description,
          category: scenario.category,
        }),
      )
      assert.equal(response.status, 200)
      assert.equal(body.category, scenario.category)
    })
  }
})

test('divergência entre frase e resposta do modelo pede confirmação sem sobrescrever', async () => {
  const wrongCategory = await invoke(
    'ifood 48',
    expense({ amount: 48, description: 'iFood', category: 'survival' }),
  )
  assert.equal(wrongCategory.response.status, 422)
  assert.equal((wrongCategory.body.error as { code: string }).code, 'confirmation_required')
  assert.deepEqual((wrongCategory.body.error as { fields: string[] }).fields, ['context'])

  const wrongBillCategory = await invoke(
    'conta do restaurante 120',
    expense({ amount: 120, description: 'Restaurante', category: 'survival' }),
  )
  assert.equal(wrongBillCategory.response.status, 422)
  assert.equal((wrongBillCategory.body.error as { code: string }).code, 'confirmation_required')
  assert.deepEqual((wrongBillCategory.body.error as { fields: string[] }).fields, ['context'])

  const wrongIncomeType = await invoke(
    'freela 400',
    expense({ amount: 400, description: 'Freela', category: 'free' }),
  )
  assert.equal(wrongIncomeType.response.status, 422)
  assert.equal((wrongIncomeType.body.error as { code: string }).code, 'confirmation_required')
  assert.ok((wrongIncomeType.body.error as { fields: string[] }).fields.includes('intent'))

  const bareAmount = await invoke(
    '50 reais',
    expense({ amount: 50, description: 'Gasto', category: 'free' }),
  )
  assert.equal(bareAmount.response.status, 422)
  assert.equal((bareAmount.body.error as { code: string }).code, 'confirmation_required')
  assert.deepEqual((bareAmount.body.error as { fields: string[] }).fields, ['intent'])
})

test('aplica timeout de 12s via AbortSignal na Groq e cai no fluxo controlado de completar', async () => {
  assert.equal(GROQ_TIMEOUT_MS, 12_000)

  let receivedDefaultSignal: AbortSignal | null | undefined
  const normalHandler = createParseTransactionHandler({
    getApiKey: () => 'test-only-key',
    fetchGroq: (async (_input, init) => {
      receivedDefaultSignal = init?.signal
      return groqPayload(JSON.stringify(expense()))
    }) as typeof fetch,
  })
  const okResponse = await normalHandler(new Request('http://local/parse-transaction', {
    method: 'POST',
    body: JSON.stringify({ text: 'Gastei 50 reais no mercado' }),
  }))
  assert.equal(okResponse.status, 200)
  assert.ok(receivedDefaultSignal instanceof AbortSignal)

  const slowHandler = createParseTransactionHandler({
    getApiKey: () => 'test-only-key',
    timeoutMs: 30,
    fetchGroq: ((_input, init) =>
      new Promise<Response>((resolve, reject) => {
        const timer = setTimeout(() => {
          resolve(groqPayload(JSON.stringify(expense())))
        }, 250)

        const signal = init?.signal
        if (signal) {
          signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer)
              reject(signal.reason ?? new Error('aborted'))
            },
            { once: true },
          )
        }
      })) as typeof fetch,
  })

  const startedAt = Date.now()
  const timedOutResponse = await slowHandler(new Request('http://local/parse-transaction', {
    method: 'POST',
    body: JSON.stringify({ text: 'Gastei 35 reais na padaria' }),
  }))
  const elapsedMs = Date.now() - startedAt
  const timeoutBody = await timedOutResponse.json() as {
    error: { code: string; message: string; confirmation_required: boolean; fields: string[] }
  }

  assert.ok(elapsedMs < 200, `Esperava abort antes de 200ms, levou ${elapsedMs}ms`)
  assert.equal(timedOutResponse.status, 502)
  assert.deepEqual(timeoutBody, {
    error: {
      code: 'provider_unavailable',
      message: 'Não consegui acessar a interpretação agora. Tente novamente.',
      confirmation_required: false,
      fields: [],
    },
  })

  const invoker: EdgeFunctionInvoker = async () => ({
    data: null,
    error: {
      context: {
        json: async () => timeoutBody,
      },
    },
  })

  let capturedError: unknown
  try {
    await parseTransactionViaEdgeFunction('Gastei 35 reais na padaria', invoker)
  } catch (error) {
    capturedError = error
  }

  assert.ok(capturedError instanceof AIServiceError)
  assert.equal(capturedError.code, 'provider_unavailable')

  const plan = buildVoiceCompletionPlan('Gastei 35 reais na padaria', capturedError)
  assert.equal(plan.reason, 'service_unavailable')
  assert.equal(plan.transcript, 'Gastei 35 reais na padaria')
  assert.equal(plan.inferredAmount, 35)
  assert.equal(plan.inferredOperation, 'expense')
  assert.equal(plan.inferredCategory, 'free')
})

test('envia modelo openai/gpt-oss-20b, reasoning_effort low, max_tokens 1024 e json_object, aceitando override via GROQ_MODEL', async () => {
  assert.equal(DEFAULT_GROQ_MODEL, 'openai/gpt-oss-20b')
  assert.equal(GROQ_MODEL, 'openai/gpt-oss-20b')
  assert.equal(GROQ_REASONING_EFFORT, 'low')
  assert.equal(GROQ_MAX_TOKENS, 1024)

  let capturedUrl: unknown
  let capturedBody: Record<string, unknown> | undefined
  const defaultHandler = createParseTransactionHandler({
    getApiKey: () => 'test-only-key',
    fetchGroq: (async (input, init) => {
      capturedUrl = input
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>
      return groqPayload(JSON.stringify(expense()))
    }) as typeof fetch,
  })

  const defaultResponse = await defaultHandler(new Request('http://local/parse-transaction', {
    method: 'POST',
    body: JSON.stringify({ text: '  Gastei 50 reais no mercado  ' }),
  }))

  assert.equal(defaultResponse.status, 200)
  assert.equal(capturedUrl, 'https://api.groq.com/openai/v1/chat/completions')
  assert.deepEqual(capturedBody, {
    model: 'openai/gpt-oss-20b',
    response_format: { type: 'json_object' },
    reasoning_effort: 'low',
    temperature: 0,
    max_tokens: 1024,
    messages: [
      { role: 'system', content: TRANSACTION_SYSTEM_PROMPT },
      { role: 'user', content: 'Gastei 50 reais no mercado' },
    ],
  })

  const globalWithDeno = globalThis as { Deno?: unknown }
  const hadDeno = 'Deno' in globalWithDeno
  const previousDeno = globalWithDeno.Deno
  let overrideBody: Record<string, unknown> | undefined

  try {
    globalWithDeno.Deno = {
      env: {
        get: (key: string) => (key === 'GROQ_MODEL' ? 'qwen/qwen3.8-27b' : undefined),
      },
    }
    const overrideHandler = createParseTransactionHandler({
      getApiKey: () => 'test-only-key',
      fetchGroq: (async (_input, init) => {
        overrideBody = JSON.parse(String(init?.body)) as Record<string, unknown>
        return groqPayload(JSON.stringify(expense()))
      }) as typeof fetch,
    })
    const overrideResponse = await overrideHandler(new Request('http://local/parse-transaction', {
      method: 'POST',
      body: JSON.stringify({ text: 'Gastei 50 reais no mercado' }),
    }))
    assert.equal(overrideResponse.status, 200)
    assert.equal(overrideBody?.model, 'qwen/qwen3.8-27b')
  } finally {
    if (hadDeno) {
      globalWithDeno.Deno = previousDeno
    } else {
      delete globalWithDeno.Deno
    }
  }
})

test('resposta 400 model_decommissioned da Groq registra status + error.code no console sem vazar dados e devolve 502 provider_unavailable', async () => {
  const errorLogs: unknown[][] = []
  const originalError = console.error
  console.error = (...args: unknown[]) => { errorLogs.push(args) }

  const handler = createParseTransactionHandler({
    getApiKey: () => 'gsk_super_secret_should_not_leak',
    fetchGroq: (async () => new Response(
      JSON.stringify({
        error: {
          message: 'The model `llama-3.1-8b-instant` has been decommissioned. Key gsk_should_not_leak',
          type: 'invalid_request_error',
          code: 'model_decommissioned',
        },
      }),
      { status: 400 },
    )) as typeof fetch,
  })

  let response: Response
  try {
    response = await handler(new Request('http://local/parse-transaction', {
      method: 'POST',
      body: JSON.stringify({ text: 'Gastei 75 reais na farmácia' }),
    }))
  } finally {
    console.error = originalError
  }

  const body = await response.json() as Record<string, unknown>
  const serialized = JSON.stringify({ body, errorLogs })

  assert.equal(response.status, 502)
  assert.deepEqual(body, {
    error: {
      code: 'provider_unavailable',
      message: 'O serviço de interpretação não respondeu corretamente. Tente novamente.',
      confirmation_required: false,
      fields: [],
    },
  })
  assert.deepEqual(errorLogs, [
    [JSON.stringify({ scope: 'parse-transaction', status: 400, errorCode: 'model_decommissioned' })],
  ])
  assert.doesNotMatch(serialized, /farm[áa]cia|75|gsk_|decommissioned\./i)
})

test('resposta 429 da Groq registra log, devolve rate_limited e mantém fluxo de completar com mensagem própria', async () => {
  const errorLogs: unknown[][] = []
  const originalError = console.error
  console.error = (...args: unknown[]) => { errorLogs.push(args) }

  const handler = createParseTransactionHandler({
    getApiKey: () => 'gsk_rate_limit_secret_key',
    fetchGroq: (async () => new Response(
      JSON.stringify({
        error: {
          message: 'Rate limit reached for model',
          type: 'tokens',
          code: 'rate_limit_exceeded',
        },
      }),
      { status: 429 },
    )) as typeof fetch,
  })

  let response: Response
  try {
    response = await handler(new Request('http://local/parse-transaction', {
      method: 'POST',
      body: JSON.stringify({ text: 'Gastei 35 reais na padaria' }),
    }))
  } finally {
    console.error = originalError
  }

  const body = await response.json() as Record<string, unknown>
  const serialized = JSON.stringify({ body, errorLogs })

  assert.equal(response.status, 429)
  assert.deepEqual(body, {
    error: {
      code: 'rate_limited',
      message: RATE_LIMITED_VOICE_MESSAGE,
      confirmation_required: false,
      fields: [],
    },
  })
  assert.deepEqual(errorLogs, [
    [JSON.stringify({ scope: 'parse-transaction', status: 429, errorCode: 'rate_limit_exceeded' })],
  ])
  assert.doesNotMatch(serialized, /padaria|35|gsk_/i)

  const invoker: EdgeFunctionInvoker = async () => ({
    data: null,
    error: {
      context: {
        json: async () => body,
      },
    },
  })

  let capturedError: unknown
  try {
    await parseTransactionViaEdgeFunction('Gastei 35 reais na padaria', invoker)
  } catch (error) {
    capturedError = error
  }

  assert.ok(capturedError instanceof AIServiceError)
  assert.equal(capturedError.code, 'rate_limited')
  assert.equal(
    capturedError.message,
    'Muitos registros seguidos. Espere um minuto ou complete os campos abaixo.',
  )

  const completePhrasePlan = buildVoiceCompletionPlan('Gastei 35 reais na padaria', capturedError)
  assert.equal(completePhrasePlan.reason, 'service_unavailable')
  assert.equal(completePhrasePlan.message, RATE_LIMITED_VOICE_MESSAGE)
  assert.equal(completePhrasePlan.transcript, 'Gastei 35 reais na padaria')
  assert.equal(completePhrasePlan.inferredAmount, 35)
  assert.equal(completePhrasePlan.inferredOperation, 'expense')
  assert.equal(completePhrasePlan.inferredCategory, 'free')
  assert.deepEqual(completePhrasePlan.missingFields, [])

  const partialPhrasePlan = buildVoiceCompletionPlan('Paguei o mercado', capturedError)
  assert.equal(partialPhrasePlan.reason, 'service_unavailable')
  assert.equal(partialPhrasePlan.message, RATE_LIMITED_VOICE_MESSAGE)
  assert.equal(partialPhrasePlan.transcript, 'Paguei o mercado')
  assert.equal(partialPhrasePlan.inferredAmount, null)
  assert.equal(partialPhrasePlan.inferredOperation, 'expense')
  assert.equal(partialPhrasePlan.inferredCategory, 'survival')
  assert.deepEqual(partialPhrasePlan.missingFields, ['amount'])
})
