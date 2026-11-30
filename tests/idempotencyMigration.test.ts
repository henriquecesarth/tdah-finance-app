import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const migration = readFileSync(new URL(
  '../supabase/migrations/20260729000200_financial_command_idempotency.sql',
  import.meta.url,
), 'utf8')
const financeService = readFileSync(new URL(
  '../src/services/financeService.ts',
  import.meta.url,
), 'utf8')
const offlineSync = readFileSync(new URL(
  '../src/services/offlineSync.ts',
  import.meta.url,
), 'utf8')
const financeTypes = readFileSync(new URL(
  '../src/types/finance.ts',
  import.meta.url,
), 'utf8')

test('receipt uniqueness is enforced by user and idempotency key in PostgreSQL', () => {
  assert.match(
    migration,
    /UNIQUE\s*\(\s*user_id\s*,\s*idempotency_key\s*\)/i,
  )
  assert.match(migration, /REFERENCES\s+auth\.users\s*\(\s*id\s*\)/i)
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/i)
  assert.match(
    migration,
    /REVOKE ALL ON TABLE public\.financial_command_receipts FROM PUBLIC, anon, authenticated/i,
  )
})

test('RPC serializes concurrent claims and returns the committed receipt result', () => {
  assert.match(
    migration,
    /ON CONFLICT\s*\(\s*user_id\s*,\s*idempotency_key\s*\)\s*DO NOTHING/i,
  )
  assert.match(
    migration,
    /WHERE user_id = v_user_id\s+AND idempotency_key = p_idempotency_key/i,
  )
  assert.match(migration, /RETURN v_existing_result;/i)
  assert.match(migration, /SET result = v_result,\s+completed_at = now\(\)/i)
})

test('RPC binds the caller to auth.uid and executes with a fixed search path', () => {
  assert.match(migration, /v_user_id UUID := auth\.uid\(\)/i)
  assert.match(migration, /SECURITY DEFINER\s+SET search_path = ''/i)
  assert.match(
    migration,
    /GRANT EXECUTE\s+ON FUNCTION public\.execute_financial_command[\s\S]*TO authenticated/i,
  )
})

test('validation happens before a receipt is claimed and failures roll back atomically', () => {
  const executableSql = migration.replace(/--.*$/gm, '')
  const validationPosition = migration.indexOf('CASE p_command_type')
  const receiptPosition = migration.indexOf('INSERT INTO public.financial_command_receipts')
  const completionPosition = migration.indexOf('UPDATE public.financial_command_receipts')

  assert.ok(validationPosition >= 0)
  assert.ok(receiptPosition > validationPosition)
  assert.ok(completionPosition > receiptPosition)
  assert.doesNotMatch(executableSql, /\bCOMMIT\b/i)
})

test('all persistent monetary intents are routed through the transactional RPC', () => {
  for (const command of [
    'log_transaction',
    'impulse_quarantine',
    'future_contribution',
    'buy_impulse',
    'cancel_subscription',
  ]) {
    assert.match(migration, new RegExp(`WHEN '${command}'`, 'i'))
  }
  assert.match(offlineSync, /p_command_type: entry\.commandType/)
  assert.match(financeService, /enqueueOfflineFinancialCommand/)
  assert.match(financeService, /executeRemoteFinancialCommand\(\s*commandKey,\s*'future_contribution'/)
  assert.match(financeService, /executeRemoteFinancialCommand\(\s*commandKey,\s*'buy_impulse'/)
  assert.match(financeService, /executeRemoteFinancialCommand\(\s*commandKey,\s*'cancel_subscription'/)
  assert.match(financeTypes, /idempotencyKey\?: string/)
  assert.doesNotMatch(
    financeService.slice(
      financeService.indexOf('export async function addTransaction'),
      financeService.indexOf('export async function updateImpulseItemStatus'),
    ),
    /\.from\(['"](?:transactions|impulse_items|future_contributions)['"]\)\.insert/,
  )
})
