import { supabase } from '../lib/supabase'
import {
  fetchFixedExpenses,
  fetchFutureContributions,
  getActiveUserId,
} from './financeService'
import { calculateFinancialSummary } from './financeEngine'
import { calculateMonthlyFutureSavedCents } from '../domain/bucketProgress'
import { fromCents, sumMoney, toCents } from '../domain/financialCore'
import type { BucketCategory, UserProfile } from '../types/finance'

export interface MonthlyReportData {
  monthLabel: string
  futureSaved: number
  titheAmount: number
  impulseSavings: number
  spending: Pick<Record<BucketCategory, number>, 'survival' | 'future' | 'free'>
  limits: Pick<Record<BucketCategory, number>, 'survival' | 'future' | 'free'>
}

function rangeForMonth(monthKey?: string) {
  const [year, month] = (monthKey ?? '').split('-').map(Number)
  const base = year && month
    ? new Date(year, month - 1, 1)
    : new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)
  const end = new Date(base.getFullYear(), base.getMonth() + 1, 1)
  return {
    base,
    start: base.toISOString(),
    end: end.toISOString(),
    label: base.toLocaleString('pt-BR', { month: 'long', year: 'numeric' }),
  }
}

export async function fetchMonthlyReport(
  profile: UserProfile,
  monthKey?: string,
): Promise<MonthlyReportData> {
  const { base, start, end, label } = rangeForMonth(monthKey)
  const [fixedExpenses, futureContributions, userId] = await Promise.all([
    fetchFixedExpenses(),
    fetchFutureContributions(),
    getActiveUserId(),
  ])

  const survivalCentsList: bigint[] = []
  const futureCentsList: bigint[] = []
  const freeCentsList: bigint[] = []
  const extraIncomeCentsList: bigint[] = []
  const impulseSavingsCentsList: bigint[] = []

  if (supabase) {
    const [transactionsResult, impulsesResult] = await Promise.all([
      supabase
        .from('transactions')
        .select('amount, category, type')
        .eq('user_id', userId)
        .is('voided_at', null)
        .gte('created_at', start)
        .lt('created_at', end),
      supabase
        .from('impulse_items')
        .select('amount')
        .eq('user_id', userId)
        .eq('status', 'cancelled')
        .gte('created_at', start)
        .lt('created_at', end),
    ])

    for (const row of transactionsResult.data ?? []) {
      const amountCents = toCents(row.amount)
      if (row.type === 'income' || row.category === 'extra_income') {
        extraIncomeCentsList.push(amountCents)
        continue
      }
      if (row.category === 'survival') survivalCentsList.push(amountCents)
      else if (row.category === 'future') futureCentsList.push(amountCents)
      else if (row.category === 'free') freeCentsList.push(amountCents)
    }

    for (const item of impulsesResult.data ?? []) {
      impulseSavingsCentsList.push(toCents(item.amount))
    }
  } else {
    const transactions = JSON.parse(
      localStorage.getItem('tdah_local_transactions') ?? '[]',
    ) as Array<{
      userId: string
      amount: number
      category: BucketCategory
      type?: string
      createdAt: string
      voidedAt?: string | null
    }>
    const impulses = JSON.parse(
      localStorage.getItem('tdah_local_impulse_items') ?? '[]',
    ) as Array<{
      userId: string
      amount: number
      status: string
      createdAt?: string
    }>

    const startMs = new Date(start).getTime()
    const endMs = new Date(end).getTime()

    for (const row of transactions) {
      if (row.userId !== userId || row.voidedAt) continue
      const rowMs = new Date(row.createdAt).getTime()
      if (rowMs < startMs || rowMs >= endMs) continue
      const amountCents = toCents(row.amount)
      if (row.type === 'income' || row.category === 'extra_income') {
        extraIncomeCentsList.push(amountCents)
        continue
      }
      if (row.category === 'survival') survivalCentsList.push(amountCents)
      else if (row.category === 'future') futureCentsList.push(amountCents)
      else if (row.category === 'free') freeCentsList.push(amountCents)
    }

    for (const item of impulses) {
      if (item.userId !== userId || item.status !== 'cancelled' || !item.createdAt) continue
      const itemMs = new Date(item.createdAt).getTime()
      if (itemMs >= startMs && itemMs < endMs) {
        impulseSavingsCentsList.push(toCents(item.amount))
      }
    }
  }

  const survivalCents = sumMoney(survivalCentsList)
  const futureFallbackCents = sumMoney(futureCentsList)
  const freeCents = sumMoney(freeCentsList)
  const extraIncomeCents = sumMoney(extraIncomeCentsList)
  const impulseSavings = fromCents(sumMoney(impulseSavingsCentsList))
  const futureSaved = fromCents(
    calculateMonthlyFutureSavedCents(futureContributions, futureFallbackCents, base),
  )

  const summary = calculateFinancialSummary({
    profile,
    fixedExpenses,
    freeCategorySpentThisMonth: fromCents(freeCents),
    extraIncomeThisMonth: fromCents(extraIncomeCents),
  })

  return {
    monthLabel: label,
    futureSaved,
    titheAmount: profile.enableTithe ? summary.titheAmount : 0,
    impulseSavings,
    spending: {
      survival: fromCents(survivalCents),
      future: futureSaved,
      free: fromCents(freeCents),
    },
    limits: {
      survival: summary.totalFixedExpenses,
      future: summary.savingsGoalAmount,
      free: summary.monthlyFreeBudget,
    },
  }
}

export async function generateMonthlyReflection(report: MonthlyReportData): Promise<string> {
  const fallback = `Você construiu seu mês passo a passo, e cada escolha consciente conta. Você guardou espaço para o que importa e pode ajustar o próximo ciclo no seu ritmo. Continue com gentileza: progresso não precisa ser perfeito. 🌿`
  if (!supabase) return fallback
  const { data, error } = await supabase.functions.invoke('monthly-reflection', { body: { report } })
  return !error && typeof data?.reflection === 'string' ? data.reflection : fallback
}
