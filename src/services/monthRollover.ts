import type { UserProfile } from '../types/finance'
import {
  fetchFixedExpenses,
  fetchTransactionsByMonth,
  updateUserProfile,
} from './financeService'
import { calculateFinancialSummary } from './financeEngine'
import { fromCents, sumMoney, toCents } from '../domain/financialCore'

export interface MonthRolloverResult {
  isNewMonth: boolean
  previousLeftover: number
  previousMonthLabel: string
}

function getCurrentMonthKey(): string {
  const d = new Date()
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  return `${yyyy}-${mm}`
}

function getPreviousMonthName(): string {
  const d = new Date()
  d.setMonth(d.getMonth() - 1)
  return d.toLocaleString('pt-BR', { month: 'long' })
}

export async function checkAndProcessMonthRollover(
  profile: UserProfile | null
): Promise<MonthRolloverResult> {
  const currentMonthKey = getCurrentMonthKey()

  if (!profile) {
    return { isNewMonth: false, previousLeftover: 0, previousMonthLabel: '' }
  }

  // 1. First time opening app / initializing lastActiveMonth
  if (!profile.lastActiveMonth) {
    await updateUserProfile({ lastActiveMonth: currentMonthKey })
    return { isNewMonth: false, previousLeftover: 0, previousMonthLabel: '' }
  }

  // 2. Same month — no rollover needed
  if (profile.lastActiveMonth === currentMonthKey) {
    return { isNewMonth: false, previousLeftover: 0, previousMonthLabel: '' }
  }

  // 3. New month detected! Calculate previous month's real leftover
  const [fixedExpenses, previousTransactions] = await Promise.all([
    fetchFixedExpenses(),
    fetchTransactionsByMonth(profile.lastActiveMonth),
  ])

  const freeSpentCents = sumMoney(
    previousTransactions
      .filter((txn) => !txn.voidedAt && txn.type !== 'income' && txn.category === 'free')
      .map((txn) => toCents(txn.amount)),
  )
  const extraIncomeCents = sumMoney(
    previousTransactions
      .filter((txn) => !txn.voidedAt && (txn.type === 'income' || txn.category === 'extra_income'))
      .map((txn) => toCents(txn.amount)),
  )

  const summary = calculateFinancialSummary({
    profile,
    fixedExpenses,
    freeCategorySpentThisMonth: fromCents(freeSpentCents),
    extraIncomeThisMonth: fromCents(extraIncomeCents),
  })

  const previousLeftover = Math.max(summary.monthlyFreeRemaining, 0)
  const previousMonthLabel = getPreviousMonthName()

  // Update profile with current month
  await updateUserProfile({ lastActiveMonth: currentMonthKey })

  return {
    isNewMonth: true,
    previousLeftover: Math.round(previousLeftover * 100) / 100,
    previousMonthLabel,
  }
}
