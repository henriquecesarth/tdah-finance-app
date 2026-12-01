import assert from 'node:assert/strict'
import test from 'node:test'

import {
  evaluateBucketProgress,
  calculateMonthlyFutureSavedCents,
} from '../src/domain/bucketProgress.ts'
import {
  calculateBreathingRoomCents,
  calculateProgressBasisPoints,
  toCents,
} from '../src/domain/financialCore.ts'
import { calculateBreathingDays } from '../src/services/financeEngine.ts'

test('calculateProgressBasisPoints calcula percentuais inteiros sem divisão por zero', () => {
  assert.equal(calculateProgressBasisPoints(0n, 0n), 0n)
  assert.equal(calculateProgressBasisPoints(5_000n, 0n), 0n)
  assert.equal(calculateProgressBasisPoints(5_000n, -100n), 0n)
  assert.equal(calculateProgressBasisPoints(-500n, 24_000n), 0n)
  assert.equal(calculateProgressBasisPoints(0n, 24_000n), 0n)
  assert.equal(calculateProgressBasisPoints(12_000n, 24_000n), 5_000n)
  assert.equal(calculateProgressBasisPoints(24_000n, 24_000n), 10_000n)
  assert.equal(calculateProgressBasisPoints(30_000n, 24_000n), 12_500n)
})

test('calculateBreathingRoomCents sem contas fixas retorna convite em vez de 100% pagas', () => {
  const zeroFixed = calculateBreathingRoomCents({
    monthlyIncomeCents: toCents('3500'),
    survivalCents: 0n,
    daysInMonth: 30,
  })

  assert.equal(zeroFixed.status, 'no_fixed_expenses')
  assert.equal(zeroFixed.hasFixedExpenses, false)
  assert.equal(zeroFixed.isFullyCovered, false)
  assert.equal(zeroFixed.coveredUntilDay, 0)

  const engineResult = calculateBreathingDays(3500, 0, 10, 30)
  assert.equal(engineResult.status, 'no_fixed_expenses')
  assert.equal(engineResult.hasFixedExpenses, false)
  assert.equal(engineResult.isFullyCovered, false)
  assert.equal(engineResult.coveredUntilDay, 0)
})

test('calculateBreathingRoomCents calcula cobertura total e parcial em centavos', () => {
  const full = calculateBreathingRoomCents({
    monthlyIncomeCents: toCents('3500'),
    survivalCents: toCents('1500'),
    daysInMonth: 30,
  })
  assert.equal(full.status, 'fully_covered')
  assert.equal(full.hasFixedExpenses, true)
  assert.equal(full.isFullyCovered, true)
  assert.equal(full.coveredUntilDay, 30)

  const partial = calculateBreathingRoomCents({
    monthlyIncomeCents: toCents('750'),
    survivalCents: toCents('1500'),
    daysInMonth: 30,
  })
  assert.equal(partial.status, 'partially_covered')
  assert.equal(partial.hasFixedExpenses, true)
  assert.equal(partial.isFullyCovered, false)
  assert.equal(partial.coveredUntilDay, 15)

  const enginePartial = calculateBreathingDays(750, 1500, 5, 30)
  assert.equal(enginePartial.status, 'partially_covered')
  assert.equal(enginePartial.hasFixedExpenses, true)
  assert.equal(enginePartial.isFullyCovered, false)
  assert.equal(enginePartial.coveredUntilDay, 15)
})

test('Pote Futuro (acúmulo) com R$ 0,00 de R$ 240,00 mostra 0% e nunca alerta de gasto', () => {
  const state = evaluateBucketProgress({
    id: 'future',
    currentCents: 0n,
    limitCents: toCents('240'),
  })

  assert.equal(state.mode, 'accumulation')
  assert.equal(state.isEmpty, false)
  assert.equal(state.isDanger, false)
  assert.equal(state.barPercent, 0)
  assert.equal(state.progressPercent, 0)
  assert.equal(state.primaryAmountCents, 0n)
  assert.equal(state.tone, 'neutral')
  assert.equal(state.statusText.toLowerCase().includes('utilizado'), false)
  assert.equal(state.statusText.toLowerCase().includes('cuidado'), false)
})

test('Pote Futuro (acúmulo) evolui positivamente até e além da meta sem alarme vermelho', () => {
  const half = evaluateBucketProgress({
    id: 'future',
    currentCents: toCents('120'),
    limitCents: toCents('240'),
  })
  assert.equal(half.mode, 'accumulation')
  assert.equal(half.barPercent, 50)
  assert.equal(half.progressPercent, 50)
  assert.equal(half.primaryAmountCents, toCents('120'))
  assert.equal(half.isDanger, false)
  assert.equal(half.tone, 'positive')

  const complete = evaluateBucketProgress({
    id: 'future',
    currentCents: toCents('240'),
    limitCents: toCents('240'),
  })
  assert.equal(complete.mode, 'accumulation')
  assert.equal(complete.barPercent, 100)
  assert.equal(complete.progressPercent, 100)
  assert.equal(complete.primaryAmountCents, toCents('240'))
  assert.equal(complete.isDanger, false)
  assert.equal(complete.tone, 'complete')
  assert.equal(complete.statusText.toLowerCase().includes('utilizado'), false)
  assert.equal(complete.statusText.toLowerCase().includes('cuidado'), false)

  const exceeded = evaluateBucketProgress({
    id: 'future',
    currentCents: toCents('300'),
    limitCents: toCents('240'),
  })
  assert.equal(exceeded.mode, 'accumulation')
  assert.equal(exceeded.barPercent, 100)
  assert.equal(exceeded.progressPercent, 125)
  assert.equal(exceeded.primaryAmountCents, toCents('300'))
  assert.equal(exceeded.isDanger, false)
  assert.equal(exceeded.tone, 'complete')
})

