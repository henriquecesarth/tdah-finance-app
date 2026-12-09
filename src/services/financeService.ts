/**
 * financeService.ts — Supabase CRUD & Integration Service
 *
 * All functions degrade gracefully when Supabase is not configured,
 * returning mock data so development continues uninterrupted.
 */

import { supabase, type Database } from '../lib/supabase'
import type {
  BucketCategory,
  DailyBudget,
  FixedExpense,
  FixedExpensePayment,
  ImpulseItem,
  IncomeType,
  ParsedTransaction,
  Transaction,
  TransactionType,
  UserProfile,
  CalculatedFinancialSummary,
  CustomBucket,
  FutureContribution,
  FutureContributionType,
  FinancialEvent,
  FinancialEventType,
} from '../types/finance'
import { calculateFinancialSummary } from './financeEngine'
import { createIdempotencyKey } from './idempotency'
import {
  enqueueOfflineFinancialCommand,
  flushOfflineQueue,
  getOfflineQueueEntry,
} from './offlineSync'
import type {
  OfflineFinancialCommandPayload,
  OfflineFinancialCommandType,
} from './offlineQueue'
import { fromCents, toCents } from '../domain/financialCore'
import { isSpendingSubcategory, type SpendingSubcategory } from '../domain/spendingSubcategory'
import { getMonthRange } from '../domain/financialPanorama'
import { withStructuredOperationLog } from './structuredLogger'

// ─────────────────────────────────────────────────────────────
// Local persistence (used in demo mode or without Supabase)
// ─────────────────────────────────────────────────────────────

const LOCAL_PROFILE_KEY = 'tdah_local_profile'
const LOCAL_FIXED_EXPENSES_KEY = 'tdah_local_fixed_expenses'
const LOCAL_FIXED_EXPENSE_PAYMENTS_KEY = 'tdah_local_fixed_expense_payments'
const LOCAL_TRANSACTIONS_KEY = 'tdah_local_transactions'
const LOCAL_IMPULSE_ITEMS_KEY = 'tdah_local_impulse_items'
const LOCAL_CUSTOM_BUCKETS_KEY = 'tdah_local_custom_buckets'
const LOCAL_FUTURE_CONTRIBUTIONS_KEY = 'tdah_local_future_contributions'
const LOCAL_COMMAND_RECEIPTS_KEY = 'tdah_local_financial_command_receipts'
const LOCAL_FINANCIAL_EVENTS_KEY = 'tdah_local_financial_events'

type PersistentFinancialCommand =
  | 'log_transaction'
  | 'impulse_quarantine'
  | 'future_contribution'
  | 'future_withdrawal'
  | 'buy_impulse'
  | 'update_impulse_status'
  | 'cancel_subscription'
  | 'bucket_transfer'
  | 'correct_transaction'
  | 'reverse_transaction'
  | 'pay_fixed_expense'
  | 'unpay_fixed_expense'

interface LocalCommandReceipt<T = unknown> {
  userId: string
  idempotencyKey: string
  commandType: PersistentFinancialCommand
  payload: string
  result: T
}

