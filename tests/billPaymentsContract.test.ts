import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const migration = readFileSync(new URL(
  '../supabase/migrations/20261209000100_monthly_tracking_and_bill_payments.sql',
  import.meta.url,
), 'utf8')

test('migration cria fixed_expense_payments com RLS explícita e sem acesso anônimo', () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.fixed_expense_payments/i)
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/i)
  assert.match(
    migration,
    /REVOKE ALL ON TABLE public\.fixed_expense_payments FROM PUBLIC, anon, authenticated;/i,
  )
  assert.match(
    migration,
    /GRANT SELECT, DELETE ON TABLE public\.fixed_expense_payments TO authenticated;/i,
  )
  assert.match(migration, /CREATE POLICY fixed_expense_payments_select_own[\s\S]*FOR SELECT[\s\S]*TO authenticated/i)
  assert.match(migration, /CREATE POLICY fixed_expense_payments_delete_own[\s\S]*FOR DELETE[\s\S]*TO authenticated/i)
  assert.doesNotMatch(migration, /FOR\s+ALL[\s\S]*fixed_expense_payments/i)
  assert.match(migration, /WHERE voided_at IS NULL/i)
})

test('migration adiciona subcategory, corrige category check e roteia pay/unpay pela RPC idempotente', () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS subcategory TEXT/i)
  assert.match(migration, /category IN \('survival', 'future', 'free', 'extra_income'\)/i)
  assert.match(migration, /'pay_fixed_expense'/i)
  assert.match(migration, /'unpay_fixed_expense'/i)
  assert.match(migration, /'fixed_bill_paid'/i)
  assert.match(migration, /WHEN 'pay_fixed_expense' THEN/i)
  assert.match(migration, /WHEN 'unpay_fixed_expense' THEN/i)
  assert.match(migration, /v_user_id UUID := auth\.uid\(\)/i)
  assert.match(migration, /SECURITY DEFINER\s+SET search_path = ''/i)
  assert.doesNotMatch(
    migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION public.execute_financial_command')),
    /UPDATE public\.profiles\s+SET monthly_income/i,
  )
})
