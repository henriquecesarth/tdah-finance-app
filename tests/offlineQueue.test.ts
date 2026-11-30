import assert from 'node:assert/strict'
import test from 'node:test'

import {
  MemoryOfflineQueueStore,
  OfflineCommandExecutionError,
  OfflineFinancialCommandQueue,
  type EnqueueFinancialCommandInput,
} from '../src/services/offlineQueue.ts'

const USER_A = '11111111-1111-4111-8111-111111111111'
const USER_B = '22222222-2222-4222-8222-222222222222'

function transactionInput(
  overrides: Partial<EnqueueFinancialCommandInput> = {},
): EnqueueFinancialCommandInput {
  return {
    userId: USER_A,
    commandType: 'log_transaction',
    payload: {
      amount: 42.5,
      description: 'Mercado',
      category: 'survival',
      type: 'expense',
      contribution_type: 'adhoc_deposit',
    },
    ...overrides,
  }
}

test('1. criação offline gera a chave antes de persistir e guarda apenas o payload permitido', async () => {
  const events: string[] = []
  class ObservedStore extends MemoryOfflineQueueStore {
    override async add(entry: Parameters<MemoryOfflineQueueStore['add']>[0]) {
      events.push(`persist:${entry.idempotencyKey}`)
      return super.add(entry)
    }
  }
  const store = new ObservedStore()
  const queue = new OfflineFinancialCommandQueue(store, {
    keyFactory: () => {
      events.push('generate')
      return 'offline-key-0001'
    },
    now: () => 1_000,
  })
  const input = transactionInput()
  input.payload = {
    ...input.payload,
    access_token: 'não-pode-persistir',
    rawAudio: new Uint8Array([1, 2, 3]),
  } as typeof input.payload

  const entry = await queue.enqueue(input)

  assert.equal(entry.idempotencyKey, 'offline-key-0001')
  assert.deepEqual(events, ['generate', 'persist:offline-key-0001'])
  assert.equal(entry.state, 'pending')
  assert.equal(entry.attemptCount, 0)
  assert.deepEqual(entry.payload, {
    amount: 42.5,
    description: 'Mercado',
    category: 'survival',
    type: 'expense',
    contribution_type: 'adhoc_deposit',
  })
})

test('2. fechamento e reabertura reutilizam o armazenamento durável', async () => {
  const durableStore = new MemoryOfflineQueueStore()
  const firstAppInstance = new OfflineFinancialCommandQueue(durableStore, {
    keyFactory: () => 'reopen-key-0001',
  })
  const created = await firstAppInstance.enqueue(transactionInput())

  const reopenedAppInstance = new OfflineFinancialCommandQueue(durableStore)
  const restored = await reopenedAppInstance.get(created.id)

  assert.equal(restored?.state, 'pending')
  assert.equal(restored?.idempotencyKey, created.idempotencyKey)
  assert.deepEqual(restored?.payload, created.payload)
})

test('3. retorno da conexão envia e arquiva somente após confirmação', async () => {
  const store = new MemoryOfflineQueueStore()
  const queue = new OfflineFinancialCommandQueue(store, {
    keyFactory: () => 'reconnect-key-01',
    ownerId: 'tab-a',
  })
  const created = await queue.enqueue(transactionInput())
  let calls = 0

  const processResult = await queue.process(USER_A, async () => {
    calls += 1
    return { kind: 'transaction', transactionId: 'transaction-1' }
  })
  const synced = await queue.get(created.id)

  assert.equal(calls, 1)
  assert.equal(processResult.syncedCount, 1)
  assert.equal(synced?.state, 'synced')
  assert.deepEqual(synced?.result, {
    kind: 'transaction',
    transactionId: 'transaction-1',
  })
})

test('4. retry após timeout preserva a chave e respeita o backoff', async () => {
  let now = 10_000
  const store = new MemoryOfflineQueueStore()
  const queue = new OfflineFinancialCommandQueue(store, {
    keyFactory: () => 'timeout-key-0001',
    ownerId: 'tab-timeout',
    now: () => now,
    requestTimeoutMs: 5,
    baseBackoffMs: 100,
  })
  const created = await queue.enqueue(transactionInput())
  const receivedKeys: string[] = []
  let attempt = 0
  const execute = async (entry: { idempotencyKey: string }) => {
    receivedKeys.push(entry.idempotencyKey)
    attempt += 1
    if (attempt === 1) return new Promise<never>(() => undefined)
    return { ok: true }
  }

  await queue.process(USER_A, execute)
  const afterTimeout = await queue.get(created.id)
  assert.equal(afterTimeout?.state, 'failed')
  assert.equal(afterTimeout?.failure?.kind, 'temporary')
  assert.equal(afterTimeout?.nextAttemptAt, 10_100)

  now = 10_099
  await queue.process(USER_A, execute)
  assert.equal(attempt, 1)

  now = 10_100
  await queue.process(USER_A, execute)
  assert.equal((await queue.get(created.id))?.state, 'synced')
  assert.deepEqual(receivedKeys, ['timeout-key-0001', 'timeout-key-0001'])
})

