import assert from 'node:assert/strict'
import test from 'node:test'

import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.TEST_SUPABASE_URL
const publishableKey = process.env.TEST_SUPABASE_PUBLISHABLE_KEY
const userAJwt = process.env.TEST_USER_A_JWT
const userBJwt = process.env.TEST_USER_B_JWT
const hasIntegrationEnvironment = Boolean(
  supabaseUrl && publishableKey && userAJwt && userBJwt,
)

function clientFor(jwt: string) {
  return createClient(supabaseUrl!, publishableKey!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  })
}

function transactionPayload(description: string, amount = 10) {
  return {
    amount,
    description,
    category: 'free',
    type: 'expense',
    contribution_type: 'adhoc_deposit',
  }
}

test('financial command RPC is idempotent across retries and users', {
  skip: hasIntegrationEnvironment
    ? false
    : 'Configure TEST_SUPABASE_URL, publishable key and two user JWTs.',
}, async (context) => {
  const userA = clientFor(userAJwt!)
  const userB = clientFor(userBJwt!)
  const runId = crypto.randomUUID()
  const prefix = `idempotency-test-${runId}`

  const execute = (
    client: ReturnType<typeof clientFor>,
    key: string,
    description: string,
    amount = 10,
  ) => client.rpc('execute_financial_command', {
    p_idempotency_key: key,
    p_command_type: 'log_transaction',
    p_payload: transactionPayload(description, amount),
  })

  const countTransactions = async (
    client: ReturnType<typeof clientFor>,
    description: string,
  ) => {
    const { count, error } = await client
      .from('transactions')
      .select('id', { count: 'exact', head: true })
      .eq('description', description)
    assert.ifError(error)
    return count
  }

  try {
    await context.test('first request creates one record', async () => {
      const description = `${prefix}-first`
      const { data, error } = await execute(userA, `${runId}-first`, description)
      assert.ifError(error)
      assert.ok(data)
      assert.equal(await countTransactions(userA, description), 1)
    })

    await context.test('retry with the same key returns the same result without duplication', async () => {
      const description = `${prefix}-retry`
      const key = `${runId}-retry`
      const first = await execute(userA, key, description)
      const retry = await execute(userA, key, description)
      assert.ifError(first.error)
      assert.ifError(retry.error)
      assert.deepEqual(retry.data, first.data)
      assert.equal(await countTransactions(userA, description), 1)
    })

    await context.test('concurrent requests with the same key create one effect', async () => {
      const description = `${prefix}-concurrent`
      const key = `${runId}-concurrent`
      const results = await Promise.all(
        Array.from({ length: 8 }, () => execute(userA, key, description)),
      )
      for (const result of results) assert.ifError(result.error)
      for (const result of results.slice(1)) {
        assert.deepEqual(result.data, results[0].data)
      }
      assert.equal(await countTransactions(userA, description), 1)
    })

    await context.test('different keys create different records', async () => {
      const description = `${prefix}-different-keys`
      const [first, second] = await Promise.all([
        execute(userA, `${runId}-different-a`, description),
        execute(userA, `${runId}-different-b`, description),
      ])
      assert.ifError(first.error)
      assert.ifError(second.error)
      assert.notDeepEqual(first.data, second.data)
      assert.equal(await countTransactions(userA, description), 2)
    })

    await context.test('different users can reuse the same key', async () => {
      const description = `${prefix}-different-users`
      const key = `${runId}-shared`
      const [resultA, resultB] = await Promise.all([
        execute(userA, key, description),
        execute(userB, key, description),
      ])
      assert.ifError(resultA.error)
      assert.ifError(resultB.error)
      assert.notDeepEqual(resultA.data, resultB.data)
      assert.equal(await countTransactions(userA, description), 1)
      assert.equal(await countTransactions(userB, description), 1)
    })

    await context.test('validation failure does not complete or consume the receipt', async () => {
      const description = `${prefix}-validation`
      const key = `${runId}-validation`
      const invalid = await execute(userA, key, description, -1)
      assert.ok(invalid.error)

      const retry = await execute(userA, key, description, 15)
      assert.ifError(retry.error)
      assert.ok(retry.data)
      assert.equal(await countTransactions(userA, description), 1)
    })
  } finally {
    await Promise.all([
      userA.from('transactions').delete().like('description', `${prefix}%`),
      userB.from('transactions').delete().like('description', `${prefix}%`),
    ])
  }
})
