/**
 * financeEngine.ts — Motor de Cálculo Financeiro do TDAH Finance
 *
 * Responsável por calcular:
 * 1. Renda Livre Mensal = Renda Mensal - Contas Fixas - Meta Reserva (Futuro)
 * 2. Gastos do Pote Livre no Mês
 * 3. Saldo Livre Restante no Mês
 * 4. Cota Diária Disponível = Saldo Livre Restante / Dias Restantes no Mês
 * 5. Custo em Horas de Trabalho de qualquer valor
 */

import type { FixedExpense, UserProfile, CalculatedFinancialSummary } from '../types/finance'
import {
  calculateBreathingRoomCents,
  calculateFinancialCore,
  fromCents,
  toCents,
} from '../domain/financialCore.ts'

// ─────────────────────────────────────────────────────────────
// Auxiliares de Data e Calendário
// ─────────────────────────────────────────────────────────────

/** Retorna a quantidade de dias totais no mês atual */
export function getDaysInCurrentMonth(date: Date = new Date()): number {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
}

/**
 * Retorna os dias restantes no mês corrente, INCLUINDO o dia de hoje.
 * Exemplo: Em 27 de Julho (mês de 31 dias), restam os dias 27, 28, 29, 30 e 31 = 5 dias.
 */
export function getDaysRemainingInMonth(date: Date = new Date()): number {
  const totalDays = getDaysInCurrentMonth(date)
  const currentDay = date.getDate()
  return Math.max(totalDays - currentDay + 1, 1)
}

/**
 * Indicates how far the user's current income covers their essential monthly costs.
 * `currentDay` is accepted so callers can keep the calculation tied to the current cycle.
 */
export function calculateBreathingDays(
  monthlyIncome: number,
  totalSurvivalExpenses: number,
  currentDay: number,
  daysInMonth: number,
) {
  void currentDay
  const result = calculateBreathingRoomCents({
    monthlyIncomeCents: toCents(monthlyIncome),
    survivalCents: toCents(totalSurvivalExpenses),
    daysInMonth,
  })
  return {
    status: result.status,
    hasFixedExpenses: result.hasFixedExpenses,
    isFullyCovered: result.isFullyCovered,
    coveredUntilDay: result.coveredUntilDay,
  }
}

// ─────────────────────────────────────────────────────────────
// Motor Principal de Cálculos
// ─────────────────────────────────────────────────────────────

interface CalculateSummaryParams {
  profile: UserProfile
  fixedExpenses: FixedExpense[]
  freeCategorySpentThisMonth: number
  extraIncomeThisMonth?: number
  referenceDate?: Date
}

/**
 * Executa todos os cálculos financeiros da Home em tempo real.
 */
export function calculateFinancialSummary({
  profile,
  fixedExpenses,
  freeCategorySpentThisMonth,
  extraIncomeThisMonth = 0,
  referenceDate = new Date(),
}: CalculateSummaryParams): CalculatedFinancialSummary {
  const core = calculateFinancialCore({
    incomeType: profile.incomeType,
    monthlyIncomeCents: toCents(profile.monthlyIncome),
    extraIncomeCents: toCents(extraIncomeThisMonth),
    hourlyRateCents: toCents(profile.hourlyRate),
    monthlyHours: profile.monthlyHours ?? profile.workHoursPerMonth,
    survivalExpensesCents: fixedExpenses.map((item) => toCents(item.amount)),
    futurePercentage: profile.savingsGoalPercent,
    titheEnabled: profile.enableTithe,
    tithePercentage: profile.tithePercentage,
    freeSpentCents: toCents(freeCategorySpentThisMonth),
    daysRemaining: getDaysRemainingInMonth(referenceDate),
  })

  return {
    baseMonthlyIncome: fromCents(core.baseMonthlyIncomeCents),
    extraIncomeThisMonth: fromCents(core.extraIncomeCents),
    monthlyIncome: fromCents(core.monthlyIncomeCents),
    totalFixedExpenses: fromCents(core.survivalCents),
    savingsGoalAmount: fromCents(core.futureCents),
    titheAmount: fromCents(core.titheCents),
    monthlyFreeBudget: fromCents(core.freeBudgetCents),
    totalFreeSpentThisMonth: fromCents(core.freeSpentCents),
    monthlyFreeRemaining: fromCents(core.freeBalanceCents),
    dailyQuotaAvailable: fromCents(core.dailyAllowanceCents),
    daysRemainingInMonth: core.daysRemaining,
    isDailyQuotaNegative: core.isFreeBalanceNegative,
    hourlyRate: fromCents(core.hourlyRateCents),
    incomeType: core.incomeType,
    monthlyHours: core.monthlyHours,
  }
}

// ─────────────────────────────────────────────────────────────
// Conversor de Horas de Trabalho
// ─────────────────────────────────────────────────────────────

/**
 * Converte qualquer valor em Reais para a quantidade equivalente de horas de trabalho.
 * Ex: R$ 100 com hora de R$ 25 -> 4 horas de trabalho.
 */
export function calculateHourCost(amount: number, hourlyRate: number): {
  hours: number
  formattedText: string
} {
  const amountCents = toCents(amount)
  const providedHourlyRateCents = toCents(hourlyRate)
  const safeHourlyRateCents = providedHourlyRateCents > 0n
    ? providedHourlyRateCents
    : toCents(25)
  const hours = Number(amountCents > 0n ? amountCents : 0n)
    / Number(safeHourlyRateCents)

  let formattedText = ''
  if (hours < 0.1) {
    formattedText = 'menos de 10 min de trabalho'
  } else if (hours < 1) {
    const mins = Math.round(hours * 60)
    formattedText = `${mins} min de trabalho`
  } else if (hours < 2) {
    formattedText = `${hours.toFixed(1)} hora de trabalho`
  } else {
    formattedText = `${hours.toFixed(1)} horas de trabalho`
  }

  return { hours, formattedText }
}
