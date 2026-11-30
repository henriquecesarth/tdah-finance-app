import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  AIServiceError,
  parseTransactionViaEdgeFunction,
  type EdgeFunctionInvoker,
} from '../src/services/aiEdgeClient.ts'

const parsedExpense = {
  intent: 'log_transaction',
  type: 'expense',
  amount: 50,
  description: 'Mercado',
  category: 'survival',
  is_impulse: false,
} as const

test('o serviço público está ligado ao invocador Supabase sem acesso ao provedor', async () => {
  const aiService = await readFile(
    new URL('../src/services/aiService.ts', import.meta.url),
    'utf8',
  )
  const compatibilityService = await readFile(
    new URL('../src/services/groq.ts', import.meta.url),
    'utf8',
  )
  const viteConfig = await readFile(
    new URL('../vite.config.ts', import.meta.url),
    'utf8',
  )
  const browserSources = `${aiService}\n${compatibilityService}\n${viteConfig}`
  const legacyPublicIdentifier = ['VITE', 'GROQ', 'API', 'KEY'].join('_')

  assert.match(aiService, /client\.functions\.invoke\(functionName, options\)/)
  assert.match(aiService, /parseTransactionViaEdgeFunction\(text, invoke\)/)
  assert.equal(browserSources.includes(legacyPublicIdentifier), false)
  assert.doesNotMatch(browserSources, /api\.groq\.com|authorization\s*:/i)
})

test('o frontend invoca somente a Edge Function parse-transaction', async () => {
  const calls: Array<{ name: string; body: unknown }> = []
  const invoke: EdgeFunctionInvoker = async (name, options) => {
    calls.push({ name, body: options.body })
    return { data: parsedExpense, error: null }
  }

  const result = await parseTransactionViaEdgeFunction(
    'Gastei 50 reais no mercado',
    invoke,
  )

  assert.deepEqual(result, parsedExpense)
  assert.deepEqual(calls, [{
    name: 'parse-transaction',
    body: { text: 'Gastei 50 reais no mercado' },
  }])
})

test('configuração ausente e erros da Edge Function são controlados', async () => {
  await assert.rejects(
    parseTransactionViaEdgeFunction('Gastei 50 reais no mercado', null),
    (error: unknown) =>
      error instanceof AIServiceError
      && error.code === 'edge_function_not_configured',
  )

  const invoke: EdgeFunctionInvoker = async () => ({
    data: null,
    error: {
      context: {
        json: async () => ({
          error: {
            code: 'provider_not_configured',
            message: 'mensagem remota não confiável',
          },
        }),
      },
    },
  })

  await assert.rejects(
    parseTransactionViaEdgeFunction('Gastei 50 reais no mercado', invoke),
    (error: unknown) =>
      error instanceof AIServiceError
      && error.code === 'provider_not_configured'
      && error.message === 'A interpretação por IA não está configurada. Tente novamente mais tarde.',
  )
})

test('falha da Edge Function não aciona fetch nem fallback direto', async () => {
  const originalFetch = globalThis.fetch
  let fetchCalls = 0
  let edgeCalls = 0
  globalThis.fetch = (async () => {
    fetchCalls += 1
    throw new Error('fetch direto não deveria ser chamado')
  }) as typeof fetch

  const invoke: EdgeFunctionInvoker = async () => {
    edgeCalls += 1
    throw new Error('Edge Function indisponível')
  }

  try {
    await assert.rejects(
      parseTransactionViaEdgeFunction('Gastei 50 reais no mercado', invoke),
      (error: unknown) =>
        error instanceof AIServiceError
        && error.code === 'edge_function_unavailable',
    )
  } finally {
    globalThis.fetch = originalFetch
  }

  assert.equal(edgeCalls, 1)
  assert.equal(fetchCalls, 0)
})

test('mensagens e logs não propagam secrets ou headers recebidos', async () => {
  const secret = 'gsk_test_secret_that_must_not_escape'
  const remoteMessage = `Authorization: Bearer ${secret}`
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

  const invoke: EdgeFunctionInvoker = async () => ({
    data: null,
    error: {
      context: {
        json: async () => ({
          error: {
            code: 'provider_unavailable',
            message: remoteMessage,
          },
        }),
      },
    },
  })

  let received: unknown
  try {
    await parseTransactionViaEdgeFunction(
      'Gastei 50 reais no mercado',
      invoke,
    )
  } catch (error) {
    received = error
  } finally {
    console.error = originalConsole.error
    console.info = originalConsole.info
    console.log = originalConsole.log
    console.warn = originalConsole.warn
  }

  assert.ok(received instanceof AIServiceError)
  assert.equal(received.code, 'provider_unavailable')
  assert.doesNotMatch(received.message, /gsk_|authorization|bearer/i)
  assert.deepEqual(logEntries, [])
})
