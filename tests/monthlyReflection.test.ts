import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createMonthlyReflectionHandler,
  DEFAULT_GROQ_MODEL,
  GROQ_MAX_TOKENS,
  GROQ_MODEL,
  GROQ_REASONING_EFFORT,
} from '../supabase/functions/monthly-reflection/handler.ts'

const report = {
  monthLabel: 'julho de 2026',
  futureSaved: 100,
  titheAmount: 0,
  impulseSavings: 50,
  spending: { survival: 500, future: 100, free: 200 },
  limits: { survival: 600, future: 100, free: 300 },
}

function request(): Request {
  return new Request('http://local/monthly-reflection', {
    method: 'POST',
    body: JSON.stringify({ report }),
  })
}

test('monthly-reflection mantém o contrato de sucesso com provedor mockado', async () => {
  let calls = 0
  const handler = createMonthlyReflectionHandler({
    getApiKey: () => 'test-only-key',
    fetchGroq: (async () => {
      calls += 1
      return Response.json({
        choices: [{ message: { content: 'Você avançou. Continue com calma. Seu ritmo importa.' } }],
      })
    }) as typeof fetch,
  })

  const response = await handler(request())

  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), {
    reflection: 'Você avançou. Continue com calma. Seu ritmo importa.',
  })
  assert.equal(calls, 1)
})

test('monthly-reflection trata secret ausente sem chamar o provedor', async () => {
  let calls = 0
  const handler = createMonthlyReflectionHandler({
    getApiKey: () => undefined,
    fetchGroq: (async () => {
      calls += 1
      throw new Error('não deveria chamar o provedor')
    }) as typeof fetch,
  })

  const response = await handler(request())
  const body = await response.json()

  assert.equal(response.status, 500)
  assert.deepEqual(body, {
    error: {
      code: 'provider_not_configured',
      message: 'O serviço de reflexão não está configurado.',
    },
  })
  assert.equal(calls, 0)
})

test('monthly-reflection não reflete secret, header ou corpo do provedor', async () => {
  const secret = 'gsk_monthly_secret_that_must_not_escape'
  const logs: unknown[][] = []
  const originalError = console.error
  const originalWarn = console.warn
  console.error = (...args: unknown[]) => { logs.push(args) }
  console.warn = (...args: unknown[]) => { logs.push(args) }

  const handler = createMonthlyReflectionHandler({
    getApiKey: () => secret,
    fetchGroq: (async () => new Response(
      JSON.stringify({ error: `Authorization: Bearer ${secret}` }),
      { status: 401 },
    )) as typeof fetch,
  })

  let response: Response
  try {
    response = await handler(request())
  } finally {
    console.error = originalError
    console.warn = originalWarn
  }
  const serialized = JSON.stringify({ body: await response.json(), logs })

  assert.equal(response.status, 502)
  assert.doesNotMatch(serialized, /gsk_|authorization|bearer/i)
  assert.deepEqual(logs, [])
})

test('monthly-reflection envia payload para openai/gpt-oss-20b e aceita override de modelo', async () => {
  assert.equal(DEFAULT_GROQ_MODEL, 'openai/gpt-oss-20b')
  assert.equal(GROQ_MODEL, 'openai/gpt-oss-20b')
  assert.equal(GROQ_REASONING_EFFORT, 'low')
  assert.equal(GROQ_MAX_TOKENS, 1024)

  const sentPayloads: Array<Record<string, unknown>> = []
  const captureFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    sentPayloads.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
    return Response.json({
      choices: [{ message: { content: 'Você cuidou do seu mês. Cada escolha conta. Siga no seu ritmo.' } }],
    })
  }) as typeof fetch

  const defaultHandler = createMonthlyReflectionHandler({
    getApiKey: () => 'test-only-key',
    fetchGroq: captureFetch,
  })
  const defaultResponse = await defaultHandler(request())
  assert.equal(defaultResponse.status, 200)
  assert.equal(sentPayloads[0]?.model, 'openai/gpt-oss-20b')
  assert.equal(sentPayloads[0]?.reasoning_effort, 'low')
  assert.equal(sentPayloads[0]?.max_tokens, 1024)
  assert.equal(sentPayloads[0]?.temperature, 0.7)

  const customHandler = createMonthlyReflectionHandler({
    getApiKey: () => 'test-only-key',
    getModel: () => 'custom-groq-model',
    fetchGroq: captureFetch,
  })
  const customResponse = await customHandler(request())
  assert.equal(customResponse.status, 200)
  assert.equal(sentPayloads[1]?.model, 'custom-groq-model')
})

test('monthly-reflection registra errorCode seguro em 400 model_decommissioned sem vazar segredos', async () => {
  const errorLogs: unknown[][] = []
  const originalError = console.error
  console.error = (...args: unknown[]) => { errorLogs.push(args) }

  const handler = createMonthlyReflectionHandler({
    getApiKey: () => 'gsk_monthly_secret_key',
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
    response = await handler(request())
  } finally {
    console.error = originalError
  }

  const body = await response.json() as Record<string, unknown>
  const serialized = JSON.stringify({ body, errorLogs })

  assert.equal(response.status, 502)
  assert.deepEqual(body, {
    error: {
      code: 'provider_unavailable',
      message: 'Não consegui gerar a reflexão agora. Tente novamente.',
    },
  })
  assert.deepEqual(errorLogs, [
    [JSON.stringify({ scope: 'monthly-reflection', status: 400, errorCode: 'model_decommissioned' })],
  ])
  assert.doesNotMatch(serialized, /gsk_|decommissioned\.|bearer/i)
})

test('monthly-reflection trata 429 da Groq com log seguro e status 429 rate_limited', async () => {
  const errorLogs: unknown[][] = []
  const originalError = console.error
  console.error = (...args: unknown[]) => { errorLogs.push(args) }

  const handler = createMonthlyReflectionHandler({
    getApiKey: () => 'gsk_monthly_rate_limit_key',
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
    response = await handler(request())
  } finally {
    console.error = originalError
  }

  const body = await response.json() as Record<string, unknown>
  const serialized = JSON.stringify({ body, errorLogs })

  assert.equal(response.status, 429)
  assert.deepEqual(body, {
    error: {
      code: 'rate_limited',
      message: 'A reflexão mensal está ocupada agora. Tente novamente em instantes.',
    },
  })
  assert.deepEqual(errorLogs, [
    [JSON.stringify({ scope: 'monthly-reflection', status: 429, errorCode: 'rate_limit_exceeded' })],
  ])
  assert.doesNotMatch(serialized, /gsk_|bearer/i)
})
