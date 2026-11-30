import assert from 'node:assert/strict'
import test from 'node:test'

import { createMonthlyReflectionHandler } from '../supabase/functions/monthly-reflection/handler.ts'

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
