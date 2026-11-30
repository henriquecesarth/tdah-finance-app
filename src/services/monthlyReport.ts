import { supabase } from '../lib/supabase'
import { fetchFixedExpenses, getActiveUserId } from './financeService'
import { calculateFinancialSummary } from './financeEngine'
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
  const base = year && month ? new Date(year, month - 1, 1) : new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)
  const end = new Date(base.getFullYear(), base.getMonth() + 1, 1)
  return { start: base.toISOString(), end: end.toISOString(), label: base.toLocaleString('pt-BR', { month: 'long', year: 'numeric' }) }
}

export async function fetchMonthlyReport(profile: UserProfile, monthKey?: string): Promise<MonthlyReportData> {
  const { start, end, label } = rangeForMonth(monthKey)
  const [fixedExpenses, userId] = await Promise.all([fetchFixedExpenses(), getActiveUserId()])
  const summary = calculateFinancialSummary({ profile, fixedExpenses, freeCategorySpentThisMonth: 0 })
  const spending = { survival: 0, future: 0, free: 0 }
  let impulseSavings = 0

  if (supabase) {
    const [transactionsResult, impulsesResult] = await Promise.all([
      supabase.from('transactions').select('amount, category, type').eq('user_id', userId).is('voided_at', null).gte('created_at', start).lt('created_at', end),
      supabase.from('impulse_items').select('amount').eq('user_id', userId).eq('status', 'cancelled').gte('created_at', start).lt('created_at', end),
    ])
    for (const row of transactionsResult.data ?? []) {
      if (row.type === 'income') continue
      if (row.category === 'survival' || row.category === 'future' || row.category === 'free') spending[row.category] += Number(row.amount)
    }
    impulseSavings = (impulsesResult.data ?? []).reduce((sum, item) => sum + Number(item.amount), 0)
  } else {
    const transactions = JSON.parse(localStorage.getItem('tdah_local_transactions') ?? '[]') as Array<{ userId: string; amount: number; category: keyof typeof spending; type?: string; createdAt: string; voidedAt?: string | null }>
    const impulses = JSON.parse(localStorage.getItem('tdah_local_impulse_items') ?? '[]') as Array<{ userId: string; amount: number; status: string; createdAt?: string }>
    for (const row of transactions) if (row.userId === userId && !row.voidedAt && row.type !== 'income' && row.createdAt >= start && row.createdAt < end && row.category in spending) spending[row.category] += Number(row.amount)
    impulseSavings = impulses.filter((item) => item.userId === userId && item.status === 'cancelled' && item.createdAt && item.createdAt >= start && item.createdAt < end).reduce((sum, item) => sum + Number(item.amount), 0)
  }
  return { monthLabel: label, futureSaved: spending.future, titheAmount: profile.enableTithe ? summary.titheAmount : 0, impulseSavings, spending, limits: { survival: summary.totalFixedExpenses, future: summary.savingsGoalAmount, free: summary.monthlyFreeBudget } }
}

export async function generateMonthlyReflection(report: MonthlyReportData): Promise<string> {
  const fallback = `Você construiu seu mês passo a passo, e cada escolha consciente conta. Você guardou espaço para o que importa e pode ajustar o próximo ciclo no seu ritmo. Continue com gentileza: progresso não precisa ser perfeito. 🌿`
  if (!supabase) return fallback
  const { data, error } = await supabase.functions.invoke('monthly-reflection', { body: { report } })
  return !error && typeof data?.reflection === 'string' ? data.reflection : fallback
}
