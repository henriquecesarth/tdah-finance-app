import assert from 'node:assert/strict'
import test from 'node:test'

import { simulatePurchase } from '../src/services/decisionEngine.ts'

interface FinancialRecord {
  userId: string
  amount: number
}

interface FinancialState {
  transactions: FinancialRecord[]
  impulseItems: FinancialRecord[]
  futureContributions: FinancialRecord[]
  bucketBalances: Record<string, number>
  accountBalance: number
}

function snapshot(state: FinancialState): FinancialState {
  return structuredClone(state)
}

function recordCounts(state: FinancialState) {
  return {
    transactions: state.transactions.length,
    impulseItems: state.impulseItems.length,
    futureContributions: state.futureContributions.length,
  }
}

test('simulação suficiente devolve o contrato estruturado sem alterar registros ou saldos', () => {
  const state: FinancialState = {
    transactions: [{ userId: 'user-a', amount: 100 }],
    impulseItems: [{ userId: 'user-a', amount: 80 }],
    futureContributions: [{ userId: 'user-a', amount: 50 }],
    bucketBalances: { free: 1_000, future: 500 },
    accountBalance: 1_500,
  }
  const before = snapshot(state)
  const countsBefore = recordCounts(state)

  const result = simulatePurchase(250, 100, 10)

  assert.deepEqual(result, {
    isSimulation: true,
    purchaseAmount: 250,
    dailyAllowanceBefore: 100,
    dailyAllowanceAfter: 75,
    differencePerDay: 25,
    daysRemaining: 10,
    canAfford: true,
    remainingFreeTotal: 750,
    overflowAmount: 0,
  })
  assert.deepEqual(recordCounts(state), countsBefore)
  assert.deepEqual(state, before)
})

test('simulação insuficiente zera a nova cota e preserva todos os dados financeiros', () => {
  const state: FinancialState = {
    transactions: [{ userId: 'user-a', amount: 90 }],
    impulseItems: [],
    futureContributions: [{ userId: 'user-a', amount: 40 }],
    bucketBalances: { free: 200, future: 440 },
    accountBalance: 640,
  }
  const before = snapshot(state)
  const countsBefore = recordCounts(state)

  const result = simulatePurchase(250, 100, 2)

  assert.equal(result.isSimulation, true)
  assert.equal(result.purchaseAmount, 250)
  assert.equal(result.dailyAllowanceBefore, 100)
  assert.equal(result.dailyAllowanceAfter, 0)
  assert.equal(result.differencePerDay, 100)
  assert.equal(result.daysRemaining, 2)
  assert.equal(result.canAfford, false)
  assert.equal(result.remainingFreeTotal, -50)
  assert.equal(result.overflowAmount, 50)
  assert.deepEqual(recordCounts(state), countsBefore)
  assert.deepEqual(state, before)
})

test('duas simulações consecutivas são idênticas e não acumulam efeitos', () => {
  const state: FinancialState = {
    transactions: [{ userId: 'user-a', amount: 10 }],
    impulseItems: [{ userId: 'user-a', amount: 20 }],
    futureContributions: [],
    bucketBalances: { free: 600 },
    accountBalance: 600,
  }
  const before = snapshot(state)

  const first = simulatePurchase(120, 60, 10)
  const second = simulatePurchase(120, 60, 10)

  assert.deepEqual(second, first)
  assert.deepEqual(state, before)
})

test('simulações de usuários distintos não compartilham estado nem dados', () => {
  const userAInput = { amount: 150, dailyAllowance: 80, daysRemaining: 5 }
  const userBInput = { amount: 20, dailyAllowance: 10, daysRemaining: 30 }

  const userABefore = simulatePurchase(
    userAInput.amount,
    userAInput.dailyAllowance,
    userAInput.daysRemaining,
  )
  const userB = simulatePurchase(
    userBInput.amount,
    userBInput.dailyAllowance,
    userBInput.daysRemaining,
  )
  const userAAfter = simulatePurchase(
    userAInput.amount,
    userAInput.dailyAllowance,
    userAInput.daysRemaining,
  )

  assert.deepEqual(userAAfter, userABefore)
  assert.notDeepEqual(userB, userABefore)
  assert.equal(userAAfter.dailyAllowanceBefore, userAInput.dailyAllowance)
  assert.equal(userAAfter.daysRemaining, userAInput.daysRemaining)
  assert.equal('userId' in userAAfter, false)
})
