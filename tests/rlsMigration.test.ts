import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const migrationPath = new URL(
  '../supabase/migrations/20260729000100_financial_rls.sql',
  import.meta.url,
)
const databaseTestPath = new URL(
  '../supabase/tests/financial_rls.test.sql',
  import.meta.url,
)
const migration = readFileSync(migrationPath, 'utf8')
const databaseTest = readFileSync(databaseTestPath, 'utf8')

const tables = [
  'profiles',
  'transactions',
  'impulse_items',
  'fixed_expenses',
  'custom_buckets',
  'future_contributions',
] as const

const operations = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] as const

interface ParsedPolicy {
  name: string
  table: string
  operation: string
  body: string
}

function parsePolicies(sql: string): ParsedPolicy[] {
  const policyPattern =
    /CREATE POLICY\s+([a-z0-9_]+)\s+ON\s+public\.([a-z0-9_]+)\s+FOR\s+(SELECT|INSERT|UPDATE|DELETE)([\s\S]*?);/gi

  return [...sql.matchAll(policyPattern)].map((match) => ({
    name: match[1],
    table: match[2],
    operation: match[3].toUpperCase(),
    body: match[4],
  }))
}

test('migration creates one explicit policy per operation and financial table', () => {
  const policies = parsePolicies(migration)
  const executableSql = migration.replace(/--.*$/gm, '')

  assert.equal(policies.length, tables.length * operations.length)
  for (const table of tables) {
    const tablePolicies = policies.filter((policy) => policy.table === table)
    assert.deepEqual(
      tablePolicies.map((policy) => policy.operation).sort(),
      [...operations].sort(),
      `unexpected operation policies for ${table}`,
    )
  }
  assert.doesNotMatch(executableSql, /FOR\s+ALL/i)
})

test('every policy is authenticated and binds ownership to auth.uid()', () => {
  const policies = parsePolicies(migration)

  for (const policy of policies) {
    const ownerColumn = policy.table === 'profiles' ? 'id' : 'user_id'
    assert.match(policy.body, /TO\s+authenticated/i, policy.name)
    assert.match(
      policy.body,
      new RegExp(`\\(SELECT auth\\.uid\\(\\)\\)\\s*=\\s*${ownerColumn}`, 'i'),
      policy.name,
    )

    if (policy.operation === 'INSERT' || policy.operation === 'UPDATE') {
      assert.match(policy.body, /WITH\s+CHECK/i, policy.name)
    }
    if (policy.operation === 'SELECT' || policy.operation === 'UPDATE' || policy.operation === 'DELETE') {
      assert.match(policy.body, /USING/i, policy.name)
    }
  }

  assert.doesNotMatch(migration, /(?:USING|WITH\s+CHECK)\s*\(\s*true\s*\)/i)
})

test('migration removes anonymous DML privileges from every financial table', () => {
  for (const table of tables) {
    assert.match(
      migration,
      new RegExp(`REVOKE ALL ON TABLE public\\.${table} FROM PUBLIC, anon;`, 'i'),
    )
  }
})

test('database test covers two isolated identities and cross-user denials', () => {
  assert.match(databaseTest, /10000000-0000-0000-0000-000000000001/)
  assert.match(databaseTest, /10000000-0000-0000-0000-000000000002/)
  assert.match(databaseTest, /User A cannot read own rows/)
  assert.match(databaseTest, /User A can read user B rows/)
  assert.match(databaseTest, /User A updated user B rows/)
  assert.match(databaseTest, /User A inserted a transaction for user B/)
  assert.match(databaseTest, /User B cannot read own rows/)
  assert.match(databaseTest, /ROLLBACK;/)
})
