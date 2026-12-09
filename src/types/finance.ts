// ─────────────────────────────────────────────────────────────
// Enums & Unions
// ─────────────────────────────────────────────────────────────

import type { SpendingSubcategory } from '../domain/spendingSubcategory.ts'

export type BucketCategory = 'survival' | 'future' | 'free' | 'extra_income'

export type CustomBucketKey = 'survival' | 'future' | 'free' | 'tithe' | 'custom'

export type TransactionType = 'expense' | 'income'

/** The destination selected by the AI for a spoken financial entry. */
export type TransactionIntent = 'log_transaction' | 'impulse_quarantine' | 'ask_purchase_decision'

export type ImpulseStatus = 'pending' | 'bought' | 'cancelled'

export type IncomeType = 'fixed' | 'variable_hourly' | 'sporadic'
export type FutureContributionType =
  | 'monthly_quota'
  | 'adhoc_deposit'
  | 'month_end_savings'
  | 'withdrawal'

export type FinancialEventType =
  | 'income_created'
  | 'expense_created'
  | 'future_contribution'
  | 'future_withdrawal'
  | 'quarantine_status_changed'
  | 'subscription_savings'
  | 'bucket_transfer'
  | 'operation_correction'
  | 'operation_reversal'
  | 'fixed_bill_paid'

// ─────────────────────────────────────────────────────────────
// Core Entities
// ─────────────────────────────────────────────────────────────

/** User financial profile */
export interface UserProfile {
  id: string
  monthlyIncome: number
  hourlyRate: number
  workHoursPerMonth: number // Or monthlyHours (default 220)
  monthlyHours?: number
  savingsGoalPercent: number
  enableTithe?: boolean
  tithePercentage?: number
  initialFutureBalance?: number
  onboardingCompleted: boolean
  incomeType?: IncomeType
  theme?: string
  displayName?: string
  lastActiveMonth?: string
  updatedAt?: string
}

/** Recurring fixed expense (Pote Sobrevivência) */
export interface FixedExpense {
  id: string
  userId: string
  title: string
  amount: number
  dueDay: number | null
  category?: 'assinatura' | 'streaming' | 'serviço' | 'other'
  archived?: boolean
  createdAt?: string
}

export interface FixedExpensePayment {
  id: string
  userId: string
  fixedExpenseId: string
  monthKey: string
  amount: number
  paidAt: string
  voidedAt?: string | null
}

export interface FutureContribution {
  id: string
  userId: string
  amount: number
  type: FutureContributionType
  description: string
  createdAt: string
}

/** Represents a single financial transaction */
export interface Transaction {
  id: string
  userId: string
  amount: number
  description: string
  category: BucketCategory
  type?: TransactionType
  subcategory?: SpendingSubcategory | null
  createdAt: string // ISO 8601
  voidedAt?: string | null
  voidReason?: 'corrected' | 'reversed' | null
  replacementTransactionId?: string | null
}

/** Immutable explanation of a financial operation. */
export interface FinancialEvent {
  id: string
  userId: string
  eventType: FinancialEventType
  amount: number
  currency: string
  sourceEntityType: string | null
  sourceEntityId: string | null
  destinationEntityType: string | null
  destinationEntityId: string | null
  requestId: string
  occurredAt: string
  metadata: Record<string, unknown>
  correctsEventId: string | null
}

/**
 * Represents one of the three visual "buckets" the user allocates their money into.
 * - survival: bills, groceries, health
 * - future: savings, investments
 * - free: leisure, impulse purchases
 */
export interface Bucket {
  id: string
  label: string
  emoji: string
  /** Semantic accent name ('terra' | 'gold' | 'rose' | 'sage') — resolved
   *  to CSS variables via BucketCard's accentMap lookup. */
  colorClass: 'terra' | 'gold' | 'rose' | 'sage'
  progressColorClass: string  // Tailwind utility for progress bar fill
  spent: number               // Amount already spent this period
  limit: number               // Max budget for this period
  iconName: string            // Lucide icon name
}

/** User-managed presentation and target for a financial bucket. */
export interface CustomBucket {
  id: string
  userId: string
  name: string
  keyName: CustomBucketKey
  icon: string
  targetPercentage: number
  createdAt?: string
}

/** An item sitting in the 48-hour impulse quarantine queue */
export interface ImpulseItem {
  id: string
  userId: string
  title: string
  amount: number
  unlocksAt: string  // ISO 8601
  status: ImpulseStatus
}

// ─────────────────────────────────────────────────────────────
// View Models (aggregated data consumed by UI components)
// ─────────────────────────────────────────────────────────────

export interface DailyBudget {
  available: number            // R$ still available today
  total: number                // Total daily budget
  spent: number                // Already spent today
  isNegative?: boolean         // True if user overspent their monthly free budget
  daysRemainingInMonth?: number // Total days left in current month (including today)
}

/** Calculation summary produced by financeEngine */
export interface CalculatedFinancialSummary {
  baseMonthlyIncome?: number
  extraIncomeThisMonth?: number
  monthlyIncome: number
  totalFixedExpenses: number
  savingsGoalAmount: number
  titheAmount: number
  monthlyFreeBudget: number
  totalFreeSpentThisMonth: number
  monthlyFreeRemaining: number
  dailyQuotaAvailable: number
  daysRemainingInMonth: number
  isDailyQuotaNegative: boolean
  hourlyRate: number
  incomeType?: IncomeType
  monthlyHours?: number
}

/**
 * Data extracted by the Groq AI (openai/gpt-oss-20b) from a voice transcript.
 * Shape matches the system prompt defined in GEMINI.md exactly.
 */
export interface ParsedTransaction {
  /** Explicit AI routing contract. Older queued records may omit this field. */
  intent?: TransactionIntent
  type?: TransactionType
  amount: number
  description: string
  category: BucketCategory
  subcategory?: SpendingSubcategory | null
  /** True when user expresses desire to buy something — routes to 48h quarantine */
  is_impulse: boolean
  /** Optional duration selected by a decision flow; defaults to 48 hours. */
  quarantineHours?: number
  /** Generated once by the client and reused for retries of this intent. */
  idempotencyKey?: string
}