test('Potes com meta zero entram em estado vazio com convite e barra zerada', () => {
  const survivalZero = evaluateBucketProgress({
    id: 'survival',
    currentCents: 0n,
    limitCents: 0n,
  })
  assert.equal(survivalZero.isEmpty, true)
  assert.equal(survivalZero.barPercent, 0)
  assert.equal(survivalZero.progressPercent, 0)
  assert.equal(survivalZero.isDanger, false)
  assert.equal(survivalZero.tone, 'empty')
  assert.match(survivalZero.emptyInvite ?? '', /Cadastre suas contas fixas/i)

  const survivalSpentWithZeroLimit = evaluateBucketProgress({
    id: 'survival',
    currentCents: toCents('50'),
    limitCents: 0n,
  })
  assert.equal(survivalSpentWithZeroLimit.isEmpty, true)
  assert.equal(survivalSpentWithZeroLimit.barPercent, 0)
  assert.equal(survivalSpentWithZeroLimit.isDanger, false)
  assert.equal(survivalSpentWithZeroLimit.tone, 'empty')

  const futureZero = evaluateBucketProgress({
    id: 'future',
    currentCents: 0n,
    limitCents: 0n,
  })
  assert.equal(futureZero.isEmpty, true)
  assert.equal(futureZero.barPercent, 0)
  assert.equal(futureZero.isDanger, false)
  assert.equal(futureZero.tone, 'empty')
  assert.ok((futureZero.emptyInvite ?? '').length > 0)

  const freeZero = evaluateBucketProgress({
    id: 'free',
    currentCents: 0n,
    limitCents: 0n,
  })
  assert.equal(freeZero.isEmpty, true)
  assert.equal(freeZero.barPercent, 0)
  assert.equal(freeZero.isDanger, false)
  assert.equal(freeZero.tone, 'empty')
  assert.ok((freeZero.emptyInvite ?? '').length > 0)
})

test('Potes de gasto e dízimo preservam cálculo de restante, alerta acima de 85% e alocação', () => {
  const freeOk = evaluateBucketProgress({
    id: 'free',
    currentCents: toCents('50'),
    limitCents: toCents('200'),
  })
  assert.equal(freeOk.mode, 'spending')
  assert.equal(freeOk.isEmpty, false)
  assert.equal(freeOk.primaryAmountCents, toCents('150'))
  assert.equal(freeOk.barPercent, 25)
  assert.equal(freeOk.progressPercent, 25)
  assert.equal(freeOk.isDanger, false)
  assert.equal(freeOk.tone, 'neutral')

  const survivalDanger = evaluateBucketProgress({
    id: 'survival',
    currentCents: toCents('90'),
    limitCents: toCents('100'),
  })
  assert.equal(survivalDanger.mode, 'spending')
  assert.equal(survivalDanger.primaryAmountCents, toCents('10'))
  assert.equal(survivalDanger.barPercent, 90)
  assert.equal(survivalDanger.progressPercent, 90)
  assert.equal(survivalDanger.isDanger, true)
  assert.equal(survivalDanger.tone, 'danger')
  assert.equal(survivalDanger.statusText, '🍁 90% utilizado — cuidado!')

  const tithe = evaluateBucketProgress({
    id: 'tithe',
    currentCents: 0n,
    limitCents: toCents('350'),
  })
  assert.equal(tithe.mode, 'allocation')
  assert.equal(tithe.primaryAmountCents, toCents('350'))
  assert.equal(tithe.isDanger, false)
})

test('calculateMonthlyFutureSavedCents soma aportes líquidos do mês e usa fallback quando vazio', () => {
  const ref = new Date('2026-12-10T12:00:00Z')
  const contributions = [
    { amount: 100, createdAt: '2026-11-28T10:00:00Z' },
    { amount: 150, createdAt: '2026-12-02T10:00:00Z' },
    { amount: -30, createdAt: '2026-12-05T10:00:00Z' },
  ]
  assert.equal(calculateMonthlyFutureSavedCents(contributions, 9_900n, ref), toCents('120'))

  // Withdrawals bigger than deposits clamp to zero rather than negative saved amount
  const negativeNet = [
    { amount: 20, createdAt: '2026-12-02T10:00:00Z' },
    { amount: -50, createdAt: '2026-12-05T10:00:00Z' },
  ]
  assert.equal(calculateMonthlyFutureSavedCents(negativeNet, 9_900n, ref), 0n)

  // When there are no contributions in the reference month, fallback to monthlySpending.future
  const previousMonthOnly = [
    { amount: 200, createdAt: '2026-11-20T10:00:00Z' },
  ]
  assert.equal(calculateMonthlyFutureSavedCents(previousMonthOnly, 8_500n, ref), 8_500n)
})