test('5. a mesma resposta recebida duas vezes não duplica o efeito nem o recibo local', async () => {
  let now = 20_000
  const store = new MemoryOfflineQueueStore()
  const queue = new OfflineFinancialCommandQueue(store, {
    keyFactory: () => 'duplicate-key-01',
    ownerId: 'tab-duplicate',
    now: () => now,
    requestTimeoutMs: 5,
    baseBackoffMs: 10,
  })
  const created = await queue.enqueue(transactionInput())
  const receipt = { kind: 'transaction', transactionId: 'server-id-1' }
  let serverEffects = 0
  let serverReceipt: typeof receipt | undefined

  await queue.process(USER_A, async () => {
    if (!serverReceipt) {
      serverEffects += 1
      serverReceipt = receipt
      return new Promise<never>(() => undefined)
    }
    return serverReceipt
  })

  now += 10
  await queue.process(USER_A, async () => serverReceipt)
  const afterRetry = await queue.get(created.id)
  const afterDuplicateAck = await store.markSynced(
    created.id,
    'resposta-atrasada',
    receipt,
    now + 1,
  )

  assert.equal(serverEffects, 1)
  assert.equal(afterRetry?.state, 'synced')
  assert.deepEqual(afterDuplicateAck, afterRetry)
})

test('6. erro permanente de validação fica failed e não entra em retry', async () => {
  let now = 30_000
  const store = new MemoryOfflineQueueStore()
  const queue = new OfflineFinancialCommandQueue(store, {
    keyFactory: () => 'validation-key-1',
    ownerId: 'tab-validation',
    now: () => now,
    baseBackoffMs: 10,
  })
  const created = await queue.enqueue(transactionInput())
  let calls = 0
  const execute = async () => {
    calls += 1
    throw new OfflineCommandExecutionError(
      'validation',
      'Confira a categoria.',
      '22023',
    )
  }

  await queue.process(USER_A, execute)
  now += 60_000
  await queue.process(USER_A, execute)
  const failed = await queue.get(created.id)

  assert.equal(calls, 1)
  assert.equal(failed?.state, 'failed')
  assert.equal(failed?.failure?.kind, 'validation')
  assert.equal(failed?.failure?.retryExhausted, false)
})

test('7. logout mantém itens pendentes isolados até a mesma conta retornar', async () => {
  const durableStore = new MemoryOfflineQueueStore()
  const beforeLogout = new OfflineFinancialCommandQueue(durableStore, {
    keyFactory: () => 'logout-key-00001',
    ownerId: 'tab-before-logout',
  })
  const created = await beforeLogout.enqueue(transactionInput())
  let calls = 0

  const signedInAsAnotherUser = new OfflineFinancialCommandQueue(durableStore, {
    ownerId: 'tab-user-b',
  })
  await signedInAsAnotherUser.process(USER_B, async () => {
    calls += 1
    return { ok: true }
  })

  assert.equal(calls, 0)
  assert.equal((await beforeLogout.get(created.id))?.state, 'pending')

  const sameUserReturned = new OfflineFinancialCommandQueue(durableStore, {
    ownerId: 'tab-user-a-returned',
  })
  await sameUserReturned.process(USER_A, async () => {
    calls += 1
    return { ok: true }
  })
  assert.equal(calls, 1)
  assert.equal((await sameUserReturned.get(created.id))?.state, 'synced')
})

test('8. duas abas disputam um lease atômico e só uma envia a entrada', async () => {
  const durableStore = new MemoryOfflineQueueStore()
  const tabA = new OfflineFinancialCommandQueue(durableStore, {
    keyFactory: () => 'two-tabs-key-001',
    ownerId: 'tab-a',
  })
  const tabB = new OfflineFinancialCommandQueue(durableStore, {
    ownerId: 'tab-b',
  })
  const created = await tabA.enqueue(transactionInput())
  let calls = 0
  let activeCalls = 0
  let maxActiveCalls = 0
  const execute = async () => {
    calls += 1
    activeCalls += 1
    maxActiveCalls = Math.max(maxActiveCalls, activeCalls)
    await new Promise((resolve) => setTimeout(resolve, 5))
    activeCalls -= 1
    return { ok: true }
  }

  await Promise.all([
    tabA.process(USER_A, execute),
    tabB.process(USER_A, execute),
  ])

  assert.equal(calls, 1)
  assert.equal(maxActiveCalls, 1)
  assert.equal((await tabA.get(created.id))?.state, 'synced')
})
