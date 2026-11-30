import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { withStructuredOperationLog } from '../src/services/structuredLogger.ts'

const migration = readFileSync(new URL(
  '../supabase/migrations/20260729000300_financial_traceability.sql',
  import.meta.url,
), 'utf8')
const financeService = readFileSync(new URL(
  '../src/services/financeService.ts',
  import.meta.url,
), 'utf8')
const databaseTest = readFileSync(new URL(
  '../supabase/tests/financial_traceability.test.sql',
  import.meta.url,
), 'utf8')

test('append-only event schema contains the complete traceability envelope', () => {
  for (const column of [
    'user_id',
    'event_type',
    'amount',
    'currency',
    'source_entity_type',
    'source_entity_id',
    'destination_entity_type',
    'destination_entity_id',
    'request_id',
    'occurred_at',
    'metadata',
    'corrects_event_id',
  ]) {
    assert.match(migration, new RegExp(`\\b${column}\\b`, 'i'), column)
  }
  assert.match(migration, /UNIQUE\s*\(\s*user_id\s*,\s*request_id\s*,\s*event_type\s*\)/i)
  assert.match(migration, /currency\s+TEXT\s+NOT NULL\s+DEFAULT\s+'BRL'/i)
  assert.match(migration, /jsonb_typeof\(metadata\)\s*=\s*'object'/i)
})

test('every required operation has an explicit financial event type', () => {
  for (const eventType of [
    'income_created',
    'expense_created',
    'future_contribution',
    'future_withdrawal',
    'quarantine_status_changed',
    'subscription_savings',
    'bucket_transfer',
    'operation_correction',
    'operation_reversal',
  ]) {
    assert.match(migration, new RegExp(`'${eventType}'`, 'i'), eventType)
  }
})

test('history rejects mutation and exposes no authenticated write grant', () => {
  assert.match(
    migration,
    /BEFORE\s+UPDATE\s+OR\s+DELETE\s+ON\s+public\.financial_events/i,
  )
  assert.match(
    migration,
    /Financial events are append-only; use a compensating event\./i,
  )
  assert.match(
    migration,
    /REVOKE ALL ON TABLE public\.financial_events FROM PUBLIC, anon, authenticated/i,
  )
  assert.match(
    migration,
    /GRANT SELECT ON TABLE public\.financial_events TO authenticated/i,
  )
  assert.doesNotMatch(
    migration,
    /GRANT\s+(?:INSERT|UPDATE|DELETE)[^;]*financial_events[^;]*authenticated/i,
  )
})

test('correction and reversal keep the original row and reference its event', () => {
  assert.match(migration, /ADD COLUMN voided_at TIMESTAMPTZ/i)
  assert.match(migration, /void_reason = 'corrected'/i)
  assert.match(migration, /void_reason = 'reversed'/i)
  assert.match(migration, /corrects_event_id\s*\)\s*VALUES/i)
  assert.match(migration, /v_corrected_event_id/i)
  assert.doesNotMatch(
    financeService.slice(
      financeService.indexOf('export async function updateTransaction'),
      financeService.indexOf('// Impulse items'),
    ),
    /\.from\(['"]transactions['"]\)\s*\.(?:update|delete)/,
  )
  assert.match(financeService, /'correct_transaction'/)
  assert.match(financeService, /'reverse_transaction'/)
})

test('database traceability test covers immutability, RLS and direct-write denial', () => {
  assert.match(databaseTest, /UPDATE public\.financial_events/i)
  assert.match(databaseTest, /DELETE FROM public\.financial_events/i)
  assert.match(databaseTest, /SQLSTATE '55000'/i)
  assert.match(databaseTest, /User A can read user B financial events/i)
  assert.match(databaseTest, /insufficient_privilege/i)
  assert.match(databaseTest, /ROLLBACK;/i)
})

test('structured operation logs contain only the approved fields', async () => {
  const entries: string[] = []
  const originalInfo = console.info
  console.info = (message?: unknown) => {
    entries.push(String(message))
  }
  try {
    const result = await withStructuredOperationLog(
      'request-12345678',
      'log_transaction',
      async () => ({
        ok: true,
        token: 'must-not-be-logged',
        secret: 'must-not-be-logged',
        rawAudio: 'must-not-be-logged',
        prompt: 'must-not-be-logged',
        financialPayload: { amount: 999 },
      }),
      () => ({ result: 'success', errorCode: null }),
    )
    assert.equal(result.ok, true)
  } finally {
    console.info = originalInfo
  }

  assert.equal(entries.length, 1)
  const log = JSON.parse(entries[0]) as Record<string, unknown>
  assert.deepEqual(
    Object.keys(log).sort(),
    ['durationMs', 'errorCode', 'operation', 'requestId', 'result'].sort(),
  )
  assert.equal(log.requestId, 'request-12345678')
  assert.equal(log.operation, 'log_transaction')
  assert.equal(log.result, 'success')
  assert.equal(log.errorCode, null)
})
