/**
 * useHomeData.ts — Home Screen Data Hook
 *
 * Fetches profile, fixed expenses, monthly bill payments, transactions, and impulse items.
 * Uses financeEngine and financialPanorama to derive the financial summary,
 * real bucket limits, and full "what you have / how you spent / what you will have" metrics.
 */

import { useState, useEffect, useCallback } from 'react'
import {
  fetchCalculatedSummary,
  fetchTransactions,
  fetchTransactionsByMonth,
  fetchImpulseItems,
  fetchCustomBuckets,
  fetchFutureContributions,
  fetchFixedExpensePayments,
  markFixedExpensePaid,
  unmarkFixedExpensePaid,
} from '../services/financeService'
import { calculateMonthlyFutureSavedCents } from '../domain/bucketProgress'
import {
  calculateMonthlyPanorama,
  formatMonthKey,
  type MonthlyPanorama,
} from '../domain/financialPanorama'
import type {
  Bucket,
  DailyBudget,
  ImpulseItem,
  Transaction,
  UserProfile,
  FixedExpense,
  FixedExpensePayment,
  FutureContribution,
  CalculatedFinancialSummary,
  CustomBucket,
} from '../types/finance'
import {
  calculatePercentageAmount,
  fromCents,
  toCents,
} from '../domain/financialCore'

const BUCKET_METADATA: Record<string, Omit<Bucket, 'id' | 'spent' | 'limit'>> = {
  survival: {
    label: 'Sobrevivência',
    emoji: '🧡',
    colorClass: 'terra',
    progressColorClass: 'fill-terra',
    iconName: 'Home',
  },
  future: {
    label: 'Futuro',
    emoji: '💛',
    colorClass: 'gold',
    progressColorClass: 'fill-gold',
    iconName: 'TrendingUp',
  },
  free: {
    label: 'Livre',
    emoji: '🌸',
    colorClass: 'rose',
    progressColorClass: 'fill-rose',
    iconName: 'Sparkles',
  },
  tithe: {
    label: 'Dízimo', emoji: '🌿', colorClass: 'sage', progressColorClass: 'fill-sage', iconName: 'Heart',
  },
}

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export interface HomeData {
  profile:              UserProfile
  fixedExpenses:        FixedExpense[]
  fixedExpensePayments: FixedExpensePayment[]
  summary:              CalculatedFinancialSummary
  dailyBudget:          DailyBudget
  buckets:              Bucket[]
  recentTransactions:   Transaction[]
  monthTransactions:    Transaction[]
  futureContributions:  FutureContribution[]
  impulseItems:         ImpulseItem[]
  customBuckets:        CustomBucket[]
  currentMonthKey:      string
  panorama:             MonthlyPanorama
  needsOnboarding:      boolean
}

export interface UseHomeDataResult {
  data:                       HomeData | null
  isLoading:                  boolean
  error:                      string | null
  refetch:                    () => Promise<void>
  toggleFixedExpensePayment:  (
    expenseId: string,
    shouldPay: boolean,
    monthKey?: string,
  ) => Promise<{ success: boolean; error?: string }>
}

// ─────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────

export function useHomeData(): UseHomeDataResult {
  const [data, setData]           = useState<HomeData | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError]         = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    setIsLoading(true)
    setError(null)

    try {
      const currentMonthKey = formatMonthKey()

      const [
        { summary, profile, fixedExpenses, monthlySpending, dailyBudget: fetchedDailyBudget },
        recentTransactions,
        monthTransactions,
        fixedExpensePayments,
        impulseItems,
        customBuckets,
        futureContributions,
      ] = await Promise.all([
        fetchCalculatedSummary(),
        fetchTransactions(),
        fetchTransactionsByMonth(currentMonthKey),
        fetchFixedExpensePayments(currentMonthKey),
        fetchImpulseItems(),
        fetchCustomBuckets(),
        fetchFutureContributions(),
      ])

      const needsOnboarding = !profile || !profile.onboardingCompleted

      const panorama = calculateMonthlyPanorama({
        profile,
        fixedExpenses,
        fixedExpensePayments,
        monthTransactions,
        allFutureContributions: futureContributions,
        pendingImpulseItems: impulseItems,
        monthKey: currentMonthKey,
      })

      const survivalLimit = summary.totalFixedExpenses
      const survivalSpent = monthlySpending.survival

      const futureLimit = summary.savingsGoalAmount
      const futureSaved = fromCents(
        calculateMonthlyFutureSavedCents(futureContributions, toCents(monthlySpending.future)),
      )

      const freeLimit = summary.monthlyFreeBudget
      const freeSpent = monthlySpending.free

      const customByKey = new Map(
        customBuckets
          .filter((bucket) => bucket.keyName !== 'custom')
          .map((bucket) => [bucket.keyName, bucket]),
      )
      const display = (key: 'survival' | 'future' | 'free' | 'tithe') => ({
        ...BUCKET_METADATA[key],
        label: customByKey.get(key)?.name ?? BUCKET_METADATA[key].label,
        emoji: customByKey.get(key)?.icon ?? BUCKET_METADATA[key].emoji,
      })
      const buckets: Bucket[] = [
        {
          id: 'survival',
          ...display('survival'),
          limit: survivalLimit,
          spent: survivalSpent,
        },
        {
          id: 'future',
          ...display('future'),
          limit: futureLimit,
          spent: futureSaved,
        },
        {
          id: 'free',
          ...display('free'),
          limit: freeLimit,
          spent: freeSpent,
        },
        ...(profile.enableTithe ? [{
          id: 'tithe',
          ...display('tithe'),
          limit: summary.titheAmount,
          spent: 0,
        }] : []),
        ...customBuckets
          .filter((bucket) => bucket.keyName === 'custom')
          .map((bucket): Bucket => ({
            id: bucket.id,
            label: bucket.name,
            emoji: bucket.icon,
            colorClass: 'sage',
            progressColorClass: 'fill-sage',
            iconName: 'Heart',
            limit: fromCents(calculatePercentageAmount(
              toCents(summary.monthlyIncome),
              bucket.targetPercentage,
            )),
            spent: 0,
          })),
      ]

      const dailyBudget: DailyBudget = {
        total: summary.dailyQuotaAvailable,
        spent: fetchedDailyBudget?.spent ?? 0,
        available: fetchedDailyBudget?.available ?? summary.dailyQuotaAvailable,
        isNegative: summary.isDailyQuotaNegative,
        daysRemainingInMonth: summary.daysRemainingInMonth,
      }

      setData({
        profile,
        fixedExpenses,
        fixedExpensePayments,
        summary,
        dailyBudget,
        buckets,
        recentTransactions,
        monthTransactions,
        futureContributions,
        impulseItems,
        customBuckets,
        currentMonthKey,
        panorama,
        needsOnboarding,
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro ao carregar dados.'
      setError(message)
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchData()
  }, [fetchData])

  const toggleFixedExpensePayment = useCallback(async (
    expenseId: string,
    shouldPay: boolean,
    monthKey?: string,
  ) => {
    const targetMonth = monthKey ?? formatMonthKey()
    const res = shouldPay
      ? await markFixedExpensePaid(expenseId, targetMonth)
      : await unmarkFixedExpensePaid(expenseId, targetMonth)
    if (res.success) {
      await fetchData()
    }
    return res
  }, [fetchData])

  return {
    data,
    isLoading,
    error,
    refetch: fetchData,
    toggleFixedExpensePayment,
  }
}
