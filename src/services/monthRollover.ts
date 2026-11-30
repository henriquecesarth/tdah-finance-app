import type { UserProfile } from '../types/finance'
import { updateUserProfile } from './financeService'
import { calculateFinancialSummary } from './financeEngine'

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

  // 3. New month detected! Calculate previous month's summary
  const summary = calculateFinancialSummary({
    profile,
    fixedExpenses: [],
    freeCategorySpentThisMonth: 0, // Estimating leftover from base free budget
  })

  const previousLeftover = Math.max(summary.monthlyFreeBudget, 0)
  const previousMonthLabel = getPreviousMonthName()

  // Update profile with current month
  await updateUserProfile({ lastActiveMonth: currentMonthKey })

  return {
    isNewMonth: true,
    previousLeftover: Math.round(previousLeftover * 100) / 100,
    previousMonthLabel,
  }
}
