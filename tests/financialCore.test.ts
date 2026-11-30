import assert from 'node:assert/strict'
import test from 'node:test'

import {
  calculateFinancialCore,
  calculatePercentageAmount,
  simulatePurchaseImpact,
  toCents,
} from '../src/domain/financialCore.ts'

test('renda fixa sem dízimo distribui Sobrevivência e Futuro antes do Livre', () => {
  const result = calculateFinancialCore({
    incomeType: 'fixed',
    monthlyIncomeCents: toCents('5000'),
    survivalExpensesCents: [toCents('1200'), toCents('800')],
    futurePercentage: 10,
    freeSpentCents: toCents('300'),
    daysRemaining: 10,
  })

  assert.equal(result.monthlyIncomeCents, 500_000n)
  assert.equal(result.survivalCents, 200_000n)
  assert.equal(result.futureCents, 50_000n)
  assert.equal(result.titheCents, 0n)
  assert.equal(result.freeBudgetCents, 250_000n)
  assert.equal(result.freeBalanceCents, 220_000n)
  assert.equal(result.dailyAllowanceCents, 22_000n)
})

test('renda fixa com dízimo separa a contribuição antes do Pote Livre', () => {
  const result = calculateFinancialCore({
    incomeType: 'fixed',
    monthlyIncomeCents: toCents('5000'),
    survivalExpensesCents: [toCents('2000')],
    futurePercentage: 10,
    titheEnabled: true,
    tithePercentage: 10,
    daysRemaining: 10,
  })

  assert.equal(result.titheCents, 50_000n)
  assert.equal(result.futureCents, 50_000n)
  assert.equal(result.freeBudgetCents, 200_000n)
  assert.equal(result.dailyAllowanceCents, 20_000n)
})

test('renda variável por hora projeta a renda mensal pela carga informada', () => {
  const result = calculateFinancialCore({
    incomeType: 'variable_hourly',
    hourlyRateCents: toCents('50'),
    monthlyHours: 160,
    daysRemaining: 20,
  })

  assert.equal(result.monthlyIncomeCents, 800_000n)
  assert.equal(result.hourlyRateCents, 5_000n)
  assert.equal(result.monthlyHours, 160)
})

test('renda esporádica usa a estimativa mensal sem projetar pelo valor da hora', () => {
  const result = calculateFinancialCore({
    incomeType: 'sporadic',
    monthlyIncomeCents: toCents('3000'),
    hourlyRateCents: toCents('80'),
    monthlyHours: 20,
    daysRemaining: 10,
  })

  assert.equal(result.monthlyIncomeCents, 300_000n)
  assert.equal(result.hourlyRateCents, 8_000n)
})

test('último dia do mês recebe todo o saldo livre como Cota Diária', () => {
  const result = calculateFinancialCore({
    incomeType: 'fixed',
    monthlyIncomeCents: toCents('1000'),
    freeSpentCents: toCents('876.55'),
    daysRemaining: 1,
  })

  assert.equal(result.freeBalanceCents, 12_345n)
  assert.equal(result.dailyAllowanceCents, 12_345n)
  assert.equal(result.daysRemaining, 1)
})

test('saldo livre igual a zero produz Cota Diária zero sem marcar negativo', () => {
  const result = calculateFinancialCore({
    incomeType: 'fixed',
    monthlyIncomeCents: toCents('1000'),
    survivalExpensesCents: [toCents('1000')],
    daysRemaining: 5,
  })

  assert.equal(result.freeBalanceCents, 0n)
  assert.equal(result.dailyAllowanceCents, 0n)
  assert.equal(result.isFreeBalanceNegative, false)
})

test('compra maior que o saldo livre zera a nova cota e informa o excesso', () => {
  const result = simulatePurchaseImpact(
    toCents('250'),
    toCents('100'),
    2,
  )

  assert.equal(result.canAfford, false)
  assert.equal(result.remainingFreeCents, -5_000n)
  assert.equal(result.overflowCents, 5_000n)
  assert.equal(result.newDailyAllowanceCents, 0n)
  assert.equal(result.differencePerDayCents, 10_000n)
})

test('percentuais fora do intervalo são limitados entre zero e cem', () => {
  const result = calculateFinancialCore({
    incomeType: 'fixed',
    monthlyIncomeCents: toCents('1000'),
    futurePercentage: -5,
    titheEnabled: true,
    tithePercentage: 150,
    daysRemaining: 10,
  })

  assert.equal(result.futureCents, 0n)
  assert.equal(result.titheCents, 100_000n)
  assert.equal(result.freeBudgetCents, 0n)
})

test('valores negativos ou ausentes não criam renda, gastos ou dias inválidos', () => {
  const result = calculateFinancialCore({
    incomeType: 'variable_hourly',
    hourlyRateCents: toCents('-30'),
    monthlyHours: -10,
    survivalExpensesCents: [toCents('-100'), toCents('50')],
    freeSpentCents: toCents('-20'),
    daysRemaining: 0,
  })

  assert.equal(result.monthlyIncomeCents, 0n)
  assert.equal(result.hourlyRateCents, 2_500n)
  assert.equal(result.monthlyHours, 220)
  assert.equal(result.survivalCents, 5_000n)
  assert.equal(result.freeSpentCents, 0n)
  assert.equal(result.daysRemaining, 1)
  assert.equal(result.dailyAllowanceCents, 0n)
})

test('arredondamento monetário usa o centavo mais próximo com empate para fora de zero', () => {
  assert.equal(toCents('1.005'), 101n)
  assert.equal(calculatePercentageAmount(toCents('100.05'), 10), 1_001n)
})