function createLocalId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `local_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

function readLocal<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) as T[] : []
  } catch {
    return []
  }
}

function writeLocal<T>(key: string, data: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(data))
  } catch { /* Local persistence failures are returned by the calling operation. */ }
}

function readLocalProfile(userId: string): UserProfile | null {
  try {
    const raw = localStorage.getItem(LOCAL_PROFILE_KEY)
    const profile = raw ? JSON.parse(raw) as UserProfile : null
    return profile?.id === userId ? profile : null
  } catch {
    return null
  }
}

function writeLocalProfile(profile: UserProfile): void {
  try {
    localStorage.setItem(LOCAL_PROFILE_KEY, JSON.stringify(profile))
  } catch { /* Local persistence failures are returned by the calling operation. */ }
}

function mergeProfile(existing: UserProfile | null, userId: string, updates: Partial<UserProfile>): UserProfile {
  const workHours = updates.monthlyHours ?? updates.workHoursPerMonth ?? existing?.monthlyHours ?? existing?.workHoursPerMonth ?? 220
  return {
    id: userId,
    monthlyIncome: updates.monthlyIncome ?? existing?.monthlyIncome ?? 0,
    hourlyRate: updates.hourlyRate ?? existing?.hourlyRate ?? 0,
    workHoursPerMonth: workHours,
    monthlyHours: workHours,
    savingsGoalPercent: updates.savingsGoalPercent ?? existing?.savingsGoalPercent ?? 10,
    enableTithe: updates.enableTithe ?? existing?.enableTithe ?? false,
    tithePercentage: updates.tithePercentage ?? existing?.tithePercentage ?? 10,
    initialFutureBalance: updates.initialFutureBalance ?? existing?.initialFutureBalance ?? 0,
    onboardingCompleted: updates.onboardingCompleted ?? existing?.onboardingCompleted ?? false,
    incomeType: updates.incomeType ?? existing?.incomeType ?? 'fixed',
    theme: updates.theme ?? existing?.theme ?? 'cottagecore',
    displayName: updates.displayName ?? existing?.displayName ?? '',
    lastActiveMonth: updates.lastActiveMonth ?? existing?.lastActiveMonth,
    updatedAt: new Date().toISOString(),
  }
}

// ─────────────────────────────────────────────────────────────
// User ID Resolution (Supabase Auth vs Mock Fallback)
// ─────────────────────────────────────────────────────────────

export const PLACEHOLDER_USER_ID = '00000000-0000-0000-0000-000000000001'

export async function getActiveUserId(): Promise<string> {
  if (!supabase) return PLACEHOLDER_USER_ID
  try {
    const { data: sessionData } = await supabase.auth.getSession()
    if (sessionData.session?.user.id) return sessionData.session.user.id
    const { data } = await supabase.auth.getUser()
    return data.user?.id ?? PLACEHOLDER_USER_ID
  } catch {
    return PLACEHOLDER_USER_ID
  }
}

// ─────────────────────────────────────────────────────────────
// Date helpers
// ─────────────────────────────────────────────────────────────

function startOfToday(): string {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.toISOString()
}

function startOfTomorrow(): string {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + 1)
  return d.toISOString()
}

function startOfCurrentMonth(): string {
  const d = new Date()
  d.setDate(1)
  d.setHours(0, 0, 0, 0)
  return d.toISOString()
}

// ─────────────────────────────────────────────────────────────
// User Profile (Table: profiles)
// ─────────────────────────────────────────────────────────────

export async function fetchUserProfile(): Promise<UserProfile | null> {
  const userId = await getActiveUserId()
  if (!supabase) return readLocalProfile(userId)

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle()

  if (error) {
    return null
  }

  if (!data) return null

  return {
    id: data.id,
    monthlyIncome: Number(data.monthly_income),
    hourlyRate: Number(data.hourly_rate),
    workHoursPerMonth: Number(data.monthly_hours ?? data.work_hours_per_month ?? 220),
    monthlyHours: Number(data.monthly_hours ?? data.work_hours_per_month ?? 220),
    savingsGoalPercent: Number(data.savings_goal_percent),
    enableTithe: Boolean(data.enable_tithe),
    tithePercentage: Number(data.tithe_percentage ?? 10),
    initialFutureBalance: Number(data.initial_future_balance ?? 0),
    onboardingCompleted: Boolean(data.onboarding_completed),
    incomeType: (data.income_type as UserProfile['incomeType']) ?? 'fixed',
    theme: data.theme ?? 'cottagecore',
    displayName: data.display_name ?? '',
    lastActiveMonth: data.last_active_month ?? undefined,
    updatedAt: data.updated_at,
  }
}

export async function saveUserProfile(
  profileData: Partial<UserProfile>
): Promise<{ success: boolean; error?: string }> {
  if (!supabase) {
    const userId = await getActiveUserId()
    writeLocalProfile(mergeProfile(readLocalProfile(userId), userId, profileData))
    return { success: true }
  }
  const userId = await getActiveUserId()
  const existingProfile = await fetchUserProfile()

  const hours = profileData.monthlyHours ?? profileData.workHoursPerMonth ?? 220

  const payload: Database['public']['Tables']['profiles']['Insert'] = {
    id: userId,
    monthly_income: profileData.monthlyIncome ?? 0,
    hourly_rate: profileData.hourlyRate ?? 0,
    work_hours_per_month: hours,
    monthly_hours: hours,
    savings_goal_percent: profileData.savingsGoalPercent ?? 10,
    enable_tithe: profileData.enableTithe ?? existingProfile?.enableTithe ?? false,
    tithe_percentage: profileData.tithePercentage ?? existingProfile?.tithePercentage ?? 10,
    initial_future_balance: profileData.initialFutureBalance ?? existingProfile?.initialFutureBalance ?? 0,
    onboarding_completed: profileData.onboardingCompleted ?? true,
    income_type: profileData.incomeType ?? 'fixed',
    theme: profileData.theme ?? 'cottagecore',
    display_name: profileData.displayName ?? '',
    last_active_month: profileData.lastActiveMonth,
    updated_at: new Date().toISOString(),
  }

  const { error } = await supabase
    .from('profiles')
    .upsert(payload, { onConflict: 'id' })

  if (error) {
    return { success: false, error: error.message }
  }

  return { success: true }
}

export async function updateUserProfile(
  updates: Partial<UserProfile>
): Promise<{ success: boolean; error?: string }> {
  if (!supabase) {
    const userId = await getActiveUserId()
    writeLocalProfile(mergeProfile(readLocalProfile(userId), userId, updates))
    return { success: true }
  }
  const userId = await getActiveUserId()

  const payload: Database['public']['Tables']['profiles']['Update'] = {
    updated_at: new Date().toISOString(),
  }

  if (updates.monthlyIncome !== undefined) payload.monthly_income = updates.monthlyIncome
  if (updates.hourlyRate !== undefined) payload.hourly_rate = updates.hourlyRate
  if (updates.workHoursPerMonth !== undefined) {
    payload.work_hours_per_month = updates.workHoursPerMonth
    payload.monthly_hours = updates.workHoursPerMonth
  }
  if (updates.monthlyHours !== undefined) {
    payload.monthly_hours = updates.monthlyHours
    payload.work_hours_per_month = updates.monthlyHours
  }
  if (updates.savingsGoalPercent !== undefined) payload.savings_goal_percent = updates.savingsGoalPercent
  if (updates.enableTithe !== undefined) payload.enable_tithe = updates.enableTithe
  if (updates.tithePercentage !== undefined) payload.tithe_percentage = updates.tithePercentage
  if (updates.initialFutureBalance !== undefined) payload.initial_future_balance = updates.initialFutureBalance
  if (updates.onboardingCompleted !== undefined) payload.onboarding_completed = updates.onboardingCompleted
  if (updates.incomeType !== undefined) payload.income_type = updates.incomeType
  if (updates.theme !== undefined) payload.theme = updates.theme
  if (updates.displayName !== undefined) payload.display_name = updates.displayName
  if (updates.lastActiveMonth !== undefined) payload.last_active_month = updates.lastActiveMonth

  const { error } = await supabase
    .from('profiles')
    .update(payload)
    .eq('id', userId)

  if (error) {
    return { success: false, error: error.message }
  }

  return { success: true }
}

interface LocalFinancialEventInput {
  userId: string
  eventType: FinancialEventType
  amount: number
  sourceEntityType: string | null
  sourceEntityId?: string | null
  destinationEntityType: string | null
  destinationEntityId?: string | null
  requestId: string
  metadata?: Record<string, unknown>
  correctsEventId?: string | null
  occurredAt?: string
}

function appendLocalFinancialEvent(input: LocalFinancialEventInput): FinancialEvent {
  const event: FinancialEvent = {
    id: createLocalId(),
    userId: input.userId,
    eventType: input.eventType,
    amount: input.amount,
    currency: 'BRL',
    sourceEntityType: input.sourceEntityType,
    sourceEntityId: input.sourceEntityId ?? null,
    destinationEntityType: input.destinationEntityType,
    destinationEntityId: input.destinationEntityId ?? null,
    requestId: input.requestId,
    occurredAt: input.occurredAt ?? new Date().toISOString(),
    metadata: input.metadata ?? {},
    correctsEventId: input.correctsEventId ?? null,
  }
  writeLocal(LOCAL_FINANCIAL_EVENTS_KEY, [
    ...readLocal<FinancialEvent>(LOCAL_FINANCIAL_EVENTS_KEY),
    event,
  ])
  return event
}

function ensureLocalTransactionOriginEvent(transaction: Transaction): FinancialEvent {
  const events = readLocal<FinancialEvent>(LOCAL_FINANCIAL_EVENTS_KEY)
  const existing = events.find((event) => (
    event.userId === transaction.userId
    && event.destinationEntityType === 'transaction'
    && event.destinationEntityId === transaction.id
    && (event.eventType === 'income_created' || event.eventType === 'expense_created')
  ))
  if (existing) return existing
  const isIncome = transaction.type === 'income' || transaction.category === 'extra_income'
  return appendLocalFinancialEvent({
    userId: transaction.userId,
    eventType: isIncome ? 'income_created' : 'expense_created',
    amount: transaction.amount,
    sourceEntityType: isIncome ? 'external' : 'bucket',
    sourceEntityId: isIncome ? null : transaction.category,
    destinationEntityType: 'transaction',
    destinationEntityId: transaction.id,
    requestId: `backfill:${transaction.id}`.slice(0, 128),
    occurredAt: transaction.createdAt,
    metadata: {
      backfilled: true,
      category: transaction.category,
      transactionType: transaction.type ?? 'expense',
    },
  })
}

async function executeRemoteFinancialCommand(
  requestId: string,
  operation: PersistentFinancialCommand,
  payload: Database['public']['Functions']['execute_financial_command']['Args']['p_payload'],
) {
  const activeSupabase = supabase
  if (!activeSupabase) throw new Error('Supabase is not configured.')
  return withStructuredOperationLog(
    requestId,
    operation,
    async () => await activeSupabase.rpc(
      'execute_financial_command',
      {
        p_idempotency_key: requestId,
        p_command_type: operation,
        p_payload: payload,
      },
    ),
    (response) => ({
      result: response.error ? 'error' : 'success',
      errorCode: response.error?.code ?? null,
    }),
  )
}

function resolveIdempotencyKey(key?: string): string {
  const normalized = key?.trim()
  return normalized && normalized.length >= 8
    ? normalized
    : createIdempotencyKey()
}

function runLocalIdempotent<T>(
  userId: string,
  idempotencyKey: string,
  commandType: PersistentFinancialCommand,
  payload: unknown,
  execute: () => T,
): T {
  const receipts = readLocal<LocalCommandReceipt<T>>(LOCAL_COMMAND_RECEIPTS_KEY)
  const existing = receipts.find((receipt) => (
    receipt.userId === userId && receipt.idempotencyKey === idempotencyKey
  ))
  const serializedPayload = JSON.stringify(payload)

  if (existing) {
    if (existing.commandType !== commandType || existing.payload !== serializedPayload) {
      throw new Error('Esta chave de idempotência já foi usada por outro comando.')
    }
    return existing.result
  }

  const result = execute()
  writeLocal(LOCAL_COMMAND_RECEIPTS_KEY, [...receipts, {
    userId,
    idempotencyKey,
    commandType,
    payload: serializedPayload,
    result,
  }])
  return result
}

async function executeLocalFinancialCommand<T>(
  userId: string,
  requestId: string,
  operation: PersistentFinancialCommand,
  payload: unknown,
  action: () => T,
): Promise<T> {
  return withStructuredOperationLog(
    requestId,
    operation,
    async () => runLocalIdempotent(userId, requestId, operation, payload, action),
    () => ({ result: 'success', errorCode: null }),
  )
}

// ── Custom buckets ────────────────────────────────────────────────────────
function mapCustomBucket(row: Database['public']['Tables']['custom_buckets']['Row']): CustomBucket {
  return {
    id: row.id, userId: row.user_id, name: row.name, keyName: row.key_name,
    icon: row.icon, targetPercentage: Number(row.target_percentage), createdAt: row.created_at,
  }
}

export async function fetchCustomBuckets(): Promise<CustomBucket[]> {
  const userId = await getActiveUserId()
  if (!supabase) return readLocal<CustomBucket>(LOCAL_CUSTOM_BUCKETS_KEY).filter((bucket) => bucket.userId === userId)

  const { data, error } = await supabase
    .from('custom_buckets')
    .select('*')
    .eq('user_id', userId)
    .order('created_at')
  if (error) {
    return []
  }
  return (data ?? []).map(mapCustomBucket)
}

export async function saveCustomBucket(bucket: Omit<CustomBucket, 'id' | 'userId' | 'createdAt'> & { id?: string }): Promise<{ success: boolean; error?: string }> {
  const userId = await getActiveUserId()
  if (!supabase) {
    const existing = readLocal<CustomBucket>(LOCAL_CUSTOM_BUCKETS_KEY)
    const id = bucket.id ?? createLocalId()
    const next: CustomBucket = { id, userId, name: bucket.name.trim(), keyName: bucket.keyName, icon: bucket.icon || '🏺', targetPercentage: bucket.targetPercentage }
    writeLocal(LOCAL_CUSTOM_BUCKETS_KEY, [...existing.filter((item) => item.id !== id), next])
    return { success: true }
  }
  const { error } = await supabase.from('custom_buckets').upsert({
    ...(bucket.id ? { id: bucket.id } : {}), user_id: userId, name: bucket.name.trim(), key_name: bucket.keyName,
    icon: bucket.icon || '🏺', target_percentage: bucket.targetPercentage,
  })
  if (error) return { success: false, error: error.message }
  return { success: true }
}

export async function deleteCustomBucket(id: string): Promise<{ success: boolean; error?: string }> {
  const userId = await getActiveUserId()
  if (!supabase) {
    writeLocal(LOCAL_CUSTOM_BUCKETS_KEY, readLocal<CustomBucket>(LOCAL_CUSTOM_BUCKETS_KEY).filter((bucket) => bucket.id !== id || bucket.userId !== userId))
    return { success: true }
  }
  const { error } = await supabase.from('custom_buckets').delete().eq('id', id).eq('user_id', userId)
  return error ? { success: false, error: error.message } : { success: true }
}

// ─────────────────────────────────────────────────────────────
// Fixed Expenses (Pote Sobrevivência)
// ─────────────────────────────────────────────────────────────

export async function fetchFixedExpenses(): Promise<FixedExpense[]> {
  const userId = await getActiveUserId()
  if (!supabase) return readLocal<FixedExpense>(LOCAL_FIXED_EXPENSES_KEY).filter((expense) => expense.userId === userId && !expense.archived)

  const { data, error } = await supabase
    .from('fixed_expenses')
    .select('*')
    .eq('user_id', userId)
    .eq('archived', false)
    .order('created_at', { ascending: true })

  if (error) {
    return []
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    userId: row.user_id,
    title: row.title,
    amount: Number(row.amount),
    dueDay: row.due_day,
    category: row.category,
    archived: row.archived,
    createdAt: row.created_at,
  }))
}

export async function saveFixedExpenses(
  expenses: Array<{ title: string; amount: number; dueDay?: number | null }>
): Promise<{ success: boolean; error?: string }> {
  if (!supabase) {
    const userId = await getActiveUserId()
    writeLocal(LOCAL_FIXED_EXPENSES_KEY, expenses.map((expense) => ({
      id: createLocalId(), userId, title: expense.title.trim(), amount: expense.amount,
      dueDay: expense.dueDay ?? null, createdAt: new Date().toISOString(),
    })))
    return { success: true }
  }
  const userId = await getActiveUserId()

  await supabase.from('fixed_expenses').delete().eq('user_id', userId)

  if (expenses.length === 0) return { success: true }

  const rows = expenses.map((exp) => ({
    user_id: userId,
    title: exp.title.trim(),
    amount: exp.amount,
    due_day: exp.dueDay ?? null,
  }))

  const { error } = await supabase.from('fixed_expenses').insert(rows)

  if (error) {
    return { success: false, error: error.message }
  }

  return { success: true }
}

export async function addFixedExpense(
  title: string,
  amount: number,
  dueDay?: number | null,
  category: FixedExpense['category'] = 'other',
): Promise<{ success: boolean; error?: string }> {
  if (!supabase) {
    const userId = await getActiveUserId()
    const expenses = await fetchFixedExpenses()
    writeLocal(LOCAL_FIXED_EXPENSES_KEY, [...expenses, {
      id: createLocalId(), userId, title: title.trim(), amount,
      dueDay: dueDay ?? null, createdAt: new Date().toISOString(),
      category, archived: false,
    }])
    return { success: true }
  }
  const userId = await getActiveUserId()

  const { error } = await supabase.from('fixed_expenses').insert({
    user_id: userId,
    title: title.trim(),
    amount,
    due_day: dueDay ?? null,
    category,
    archived: false,
  })

  if (error) {
    return { success: false, error: error.message }
  }

  return { success: true }
}

export async function fetchSubscriptionExpenses(): Promise<FixedExpense[]> {
  const subscriptions = new Set(['assinatura', 'streaming', 'serviço'])
  return (await fetchFixedExpenses()).filter((expense) => subscriptions.has(expense.category ?? 'other'))
}

export async function cancelSubscriptionAndSave(
  expense: FixedExpense,
  idempotencyKey?: string,
): Promise<{ success: boolean; error?: string }> {
  const userId = await getActiveUserId()
  const commandKey = resolveIdempotencyKey(idempotencyKey)
  const payload = { expense_id: expense.id }

  if (!supabase) {
    try {
      return await executeLocalFinancialCommand(userId, commandKey, 'cancel_subscription', payload, () => {
        const expenses = readLocal<FixedExpense>(LOCAL_FIXED_EXPENSES_KEY)
        const current = expenses.find((item) => item.id === expense.id && item.userId === userId)
        if (!current || current.archived) {
          throw new Error('Assinatura não encontrada ou já arquivada.')
        }

        const description = `Economia de assinatura: ${current.title}`
        const createdAt = new Date().toISOString()
        const transactionId = createLocalId()
        writeLocal(LOCAL_FIXED_EXPENSES_KEY, expenses.map((item) => (
          item.id === current.id ? { ...item, archived: true } : item
        )))
        writeLocal(LOCAL_TRANSACTIONS_KEY, [...readLocal<Transaction>(LOCAL_TRANSACTIONS_KEY), {
          id: transactionId,
          userId,
          amount: current.amount,
          description,
          category: 'future',
          type: 'expense',
          createdAt,
        }])
        const contributionId = createLocalId()
        writeLocal(LOCAL_FUTURE_CONTRIBUTIONS_KEY, [
          ...readLocal<FutureContribution>(LOCAL_FUTURE_CONTRIBUTIONS_KEY),
          {
            id: contributionId,
            userId,
            amount: current.amount,
            type: 'adhoc_deposit',
            description,
            createdAt,
          },
        ])
        appendLocalFinancialEvent({
          userId,
          eventType: 'subscription_savings',
          amount: current.amount,
          sourceEntityType: 'fixed_expense',
          sourceEntityId: current.id,
          destinationEntityType: 'future_contribution',
          destinationEntityId: contributionId,
          requestId: commandKey,
          metadata: { archived: true },
        })
        appendLocalFinancialEvent({
          userId,
          eventType: 'future_contribution',
          amount: current.amount,
          sourceEntityType: 'fixed_expense',
          sourceEntityId: current.id,
          destinationEntityType: 'future_contribution',
          destinationEntityId: contributionId,
          requestId: commandKey,
          metadata: { contributionType: 'adhoc_deposit' },
        })
        appendLocalFinancialEvent({
          userId,
          eventType: 'expense_created',
          amount: current.amount,
          sourceEntityType: 'fixed_expense',
          sourceEntityId: current.id,
          destinationEntityType: 'transaction',
          destinationEntityId: transactionId,
          requestId: commandKey,
          metadata: { category: 'future', transactionType: 'expense' },
        })
        return { success: true }
      })
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Erro ao cancelar assinatura.' }
    }
  }

  const { error } = await executeRemoteFinancialCommand(
    commandKey,
    'cancel_subscription',
    payload,
  )
  return error ? { success: false, error: error.message } : { success: true }
}

export async function deleteFixedExpense(
  id: string
): Promise<{ success: boolean; error?: string }> {
  if (!supabase) {
    const userId = await getActiveUserId()
    writeLocal(LOCAL_FIXED_EXPENSES_KEY, (await fetchFixedExpenses()).filter((expense) => expense.id !== id && expense.userId === userId))
    return { success: true }
  }
  const userId = await getActiveUserId()

  const { error } = await supabase
    .from('fixed_expenses')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)

  if (error) {
    return { success: false, error: error.message }
  }

  return { success: true }
}

// ─────────────────────────────────────────────────────────────
// Daily Budget & Balance
// ─────────────────────────────────────────────────────────────

export async function fetchDailyBudget(
  summary: CalculatedFinancialSummary
): Promise<DailyBudget> {
  let spentToday = 0

  if (supabase) {
    const userId = await getActiveUserId()
    const { data } = await supabase
      .from('transactions')
      .select('amount, type, category')
      .eq('user_id', userId)
      .eq('category', 'free')
      .is('voided_at', null)
      .gte('created_at', startOfToday())
      .lt('created_at', startOfTomorrow())

    spentToday = (data ?? [])
      .filter((row) => row.type !== 'income' && row.category !== 'extra_income')
      .reduce((sum, row) => sum + Number(row.amount), 0)
  } else {
    const userId = await getActiveUserId()
    spentToday = readLocal<Transaction>(LOCAL_TRANSACTIONS_KEY)
      .filter((transaction) => transaction.userId === userId && transaction.category === 'free' && transaction.type !== 'income' && new Date(transaction.createdAt) >= new Date(startOfToday()) && new Date(transaction.createdAt) < new Date(startOfTomorrow()))
      .reduce((sum, transaction) => sum + transaction.amount, 0)
  }

  const total = summary.dailyQuotaAvailable
  const available = Math.max(total - spentToday, 0)

  return {
    total: Math.round(total * 100) / 100,
    spent: Math.round(spentToday * 100) / 100,
    available: Math.round(available * 100) / 100,
    isNegative: summary.isDailyQuotaNegative,
    daysRemainingInMonth: summary.daysRemainingInMonth,
  }
}

// ─────────────────────────────────────────────────────────────
// Onboarding Atomic Save
// ─────────────────────────────────────────────────────────────

export async function completeOnboarding(data: {
  displayName?: string
  incomeType?: IncomeType
  monthlyIncome: number
  hourlyRate: number
  workHoursPerMonth: number
  monthlyHours?: number
  savingsGoalPercent: number
  enableTithe?: boolean
  tithePercentage?: number
  fixedExpenses: Array<{ title: string; amount: number; dueDay?: number | null }>
}): Promise<{ success: boolean; error?: string }> {
  const profileRes = await saveUserProfile({
    displayName: data.displayName ?? '',
    incomeType: data.incomeType ?? 'fixed',
    monthlyIncome: data.monthlyIncome,
    hourlyRate: data.hourlyRate,
    workHoursPerMonth: data.monthlyHours ?? data.workHoursPerMonth ?? 220,
    monthlyHours: data.monthlyHours ?? data.workHoursPerMonth ?? 220,
    savingsGoalPercent: data.savingsGoalPercent,
    enableTithe: data.enableTithe ?? false,
    tithePercentage: data.tithePercentage ?? 10,
    onboardingCompleted: true,
  })

  if (!profileRes.success) return profileRes

  const fixedRes = await saveFixedExpenses(data.fixedExpenses)
  if (!fixedRes.success) return fixedRes

  return { success: true }
}

// ─────────────────────────────────────────────────────────────
// Combined Finance Engine Integration
// ─────────────────────────────────────────────────────────────

export async function fetchCalculatedSummary(): Promise<{
  summary: CalculatedFinancialSummary
  profile: UserProfile
  fixedExpenses: FixedExpense[]
  monthlySpending: Record<BucketCategory, number>
  dailyBudget: DailyBudget
}> {
  const [profile, fixedExpenses, monthlySpending] = await Promise.all([
    fetchUserProfile(),
    fetchFixedExpenses(),
    fetchMonthlySpending(),
  ])

  const activeUserId = await getActiveUserId()
  const activeProfile = profile ?? {
    id: activeUserId,
    monthlyIncome: 0,
    hourlyRate: 0,
    workHoursPerMonth: 160,
    savingsGoalPercent: 10,
    onboardingCompleted: false,
  }

  const summary = calculateFinancialSummary({
    profile: activeProfile,
    fixedExpenses,
    freeCategorySpentThisMonth: monthlySpending.free ?? 0,
    extraIncomeThisMonth: monthlySpending.extra_income ?? 0,
  })

  const dailyBudget = await fetchDailyBudget(summary)

  return {
    summary,
    profile: activeProfile,
    fixedExpenses,
    monthlySpending,
    dailyBudget,
  }
}

// ─────────────────────────────────────────────────────────────
// Daily Budget & Balance
// ─────────────────────────────────────────────────────────────

export async function fetchTodayBalance(): Promise<DailyBudget> {
  const { summary } = await fetchCalculatedSummary()

  let spentToday = 0
  if (supabase) {
    const userId = await getActiveUserId()
    const { data } = await supabase
      .from('transactions')
      .select('amount')
      .eq('user_id', userId)
      .eq('category', 'free')
      .is('voided_at', null)
      .gte('created_at', startOfToday())
      .lt('created_at', startOfTomorrow())

    spentToday = (data ?? []).reduce((sum, row) => sum + Number(row.amount), 0)
  } else {
    const userId = await getActiveUserId()
    spentToday = readLocal<Transaction>(LOCAL_TRANSACTIONS_KEY)
      .filter((transaction) => transaction.userId === userId && !transaction.voidedAt && transaction.category === 'free' && transaction.type !== 'income' && new Date(transaction.createdAt) >= new Date(startOfToday()) && new Date(transaction.createdAt) < new Date(startOfTomorrow()))
      .reduce((sum, transaction) => sum + transaction.amount, 0)
  }

  const total = summary.dailyQuotaAvailable
  const available = Math.max(total - spentToday, 0)

  return {
    total: Math.round(total * 100) / 100,
    spent: Math.round(spentToday * 100) / 100,
    available: Math.round(available * 100) / 100,
    isNegative: summary.isDailyQuotaNegative,
    daysRemainingInMonth: summary.daysRemainingInMonth,
  }
}

// ─────────────────────────────────────────────────────────────
// Monthly spending per category
// ─────────────────────────────────────────────────────────────

export async function fetchMonthlySpending(): Promise<Record<BucketCategory, number>> {
  const fallback: Record<BucketCategory, number> = {
    survival: 0,
    future:   0,
    free:     0,
    extra_income: 0,
  }

  const userId = await getActiveUserId()

  if (!supabase) {
    const totals = { ...fallback }
    for (const transaction of readLocal<Transaction>(LOCAL_TRANSACTIONS_KEY)) {
      if (transaction.userId !== userId || transaction.voidedAt || new Date(transaction.createdAt) < new Date(startOfCurrentMonth())) continue
      if (transaction.type === 'income') totals.extra_income += transaction.amount
      else totals[transaction.category] += transaction.amount
    }
    return totals
  }

  const { data, error } = await supabase
    .from('transactions')
    .select('amount, category, type')
    .eq('user_id', userId)
    .is('voided_at', null)
    .gte('created_at', startOfCurrentMonth())

  if (error) {
    return fallback
  }

  const totals: Record<BucketCategory, number> = { survival: 0, future: 0, free: 0, extra_income: 0 }
  for (const row of data ?? []) {
    const cat = row.category as BucketCategory
    if (row.type !== 'income' && cat in totals) {
      totals[cat] += Number(row.amount)
    } else if (row.type === 'income') {
      totals.extra_income += Number(row.amount)
    }
  }

  return {
    survival: Math.round(totals.survival * 100) / 100,
    future:   Math.round(totals.future   * 100) / 100,
    free:     Math.round(totals.free     * 100) / 100,
    extra_income: Math.round(totals.extra_income * 100) / 100,
  }
}

// ─────────────────────────────────────────────────────────────
// Transaction History & CRUD
// ─────────────────────────────────────────────────────────────

export async function fetchTransactions(): Promise<Transaction[]> {
  const userId = await getActiveUserId()
  if (!supabase) return readLocal<Transaction>(LOCAL_TRANSACTIONS_KEY)
    .filter((transaction) => transaction.userId === userId && !transaction.voidedAt)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 100)

  const { data, error } = await supabase
    .from('transactions')
    .select('id, user_id, amount, description, category, type, subcategory, created_at, voided_at, void_reason, replacement_transaction_id')
    .eq('user_id', userId)
    .is('voided_at', null)
    .order('created_at', { ascending: false })
    .limit(100)

  if (error) {
    return []
  }

  return (data ?? []).map((row) => ({
    id:          row.id,
    userId:      row.user_id,
    amount:      Number(row.amount),
    description: row.description,
    category:    row.category as BucketCategory,
    type:        (row.type as TransactionType | undefined) ?? (row.category === 'extra_income' ? 'income' : 'expense'),
    subcategory: row.subcategory ?? null,
    createdAt:   row.created_at,
    voidedAt: row.voided_at,
    voidReason: row.void_reason,
    replacementTransactionId: row.replacement_transaction_id,
  }))
}

export async function fetchTransactionsByMonth(monthKey: string): Promise<Transaction[]> {
  const userId = await getActiveUserId()
  const { startIso, endIso } = getMonthRange(monthKey)

  if (!supabase) {
    const startMs = new Date(startIso).getTime()
    const endMs = new Date(endIso).getTime()
    return readLocal<Transaction>(LOCAL_TRANSACTIONS_KEY)
      .filter((transaction) => {
        if (transaction.userId !== userId || transaction.voidedAt) return false
        const time = new Date(transaction.createdAt).getTime()
        return time >= startMs && time < endMs
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  }

  const { data, error } = await supabase
    .from('transactions')
    .select('id, user_id, amount, description, category, type, subcategory, created_at, voided_at, void_reason, replacement_transaction_id')
    .eq('user_id', userId)
    .is('voided_at', null)
    .gte('created_at', startIso)
    .lt('created_at', endIso)
    .order('created_at', { ascending: false })

  if (error) {
    return []
  }

  return (data ?? []).map((row) => ({
    id:          row.id,
    userId:      row.user_id,
    amount:      Number(row.amount),
    description: row.description,
    category:    row.category as BucketCategory,
    type:        (row.type as TransactionType | undefined) ?? (row.category === 'extra_income' ? 'income' : 'expense'),
    subcategory: row.subcategory ?? null,
    createdAt:   row.created_at,
    voidedAt: row.voided_at,
    voidReason: row.void_reason,
    replacementTransactionId: row.replacement_transaction_id,
  }))
}

// ── Future bucket contributions ────────────────────────────────────────────
export async function fetchFutureContributions(): Promise<FutureContribution[]> {
  const userId = await getActiveUserId()
  if (!supabase) return readLocal<FutureContribution>(LOCAL_FUTURE_CONTRIBUTIONS_KEY)
    .filter((item) => item.userId === userId)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
  const { data, error } = await supabase.from('future_contributions').select('*').eq('user_id', userId).order('created_at')
  if (error) return []
  return (data ?? []).map((row) => ({ id: row.id, userId: row.user_id, amount: Number(row.amount), type: row.type, description: row.description, createdAt: row.created_at }))
}

export async function addFutureContribution(
  amount: number,
  type: FutureContributionType = 'adhoc_deposit',
  description = 'Aporte para o Futuro',
  idempotencyKey?: string,
): Promise<{ success: boolean; error?: string }> {
  if (!Number.isFinite(amount) || amount <= 0) {
    return { success: false, error: 'Informe um valor maior que zero.' }
  }
  const userId = await getActiveUserId()
  const commandKey = resolveIdempotencyKey(idempotencyKey)
  const payload = { amount, type, description }

  if (!supabase) {
    try {
      return await executeLocalFinancialCommand(userId, commandKey, 'future_contribution', payload, () => {
        const contributionId = createLocalId()
        writeLocal(LOCAL_FUTURE_CONTRIBUTIONS_KEY, [
          ...readLocal<FutureContribution>(LOCAL_FUTURE_CONTRIBUTIONS_KEY),
          { id: contributionId, userId, amount, type, description, createdAt: new Date().toISOString() },
        ])
        appendLocalFinancialEvent({
          userId,
          eventType: 'future_contribution',
          amount,
          sourceEntityType: 'external',
          destinationEntityType: 'future_contribution',
          destinationEntityId: contributionId,
          requestId: commandKey,
          metadata: { contributionType: type },
        })
        return { success: true }
      })
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Erro ao guardar aporte.' }
    }
  }

  const { error } = await executeRemoteFinancialCommand(
    commandKey,
    'future_contribution',
    payload,
  )
  return error ? { success: false, error: error.message } : { success: true }
}

export async function withdrawFromFuture(
  amount: number,
  description = 'Retirada do Pote Futuro',
  idempotencyKey?: string,
): Promise<{ success: boolean; error?: string }> {
  if (!Number.isFinite(amount) || amount <= 0 || !description.trim()) {
    return { success: false, error: 'Informe um valor maior que zero e uma descrição.' }
  }
  const userId = await getActiveUserId()
  const commandKey = resolveIdempotencyKey(idempotencyKey)
  const payload = { amount, description: description.trim() }

  if (!supabase) {
    try {
      return await executeLocalFinancialCommand(userId, commandKey, 'future_withdrawal', payload, () => {
        const contributionId = createLocalId()
        writeLocal(LOCAL_FUTURE_CONTRIBUTIONS_KEY, [
          ...readLocal<FutureContribution>(LOCAL_FUTURE_CONTRIBUTIONS_KEY),
          {
            id: contributionId,
            userId,
            amount: -amount,
            type: 'withdrawal',
            description: description.trim(),
            createdAt: new Date().toISOString(),
          },
        ])
        appendLocalFinancialEvent({
          userId,
          eventType: 'future_withdrawal',
          amount,
          sourceEntityType: 'bucket',
          sourceEntityId: 'future',
          destinationEntityType: 'external',
          requestId: commandKey,
        })
        return { success: true }
      })
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao retirar do Futuro.',
      }
    }
  }

  const { error } = await executeRemoteFinancialCommand(
    commandKey,
    'future_withdrawal',
    payload,
  )
  return error ? { success: false, error: error.message } : { success: true }
}

export async function transferBetweenBuckets(
  amount: number,
  sourceBucket: Exclude<BucketCategory, 'extra_income'> | 'tithe',
  destinationBucket: Exclude<BucketCategory, 'extra_income'> | 'tithe',
  description = 'Movimentação entre potes',
  idempotencyKey?: string,
): Promise<{ success: boolean; error?: string }> {
  if (
    !Number.isFinite(amount)
    || amount <= 0
    || sourceBucket === destinationBucket
    || !description.trim()
  ) {
    return { success: false, error: 'Confirme valor, origem e destino da movimentação.' }
  }
  const userId = await getActiveUserId()
  const commandKey = resolveIdempotencyKey(idempotencyKey)
  const payload = {
    amount,
    source_bucket: sourceBucket,
    destination_bucket: destinationBucket,
    description: description.trim(),
  }

  if (!supabase) {
    try {
      return await executeLocalFinancialCommand(userId, commandKey, 'bucket_transfer', payload, () => {
        let contributionId: string | null = null
        if (sourceBucket === 'future' || destinationBucket === 'future') {
          contributionId = createLocalId()
          const isWithdrawal = sourceBucket === 'future'
          writeLocal(LOCAL_FUTURE_CONTRIBUTIONS_KEY, [
            ...readLocal<FutureContribution>(LOCAL_FUTURE_CONTRIBUTIONS_KEY),
            {
              id: contributionId,
              userId,
              amount: isWithdrawal ? -amount : amount,
              type: isWithdrawal ? 'withdrawal' : 'adhoc_deposit',
              description: description.trim(),
              createdAt: new Date().toISOString(),
            },
          ])
        }
        appendLocalFinancialEvent({
          userId,
          eventType: 'bucket_transfer',
          amount,
          sourceEntityType: 'bucket',
          sourceEntityId: sourceBucket,
          destinationEntityType: 'bucket',
          destinationEntityId: destinationBucket,
          requestId: commandKey,
          metadata: contributionId ? { futureContributionId: contributionId } : {},
        })
        return { success: true }
      })
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao movimentar entre potes.',
      }
    }
  }

  const { error } = await executeRemoteFinancialCommand(
    commandKey,
    'bucket_transfer',
    payload,
  )
  return error ? { success: false, error: error.message } : { success: true }
}

export async function fetchFinancialEvents(): Promise<FinancialEvent[]> {
  const userId = await getActiveUserId()
  if (!supabase) {
    return readLocal<FinancialEvent>(LOCAL_FINANCIAL_EVENTS_KEY)
      .filter((event) => event.userId === userId)
      .sort((left, right) => (
        new Date(right.occurredAt).getTime() - new Date(left.occurredAt).getTime()
      ))
  }

  const { data, error } = await supabase
    .from('financial_events')
    .select('*')
    .eq('user_id', userId)
    .order('occurred_at', { ascending: false })

  if (error) return []
  return (data ?? []).map((row) => ({
    id: row.id,
    userId: row.user_id,
    eventType: row.event_type,
    amount: Number(row.amount),
    currency: row.currency,
    sourceEntityType: row.source_entity_type,
    sourceEntityId: row.source_entity_id,
    destinationEntityType: row.destination_entity_type,
    destinationEntityId: row.destination_entity_id,
    requestId: row.request_id,
    occurredAt: row.occurred_at,
    metadata: typeof row.metadata === 'object' && row.metadata !== null && !Array.isArray(row.metadata)
      ? row.metadata
      : {},
    correctsEventId: row.corrects_event_id,
  }))
}

export async function updateTransaction(
  id: string,
  updates: {
    amount: number
    description: string
    category: BucketCategory
    type?: TransactionType
    subcategory?: SpendingSubcategory | null
  },
  idempotencyKey?: string,
): Promise<{ success: boolean; error?: string }> {
  const userId = await getActiveUserId()
  const commandKey = resolveIdempotencyKey(idempotencyKey)
  const type = updates.type ?? (updates.category === 'extra_income' ? 'income' : 'expense')
  const validSubcategory = isSpendingSubcategory(updates.subcategory)
    ? updates.subcategory
    : undefined
  const payload = {
    transaction_id: id,
    amount: updates.amount,
    description: updates.description.trim(),
    category: updates.category,
    type,
    ...(validSubcategory ? { subcategory: validSubcategory } : {}),
  }

  if (!supabase) {
    try {
      return await executeLocalFinancialCommand(userId, commandKey, 'correct_transaction', payload, () => {
        const transactions = readLocal<Transaction>(LOCAL_TRANSACTIONS_KEY)
        const original = transactions.find((transaction) => (
          transaction.id === id
          && transaction.userId === userId
          && !transaction.voidedAt
        ))
        if (!original) throw new Error('Transação ativa não encontrada.')

        const originEvent = ensureLocalTransactionOriginEvent(original)
        const replacementId = createLocalId()
        const occurredAt = new Date().toISOString()
        const replacement: Transaction = {
          id: replacementId,
          userId,
          amount: updates.amount,
          description: updates.description.trim(),
          category: updates.category,
          type,
          subcategory: validSubcategory ?? original.subcategory ?? null,
          createdAt: occurredAt,
        }
        writeLocal(LOCAL_TRANSACTIONS_KEY, [
          ...transactions.map((transaction) => transaction.id === original.id
            ? {
                ...transaction,
                voidedAt: occurredAt,
                voidReason: 'corrected' as const,
                replacementTransactionId: replacementId,
              }
            : transaction),
          replacement,
        ])

        if (original.type !== 'income' && original.category === 'future') {
          writeLocal(LOCAL_FUTURE_CONTRIBUTIONS_KEY, [
            ...readLocal<FutureContribution>(LOCAL_FUTURE_CONTRIBUTIONS_KEY),
            {
              id: createLocalId(),
              userId,
              amount: -original.amount,
              type: 'withdrawal',
              description: 'Compensação de correção',
              createdAt: occurredAt,
            },
          ])
        }
        if (type === 'expense' && updates.category === 'future') {
          writeLocal(LOCAL_FUTURE_CONTRIBUTIONS_KEY, [
            ...readLocal<FutureContribution>(LOCAL_FUTURE_CONTRIBUTIONS_KEY),
            {
              id: createLocalId(),
              userId,
              amount: updates.amount,
              type: 'adhoc_deposit',
              description: updates.description.trim(),
              createdAt: occurredAt,
            },
          ])
        }
        appendLocalFinancialEvent({
          userId,
          eventType: type === 'income' ? 'income_created' : 'expense_created',
          amount: updates.amount,
          sourceEntityType: 'correction',
          sourceEntityId: original.id,
          destinationEntityType: 'transaction',
          destinationEntityId: replacementId,
          requestId: commandKey,
          metadata: {
            category: updates.category,
            transactionType: type,
            ...(validSubcategory ? { subcategory: validSubcategory } : {}),
          },
        })
        appendLocalFinancialEvent({
          userId,
          eventType: 'operation_correction',
          amount: updates.amount,
          sourceEntityType: 'transaction',
          sourceEntityId: original.id,
          destinationEntityType: 'transaction',
          destinationEntityId: replacementId,
          requestId: commandKey,
          correctsEventId: originEvent.id,
          metadata: {
            previousCategory: original.category,
            previousTransactionType: original.type ?? 'expense',
            category: updates.category,
            transactionType: type,
          },
        })
        return { success: true }
      })
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao corrigir transação.',
      }
    }
  }

  const { error } = await executeRemoteFinancialCommand(
    commandKey,
    'correct_transaction',
    payload,
  )

  if (error) {
    return { success: false, error: error.message }
  }

  return { success: true }
}

export async function deleteTransaction(
  id: string,
  idempotencyKey?: string,
): Promise<{ success: boolean; error?: string }> {
  const userId = await getActiveUserId()
  const commandKey = resolveIdempotencyKey(idempotencyKey)
  const payload = { transaction_id: id }

  if (!supabase) {
    try {
      return await executeLocalFinancialCommand(userId, commandKey, 'reverse_transaction', payload, () => {
        const transactions = readLocal<Transaction>(LOCAL_TRANSACTIONS_KEY)
        const original = transactions.find((transaction) => (
          transaction.id === id
          && transaction.userId === userId
          && !transaction.voidedAt
        ))
        if (!original) throw new Error('Transação ativa não encontrada.')

        const originEvent = ensureLocalTransactionOriginEvent(original)
        const occurredAt = new Date().toISOString()
        writeLocal(LOCAL_TRANSACTIONS_KEY, transactions.map((transaction) => (
          transaction.id === original.id
            ? { ...transaction, voidedAt: occurredAt, voidReason: 'reversed' as const }
            : transaction
        )))
        if (original.type !== 'income' && original.category === 'future') {
          writeLocal(LOCAL_FUTURE_CONTRIBUTIONS_KEY, [
            ...readLocal<FutureContribution>(LOCAL_FUTURE_CONTRIBUTIONS_KEY),
            {
              id: createLocalId(),
              userId,
              amount: -original.amount,
              type: 'withdrawal',
              description: 'Compensação de estorno',
              createdAt: occurredAt,
            },
          ])
        }
        appendLocalFinancialEvent({
          userId,
          eventType: 'operation_reversal',
          amount: original.amount,
          sourceEntityType: 'transaction',
          sourceEntityId: original.id,
          destinationEntityType: 'reversal',
          requestId: commandKey,
          correctsEventId: originEvent.id,
          metadata: {
            category: original.category,
            transactionType: original.type ?? 'expense',
          },
        })
        return { success: true }
      })
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao estornar transação.',
      }
    }
  }

  const { error } = await executeRemoteFinancialCommand(
    commandKey,
    'reverse_transaction',
    payload,
  )

  if (error) {
    return { success: false, error: error.message }
  }

  return { success: true }
}

// ─────────────────────────────────────────────────────────────
// Impulse items
// ─────────────────────────────────────────────────────────────

export async function fetchImpulseItems(): Promise<ImpulseItem[]> {
  const userId = await getActiveUserId()
  if (!supabase) return readLocal<ImpulseItem>(LOCAL_IMPULSE_ITEMS_KEY)
    .filter((item) => item.userId === userId && item.status === 'pending')
    .sort((a, b) => new Date(a.unlocksAt).getTime() - new Date(b.unlocksAt).getTime())

  const { data, error } = await supabase
    .from('impulse_items')
    .select('id, user_id, title, amount, unlocks_at, status')
    .eq('user_id', userId)
    .eq('status', 'pending')
    .order('unlocks_at', { ascending: true })

  if (error) {
    return []
  }

  return (data ?? []).map((row) => ({
    id:        row.id,
    userId:    row.user_id,
    title:     row.title,
    amount:    Number(row.amount),
    unlocksAt: row.unlocks_at,
    status:    row.status as ImpulseItem['status'],
  }))
}

// ─────────────────────────────────────────────────────────────
// Add transaction (or impulse item)
// ─────────────────────────────────────────────────────────────

export type AddTransactionResult = {
  success: boolean
  isImpulse: boolean
  queued?: boolean
  queueState?: 'pending' | 'syncing' | 'synced' | 'failed'
  error?: string
  errorCode?:
    | 'confirmation_required'
    | 'simulation_not_persistable'
    | 'queue_unavailable'
    | 'queue_validation'
  confirmationRequired?: boolean
  fields?: Array<'amount' | 'intent' | 'context'>
}

export async function addTransaction(
  parsed: ParsedTransaction
): Promise<AddTransactionResult> {
  const validCategories: readonly BucketCategory[] = [
    'survival',
    'free',
    'future',
    'extra_income',
  ]
  const validIntents = [
    'log_transaction',
    'impulse_quarantine',
    'ask_purchase_decision',
  ] as const
  const validTypes = ['expense', 'income'] as const
  const intent = parsed.intent
    ?? (parsed.is_impulse ? 'impulse_quarantine' : 'log_transaction')
  const type = parsed.type
    ?? (parsed.category === 'extra_income' ? 'income' : 'expense')
  const shouldQuarantine = intent === 'impulse_quarantine' || parsed.is_impulse
  const description = parsed.description.trim()

  let normalizedAmount = 0
  try {
    normalizedAmount = fromCents(toCents(parsed.amount))
  } catch {
    normalizedAmount = 0
  }

  if (
    !Number.isFinite(parsed.amount)
    || normalizedAmount <= 0
    || !description
    || !validCategories.includes(parsed.category)
  ) {
    return {
      success: false,
      isImpulse: shouldQuarantine,
      error: 'Confirme um valor positivo, uma descrição e uma categoria válidos.',
      errorCode: 'confirmation_required',
      confirmationRequired: true,
      fields: normalizedAmount <= 0 ? ['amount', 'context'] : ['context'],
    }
  }
  if (!validIntents.includes(intent) || !validTypes.includes(type)) {
    return {
      success: false,
      isImpulse: false,
      error: 'Confirme se deseja registrar, simular ou colocar a compra em quarentena.',
      errorCode: 'confirmation_required',
      confirmationRequired: true,
      fields: ['intent'],
    }
  }
  if (intent === 'ask_purchase_decision') {
    return {
      success: false,
      isImpulse: false,
      error: 'Uma simulação não pode ser persistida diretamente. Confirme a compra primeiro.',
      errorCode: 'simulation_not_persistable',
      confirmationRequired: true,
      fields: ['intent'],
    }
  }
  const hasInvalidIncomeContext = type === 'income'
    ? intent !== 'log_transaction' || parsed.category !== 'extra_income' || shouldQuarantine
    : parsed.category === 'extra_income'
  if (hasInvalidIncomeContext) {
    return {
      success: false,
      isImpulse: shouldQuarantine,
      error: 'Confirme se o valor é uma entrada ou uma despesa e qual pote deve receber o registro.',
      errorCode: 'confirmation_required',
      confirmationRequired: true,
      fields: ['intent', 'context'],
    }
  }

  const idempotencyKey = resolveIdempotencyKey(parsed.idempotencyKey)
  parsed.idempotencyKey = idempotencyKey
  const isIncome = type === 'income'
  const finalType: TransactionType = isIncome ? 'income' : 'expense'
  const finalCategory: BucketCategory = isIncome ? 'extra_income' : parsed.category
  const contributionType: FutureContributionType = description.startsWith('Sobra do Pote Livre')
    ? 'month_end_savings'
    : 'adhoc_deposit'
  const commandType: OfflineFinancialCommandType = shouldQuarantine
    ? 'impulse_quarantine'
    : 'log_transaction'
  const validSubcategory = isSpendingSubcategory(parsed.subcategory)
    ? parsed.subcategory
    : undefined
  const payload: OfflineFinancialCommandPayload = shouldQuarantine
    ? {
        amount: normalizedAmount,
        description,
        quarantine_hours: parsed.quarantineHours ?? 48,
      }
    : {
        amount: normalizedAmount,
        description,
        category: finalCategory,
        type: finalType,
        contribution_type: contributionType,
        ...(validSubcategory ? { subcategory: validSubcategory } : {}),
      }
  const userId = await getActiveUserId()

  if (!supabase) {
    try {
      return await executeLocalFinancialCommand(userId, idempotencyKey, commandType, payload, () => {
        if (shouldQuarantine) {
          const unlocksAt = new Date()
          unlocksAt.setHours(unlocksAt.getHours() + (parsed.quarantineHours ?? 48))
          writeLocal(LOCAL_IMPULSE_ITEMS_KEY, [
            ...readLocal<ImpulseItem>(LOCAL_IMPULSE_ITEMS_KEY),
            {
              id: createLocalId(),
              userId,
              title: description,
              amount: normalizedAmount,
              unlocksAt: unlocksAt.toISOString(),
              status: 'pending',
            },
          ])
          return { success: true, isImpulse: true }
        }

        const createdAt = new Date().toISOString()
        const transactionId = createLocalId()
        writeLocal(LOCAL_TRANSACTIONS_KEY, [
          ...readLocal<Transaction>(LOCAL_TRANSACTIONS_KEY),
          {
            id: transactionId,
            userId,
            amount: normalizedAmount,
            description,
            category: finalCategory,
            type: finalType,
            subcategory: validSubcategory ?? null,
            createdAt,
          },
        ])
        appendLocalFinancialEvent({
          userId,
          eventType: isIncome ? 'income_created' : 'expense_created',
          amount: normalizedAmount,
          sourceEntityType: isIncome ? 'external' : 'bucket',
          sourceEntityId: isIncome ? null : finalCategory,
          destinationEntityType: 'transaction',
          destinationEntityId: transactionId,
          requestId: idempotencyKey,
          metadata: {
            category: finalCategory,
            transactionType: finalType,
            ...(validSubcategory ? { subcategory: validSubcategory } : {}),
          },
        })
        if (!isIncome && finalCategory === 'future') {
          const contributionId = createLocalId()
          writeLocal(LOCAL_FUTURE_CONTRIBUTIONS_KEY, [
            ...readLocal<FutureContribution>(LOCAL_FUTURE_CONTRIBUTIONS_KEY),
            {
              id: contributionId,
              userId,
              amount: normalizedAmount,
              type: contributionType,
              description,
              createdAt,
            },
          ])
          appendLocalFinancialEvent({
            userId,
            eventType: 'future_contribution',
            amount: normalizedAmount,
            sourceEntityType: 'transaction',
            sourceEntityId: transactionId,
            destinationEntityType: 'future_contribution',
            destinationEntityId: contributionId,
            requestId: idempotencyKey,
            metadata: { contributionType },
          })
        }
        return { success: true, isImpulse: false }
      })
    } catch (error) {
      return {
        success: false,
        isImpulse: shouldQuarantine,
        error: error instanceof Error ? error.message : 'Erro ao registrar comando.',
      }
    }
  }

  if (userId === PLACEHOLDER_USER_ID) {
    return {
      success: false,
      isImpulse: shouldQuarantine,
      error: 'Entre novamente para guardar este registro com segurança.',
      errorCode: 'queue_unavailable',
    }
  }

  try {
    const entry = await withStructuredOperationLog(
      idempotencyKey,
      commandType,
      () => enqueueOfflineFinancialCommand({
        userId,
        idempotencyKey,
        commandType,
        payload,
      }),
      () => ({ result: 'queued', errorCode: null }),
    )
    const canTryNow = typeof navigator === 'undefined' || navigator.onLine
    if (canTryNow) {
      await flushOfflineQueue(userId, [entry.id])
    }
    const persisted = await getOfflineQueueEntry(entry.id)

    if (persisted?.state === 'synced') {
      return {
        success: true,
        isImpulse: shouldQuarantine,
        queued: false,
        queueState: 'synced',
      }
    }
    if (persisted?.state === 'failed' && persisted.failure?.kind === 'validation') {
      return {
        success: false,
        isImpulse: shouldQuarantine,
        queued: true,
        queueState: 'failed',
        error: persisted.failure.message,
        errorCode: 'queue_validation',
        confirmationRequired: true,
        fields: ['context'],
      }
    }

    return {
      success: true,
      isImpulse: shouldQuarantine,
      queued: true,
      queueState: persisted?.state ?? 'pending',
    }
  } catch {
    return {
      success: false,
      isImpulse: shouldQuarantine,
      error: 'Não foi possível guardar o registro neste aparelho. Tente novamente.',
      errorCode: 'queue_unavailable',
    }
  }
}

export async function updateImpulseItemStatus(
  itemId: string,
  status: 'bought' | 'cancelled',
  idempotencyKey?: string,
): Promise<{ success: boolean; error?: string }> {
  const userId = await getActiveUserId()
  const commandKey = resolveIdempotencyKey(idempotencyKey)
  const payload = { item_id: itemId, status }

  if (!supabase) {
    try {
      return await executeLocalFinancialCommand(userId, commandKey, 'update_impulse_status', payload, () => {
        const items = readLocal<ImpulseItem>(LOCAL_IMPULSE_ITEMS_KEY)
        const current = items.find((item) => (
          item.userId === userId && item.id === itemId && item.status === 'pending'
        ))
        if (!current) throw new Error('Item não encontrado ou já resolvido.')
        writeLocal(LOCAL_IMPULSE_ITEMS_KEY, items.map((item) => (
          item.id === itemId && item.userId === userId ? { ...item, status } : item
        )))
        appendLocalFinancialEvent({
          userId,
          eventType: 'quarantine_status_changed',
          amount: current.amount,
          sourceEntityType: 'impulse_item',
          sourceEntityId: itemId,
          destinationEntityType: 'impulse_item',
          destinationEntityId: itemId,
          requestId: commandKey,
          metadata: { previousStatus: 'pending', status },
        })
        return { success: true }
      })
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao atualizar item.',
      }
    }
  }

  const { error } = await executeRemoteFinancialCommand(
    commandKey,
    'update_impulse_status',
    payload,
  )

  if (error) {
    return { success: false, error: error.message }
  }

  return { success: true }
}

/**
 * Resolves an impulse item when user decides "Ainda Quero Comprar":
 * 1. Sets status to 'bought' in impulse_items.
 * 2. Creates a real transaction in transactions with chosen category.
 */
export async function buyImpulseItem(
  itemId: string,
  category: BucketCategory,
  title: string,
  amount: number,
  idempotencyKey?: string,
): Promise<{ success: boolean; error?: string }> {
  const userId = await getActiveUserId()
  const commandKey = resolveIdempotencyKey(idempotencyKey)
  const payload = { item_id: itemId, category }

  if (!supabase) {
    try {
      return await executeLocalFinancialCommand(userId, commandKey, 'buy_impulse', payload, () => {
        const items = readLocal<ImpulseItem>(LOCAL_IMPULSE_ITEMS_KEY)
        const current = items.find((item) => item.id === itemId && item.userId === userId)
        if (!current || current.status !== 'pending' || current.title !== title || current.amount !== amount) {
          throw new Error('Item de impulso não encontrado, alterado ou já resolvido.')
        }

        writeLocal(LOCAL_IMPULSE_ITEMS_KEY, items.map((item) => (
          item.id === itemId ? { ...item, status: 'bought' } : item
        )))
        const transactionId = createLocalId()
        writeLocal(LOCAL_TRANSACTIONS_KEY, [
          ...readLocal<Transaction>(LOCAL_TRANSACTIONS_KEY),
          {
            id: transactionId,
            userId,
            amount: current.amount,
            description: current.title,
            category,
            type: 'expense',
            createdAt: new Date().toISOString(),
          },
        ])
        appendLocalFinancialEvent({
          userId,
          eventType: 'quarantine_status_changed',
          amount: current.amount,
          sourceEntityType: 'impulse_item',
          sourceEntityId: itemId,
          destinationEntityType: 'transaction',
          destinationEntityId: transactionId,
          requestId: commandKey,
          metadata: { previousStatus: 'pending', status: 'bought' },
        })
        appendLocalFinancialEvent({
          userId,
          eventType: 'expense_created',
          amount: current.amount,
          sourceEntityType: 'impulse_item',
          sourceEntityId: itemId,
          destinationEntityType: 'transaction',
          destinationEntityId: transactionId,
          requestId: commandKey,
          metadata: { category, transactionType: 'expense' },
        })
        return { success: true }
      })
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : 'Erro ao comprar item.' }
    }
  }

  const { error } = await executeRemoteFinancialCommand(
    commandKey,
    'buy_impulse',
    payload,
  )

  if (error) {
    return { success: false, error: error.message }
  }

  return { success: true }
}

// ─────────────────────────────────────────────────────────────
// Fixed Expense Monthly Payments (1-Tap Checklist)
// ─────────────────────────────────────────────────────────────

export async function fetchFixedExpensePayments(
  monthKey: string,
): Promise<FixedExpensePayment[]> {
  const userId = await getActiveUserId()
  if (!supabase) {
    return readLocal<FixedExpensePayment>(LOCAL_FIXED_EXPENSE_PAYMENTS_KEY)
      .filter((item) => item.userId === userId && item.monthKey === monthKey && !item.voidedAt)
  }

  const { data, error } = await supabase
    .from('fixed_expense_payments')
    .select('id, user_id, fixed_expense_id, month_key, amount, paid_at, voided_at')
    .eq('user_id', userId)
    .eq('month_key', monthKey)
    .is('voided_at', null)

  if (error) return []

  return (data ?? []).map((row) => ({
    id: row.id,
    userId: row.user_id,
    fixedExpenseId: row.fixed_expense_id,
    monthKey: row.month_key,
    amount: Number(row.amount),
    paidAt: row.paid_at,
    voidedAt: row.voided_at,
  }))
}

export async function markFixedExpensePaid(
  expenseId: string,
  monthKey: string,
  idempotencyKey?: string,
): Promise<{ success: boolean; error?: string }> {
  const userId = await getActiveUserId()
  const commandKey = resolveIdempotencyKey(idempotencyKey)
  const payload = { expense_id: expenseId, month_key: monthKey }

  if (!supabase) {
    try {
      return await executeLocalFinancialCommand(userId, commandKey, 'pay_fixed_expense', payload, () => {
        const expenses = readLocal<FixedExpense>(LOCAL_FIXED_EXPENSES_KEY)
        const expense = expenses.find(
          (item) => item.id === expenseId && item.userId === userId && !item.archived,
        )
        if (!expense) {
          throw new Error('Conta fixa não encontrada.')
        }
        const payments = readLocal<FixedExpensePayment>(LOCAL_FIXED_EXPENSE_PAYMENTS_KEY)
        const alreadyPaid = payments.find(
          (item) =>
            item.userId === userId
            && item.fixedExpenseId === expenseId
            && item.monthKey === monthKey
            && !item.voidedAt,
        )
        if (alreadyPaid) {
          throw new Error('Conta já está marcada como paga neste mês.')
        }
        const paymentId = createLocalId()
        const paidAt = new Date().toISOString()
        writeLocal(LOCAL_FIXED_EXPENSE_PAYMENTS_KEY, [
          ...payments,
          {
            id: paymentId,
            userId,
            fixedExpenseId: expenseId,
            monthKey,
            amount: expense.amount,
            paidAt,
            voidedAt: null,
          },
        ])
        appendLocalFinancialEvent({
          userId,
          eventType: 'fixed_bill_paid',
          amount: expense.amount,
          sourceEntityType: 'fixed_expense',
          sourceEntityId: expenseId,
          destinationEntityType: 'fixed_expense_payment',
          destinationEntityId: paymentId,
          requestId: commandKey,
          occurredAt: paidAt,
          metadata: { monthKey, title: expense.title },
        })
        return { success: true }
      })
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao marcar conta como paga.',
      }
    }
  }

  const { error } = await executeRemoteFinancialCommand(
    commandKey,
    'pay_fixed_expense',
    payload,
  )
  return error ? { success: false, error: error.message } : { success: true }
}

export async function unmarkFixedExpensePaid(
  expenseId: string,
  monthKey: string,
  idempotencyKey?: string,
): Promise<{ success: boolean; error?: string }> {
  const userId = await getActiveUserId()
  const commandKey = resolveIdempotencyKey(idempotencyKey)
  const payload = { expense_id: expenseId, month_key: monthKey }

  if (!supabase) {
    try {
      return await executeLocalFinancialCommand(userId, commandKey, 'unpay_fixed_expense', payload, () => {
        const payments = readLocal<FixedExpensePayment>(LOCAL_FIXED_EXPENSE_PAYMENTS_KEY)
        const current = payments.find(
          (item) =>
            item.userId === userId
            && item.fixedExpenseId === expenseId
            && item.monthKey === monthKey
            && !item.voidedAt,
        )
        if (!current) {
          throw new Error('Pagamento ativo não encontrado.')
        }
        const events = readLocal<FinancialEvent>(LOCAL_FINANCIAL_EVENTS_KEY)
        const originEvent = events.find(
          (event) =>
            event.userId === userId
            && event.eventType === 'fixed_bill_paid'
            && event.destinationEntityType === 'fixed_expense_payment'
            && event.destinationEntityId === current.id,
        )
        const voidedAt = new Date().toISOString()
        writeLocal(
          LOCAL_FIXED_EXPENSE_PAYMENTS_KEY,
          payments.map((item) => (item.id === current.id ? { ...item, voidedAt } : item)),
        )
        appendLocalFinancialEvent({
          userId,
          eventType: 'operation_reversal',
          amount: current.amount,
          sourceEntityType: 'fixed_expense_payment',
          sourceEntityId: current.id,
          destinationEntityType: 'reversal',
          requestId: commandKey,
          occurredAt: voidedAt,
          correctsEventId: originEvent?.id ?? null,
          metadata: { monthKey, fixedExpenseId: expenseId },
        })
        return { success: true }
      })
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao desfazer pagamento.',
      }
    }
  }

  const { error } = await executeRemoteFinancialCommand(
    commandKey,
    'unpay_fixed_expense',
    payload,
  )
  return error ? { success: false, error: error.message } : { success: true }
}

export async function updateFixedExpenseDueDay(
  expenseId: string,
  dueDay: number | null,
): Promise<{ success: boolean; error?: string }> {
  const normalizedDueDay =
    dueDay !== null && Number.isInteger(dueDay) && dueDay >= 1 && dueDay <= 31
      ? dueDay
      : null
  const userId = await getActiveUserId()

  if (!supabase) {
    const expenses = readLocal<FixedExpense>(LOCAL_FIXED_EXPENSES_KEY)
    writeLocal(
      LOCAL_FIXED_EXPENSES_KEY,
      expenses.map((item) =>
        item.id === expenseId && item.userId === userId
          ? { ...item, dueDay: normalizedDueDay }
          : item,
      ),
    )
    return { success: true }
  }

  const { error } = await supabase
    .from('fixed_expenses')
    .update({ due_day: normalizedDueDay })
    .eq('id', expenseId)
    .eq('user_id', userId)

  return error ? { success: false, error: error.message } : { success: true }
}
