/**
 * useHomeData.ts — Home Screen Data Hook
 *
 * Fetches profile, fixed expenses, transactions, and impulse items.
 * Uses financeEngine to derive the financial summary and real bucket limits.
 *
 * Exposes `refetch` for instant UI updates.
 */

import { useState, useEffect, useCallback } from 'react'
import {
  fetchCalculatedSummary,
  fetchTransactions,
  fetchImpulseItems,
  fetchCustomBuckets,
  fetchFutureContributions,
} from '../services/financeService'
import { calculateMonthlyFutureSavedCents } from '../domain/bucketProgress'
import type {
  Bucket,
  DailyBudget,
  ImpulseItem,
  Transaction,
  UserProfile,
  FixedExpense,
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
  profile:            UserProfile
  fixedExpenses:      FixedExpense[]
  summary:            CalculatedFinancialSummary
  dailyBudget:        DailyBudget
  buckets:            Bucket[]
  recentTransactions: Transaction[]
  impulseItems:       ImpulseItem[]
  customBuckets:      CustomBucket[]
  needsOnboarding:    boolean
}

export interface UseHomeDataResult {
  data:      HomeData | null
  isLoading: boolean
  error:     string | null
  refetch:   () => Promise<void>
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
      // Parallel fetch for optimal performance
      const [
        { summary, profile, fixedExpenses, monthlySpending, dailyBudget: fetchedDailyBudget },
        recentTransactions,
        impulseItems,
        customBuckets,
        futureContributions,
      ] = await Promise.all([
        fetchCalculatedSummary(),
        fetchTransactions(),
        fetchImpulseItems(),
        fetchCustomBuckets(),
        fetchFutureContributions(),
      ])

      // Determine onboarding status
      const needsOnboarding = !profile || !profile.onboardingCompleted

      // ── Build dynamic Buckets derived from calculation engine ─────
      // Sobrevivência (Contas Fixas)
      const survivalLimit = summary.totalFixedExpenses
      const survivalSpent = monthlySpending.survival

      // Futuro (Meta de Reserva — para acúmulo, `spent` armazena o valor guardado no mês)
      const futureLimit = summary.savingsGoalAmount
      const futureSaved = fromCents(
        calculateMonthlyFutureSavedCents(futureContributions, toCents(monthlySpending.future)),
      )

      // Livre (Renda Livre Mensal)
      const freeLimit = summary.monthlyFreeBudget
      const freeSpent = monthlySpending.free

      const customByKey = new Map(customBuckets.filter((bucket) => bucket.keyName !== 'custom').map((bucket) => [bucket.keyName, bucket]))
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
          id: 'tithe', ...display('tithe'), limit: summary.titheAmount, spent: 0,
        }] : []),
        ...customBuckets.filter((bucket) => bucket.keyName === 'custom').map((bucket): Bucket => ({
          id: bucket.id, label: bucket.name, emoji: bucket.icon, colorClass: 'sage', progressColorClass: 'fill-sage', iconName: 'Heart',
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
        summary,
        dailyBudget,
        buckets,
        recentTransactions,
        impulseItems,
        customBuckets,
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

  return { data, isLoading, error, refetch: fetchData }
}
