import assert from 'node:assert/strict'
import test from 'node:test'

import {
  calculateMonthlyPanorama,
  describeFinancialEventPtBr,
  formatMonthKey,
  shiftMonthKey,
} from '../src/domain/financialPanorama.ts'

test('separa renda extra no mês sem dupla contagem de contas fixas pagas e explica a cota', () => {
  const panorama = calculateMonthlyPanorama({
    profile: {
      incomeType: 'fixed',
      monthlyIncome: 3000,
      hourlyRate: 15,
      workHoursPerMonth: 200,
      savingsGoalPercent: 10,
      enableTithe: false,
      initialFutureBalance: 500,
    },
    fixedExpenses: [
      { id: 'bill-1', title: 'Aluguel', amount: 1000, dueDay: 5, category: 'other' },
      { id: 'bill-2', title: 'Internet', amount: 100, dueDay: 20, category: 'serviço' },
    ],
    fixedExpensePayments: [
      {
        id: 'pay-1',
        fixedExpenseId: 'bill-1',
        monthKey: '2026-12',
        amount: 1000,
        paidAt: '2026-12-05T10:00:00.000Z',
      },
    ],
    monthTransactions: [
      {
        id: 'tx-income',
        amount: 500,
        description: 'Freela',
        category: 'extra_income',
        type: 'income',
        createdAt: '2026-12-03T12:00:00.000Z',
      },
      {
        id: 'tx-market',
        amount: 200,
        description: 'Mercado',
        category: 'survival',
        type: 'expense',
        createdAt: '2026-12-06T15:00:00.000Z',
      },
      {
        id: 'tx-free-1',
        amount: 100,
        description: 'iFood jantar',
        category: 'free',
        type: 'expense',
        createdAt: '2026-12-08T20:00:00.000Z',
      },
      {
        id: 'tx-free-today',
        amount: 50,
        description: 'Café',
        category: 'free',
        type: 'expense',
        createdAt: '2026-12-10T11:00:00.000Z',
      },
    ],
    allFutureContributions: [
      { amount: 200, createdAt: '2026-12-04T10:00:00.000Z' },
    ],
    pendingImpulseItems: [
      { amount: 300, status: 'pending' },
    ],
    monthKey: '2026-12',
    referenceDate: new Date(2026, 11, 10, 12, 0, 0),
  })

  // O que tenho: Renda 3000 + 500 = 3500; Meta Futuro 10% = 350; Fixas reservadas = 1100
  // Orçamento Livre = 3500 - 1100 - 350 = 2050; Gasto Livre = 150 -> Livre restante = 1900
  // Saídas efetivas = 1000 (Aluguel pago) + 200 (Mercado) + 150 (Livre) + 200 (Futuro) = 1550
  // Em mãos no mês = 3500 - 1550 = 1950
  // Reserva Futuro = 500 inicial + 200 aporte = 700; Total acompanhado = 1950 + 700 = 2650
  assert.equal(panorama.whatYouHave.baseIncome, 3000)
  assert.equal(panorama.whatYouHave.extraIncome, 500)
  assert.equal(panorama.whatYouHave.totalMonthIncome, 3500)
  assert.equal(panorama.whatYouHave.paidFixedBills, 1000)
  assert.equal(panorama.whatYouHave.pendingFixedBills, 100)
  assert.equal(panorama.whatYouHave.cashInHand, 1950)
  assert.equal(panorama.whatYouHave.futureReserveTotal, 700)
  assert.equal(panorama.whatYouHave.totalTrackedBalance, 2650)

  const formula = panorama.whatYouHave.quotaFormula
  assert.equal(formula.freeBudget, 2050)
  assert.equal(formula.freeSpentMonth, 150)
  assert.equal(formula.freeRemainingMonth, 1900)
  assert.equal(formula.daysRemaining, 22) // 31 - 10 + 1
  assert.equal(formula.dailyQuotaTotal, 86.36)
  assert.equal(formula.freeSpentToday, 50)
  assert.equal(formula.dailyQuotaAvailableToday, 36.36)

  // Como gastei
  assert.equal(panorama.howYouSpent.bySubcategory[0]?.subcategory, 'groceries')
  assert.equal(panorama.howYouSpent.bySubcategory[0]?.amount, 200)
  assert.equal(panorama.howYouSpent.averageDailyFreeSpend, 15) // 150 / 10 dias

  // O que vou ter
  assert.equal(panorama.whatYouWillHave.paidBillsCount, 1)
  assert.equal(panorama.whatYouWillHave.totalBillsCount, 2)
  assert.equal(panorama.whatYouWillHave.nextPendingBill?.id, 'bill-2')
  assert.equal(panorama.whatYouWillHave.nextPendingBill?.status, 'upcoming')
  assert.equal(panorama.whatYouWillHave.remainingFutureGoal, 150) // 350 - 200
  // Ritmo 15/dia x 21 dias restantes = 315; 2050 - (150 + 315) = 1585
  assert.equal(panorama.whatYouWillHave.projectedEndOfMonthFree, 1585)
  assert.equal(panorama.whatYouWillHave.projectedDepletionDay, null)
  assert.equal(panorama.whatYouWillHave.freeBalanceAfterQuarantine, 1600) // 1900 - 300
  assert.equal(panorama.whatYouWillHave.futureProjections.months3, 1750) // 700 + 350*3
  assert.equal(panorama.whatYouWillHave.futureProjections.months6, 2800) // 700 + 350*6
  assert.equal(panorama.whatYouWillHave.futureProjections.months12, 4900) // 700 + 350*12
})

test('detecta contas vencidas, vencendo hoje e dia previsto de esgotamento no ritmo atual', () => {
  const panorama = calculateMonthlyPanorama({
    profile: {
      incomeType: 'fixed',
      monthlyIncome: 1000,
      hourlyRate: 10,
      workHoursPerMonth: 100,
      savingsGoalPercent: 0,
      initialFutureBalance: 0,
    },
    fixedExpenses: [
      { id: 'b1', title: 'Luz', amount: 200, dueDay: 5 },
      { id: 'b2', title: 'Água', amount: 100, dueDay: 10 },
      { id: 'b3', title: 'Sem dia', amount: 100, dueDay: null },
    ],
    fixedExpensePayments: [],
    monthTransactions: [
      {
        id: 't1',
        amount: 500,
        description: 'Passeio',
        category: 'free',
        type: 'expense',
        createdAt: '2026-12-05T10:00:00.000Z',
      },
    ],
    allFutureContributions: [],
    pendingImpulseItems: [],
    monthKey: '2026-12',
    referenceDate: new Date(2026, 11, 10, 9, 0, 0),
  })

  // Livre budget = 1000 - 400 = 600; gasto 500 em 10 dias => 50/dia; restante = 100 => acaba em +2 dias (dia 12)
  assert.equal(panorama.whatYouWillHave.bills[0]?.status, 'overdue')
  assert.equal(panorama.whatYouWillHave.bills[1]?.status, 'due_today')
  assert.equal(panorama.whatYouWillHave.bills[2]?.status, 'no_due_day')
  assert.equal(panorama.whatYouWillHave.projectedDepletionDay, 12)
  assert.ok(panorama.whatYouWillHave.projectedEndOfMonthFree < 0)
})

test('helpers de mês e tradução de eventos funcionam corretamente', () => {
  assert.equal(formatMonthKey(new Date(2026, 0, 15)), '2026-01')
  assert.equal(shiftMonthKey('2026-01', -1), '2025-12')
  assert.equal(shiftMonthKey('2026-12', 1), '2027-01')
  const described = describeFinancialEventPtBr({
    eventType: 'fixed_bill_paid',
    metadata: { title: 'Internet' },
  })
  assert.equal(described.title, 'Conta paga: Internet')
  assert.equal(described.tone, 'positive')
})
