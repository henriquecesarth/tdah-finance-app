import { calculateMonthlyFutureSavedCents } from './bucketProgress.ts'
import {
  calculateFinancialCore,
  calculateProgressBasisPoints,
  fromCents,
  sumMoney,
  sumSignedMoney,
  toCents,
  type MoneyCents,
} from './financialCore.ts'
import {
  inferSpendingSubcategory,
  SUBCATEGORY_META,
  type SpendingSubcategory,
} from './spendingSubcategory.ts'
import type {
  BucketCategory,
  FinancialEventType,
  ImpulseStatus,
  IncomeType,
} from '../types/finance.ts'

const ZERO_CENTS = 0n

export type FixedBillStatus =
  | 'paid'
  | 'overdue'
  | 'due_today'
  | 'upcoming'
  | 'no_due_day'

export interface FixedBillItem {
  id: string
  title: string
  amount: number
  dueDay: number | null
  category: 'assinatura' | 'streaming' | 'serviço' | 'other'
  isPaid: boolean
  status: FixedBillStatus
  paidAt: string | null
  paymentId: string | null
}

export interface DailyQuotaBreakdown {
  baseIncome: number
  extraIncome: number
  totalIncome: number
  titheAmount: number
  fixedBillsReserved: number
  futureGoalAmount: number
  freeBudget: number
  freeSpentMonth: number
  freeRemainingMonth: number
  daysRemaining: number
  dailyQuotaTotal: number
  freeSpentToday: number
  dailyQuotaAvailableToday: number
  isNegative: boolean
}

export interface BucketBreakdownItem {
  id: 'fixed_paid' | 'survival_variable' | 'free' | 'future' | 'tithe'
  label: string
  amount: number
  sharePercent: number
}

export interface SubcategoryBreakdownItem {
  subcategory: SpendingSubcategory
  label: string
  emoji: string
  amount: number
  count: number
  sharePercent: number
}

export interface TopExpenseItem {
  id: string
  description: string
  amount: number
  category: BucketCategory
  subcategory: SpendingSubcategory
  subcategoryLabel: string
  subcategoryEmoji: string
  createdAt: string
}

export interface FutureProjections {
  currentReserve: number
  monthlyGoal: number
  months3: number
  months6: number
  months12: number
}

export interface MonthlyPanorama {
  monthKey: string
  monthLabel: string
  isCurrentMonth: boolean
  whatYouHave: {
    baseIncome: number
    extraIncome: number
    totalMonthIncome: number
    paidFixedBills: number
    pendingFixedBills: number
    variableSurvivalSpent: number
    freeSpent: number
    futureSavedThisMonth: number
    totalExecutedOutflow: number
    cashInHand: number
    futureReserveTotal: number
    totalTrackedBalance: number
    quotaFormula: DailyQuotaBreakdown
  }
  howYouSpent: {
    totalIncome: number
    paidFixedBills: number
    variableExpensesTotal: number
    futureSavedThisMonth: number
    totalCommittedOutflow: number
    netMonthBalance: number
    byBucket: BucketBreakdownItem[]
    bySubcategory: SubcategoryBreakdownItem[]
    averageDailyFreeSpend: number
    topExpenses: TopExpenseItem[]
  }
  whatYouWillHave: {
    bills: FixedBillItem[]
    paidBillsCount: number
    totalBillsCount: number
    paidFixedBills: number
    pendingFixedBills: number
    nextPendingBill: FixedBillItem | null
    remainingFutureGoal: number
    plannedEndOfMonthFree: number
    projectedEndOfMonthFree: number
    projectedDepletionDay: number | null
    pendingQuarantineTotal: number
    freeBalanceAfterQuarantine: number
    futureProjections: FutureProjections
  }
}

export interface PanoramaProfileInput {
  incomeType?: IncomeType
  monthlyIncome: number
  hourlyRate: number
  workHoursPerMonth: number
  monthlyHours?: number
  savingsGoalPercent: number
  enableTithe?: boolean
  tithePercentage?: number
  initialFutureBalance?: number
}

export interface PanoramaFixedExpenseInput {
  id: string
  title: string
  amount: number
  dueDay: number | null
  category?: 'assinatura' | 'streaming' | 'serviço' | 'other'
  archived?: boolean
}

export interface PanoramaPaymentInput {
  id: string
  fixedExpenseId: string
  monthKey: string
  amount: number
  paidAt: string
  voidedAt?: string | null
}

export interface PanoramaTransactionInput {
  id: string
  amount: number
  description: string
  category: BucketCategory
  type?: 'expense' | 'income'
  subcategory?: SpendingSubcategory | null
  createdAt: string
  voidedAt?: string | null
}

export interface PanoramaContributionInput {
  amount: number
  createdAt: string
}

export interface PanoramaImpulseInput {
  amount: number
  status: ImpulseStatus
}

export interface CalculateMonthlyPanoramaInput {
  profile: PanoramaProfileInput
  fixedExpenses: readonly PanoramaFixedExpenseInput[]
  fixedExpensePayments: readonly PanoramaPaymentInput[]
  monthTransactions: readonly PanoramaTransactionInput[]
  allFutureContributions: readonly PanoramaContributionInput[]
  pendingImpulseItems: readonly PanoramaImpulseInput[]
  monthKey: string
  referenceDate?: Date
}

function divideRoundedCents(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= ZERO_CENTS) return ZERO_CENTS
  const isNegative = numerator < ZERO_CENTS
  const absNum = isNegative ? -numerator : numerator
  const quotient = absNum / denominator
  const remainder = absNum % denominator
  const rounded = remainder * 2n >= denominator ? quotient + 1n : quotient
  return isNegative ? -rounded : rounded
}

function basisPointsToWholePercent(basisPoints: bigint): number {
  if (basisPoints <= ZERO_CENTS) return 0
  return Number((basisPoints + 50n) / 100n)
}

function parseMonthKey(monthKey: string): { year: number; monthIndex: number } {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(monthKey.trim())
  if (!match) {
    const now = new Date()
    return { year: now.getFullYear(), monthIndex: now.getMonth() }
  }
  return {
    year: Number(match[1]),
    monthIndex: Number(match[2]) - 1,
  }
}

export function formatMonthKey(date: Date = new Date()): string {
  const yyyy = date.getFullYear()
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  return `${yyyy}-${mm}`
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const { year, monthIndex } = parseMonthKey(monthKey)
  const shifted = new Date(year, monthIndex + deltaMonths, 1)
  return formatMonthKey(shifted)
}

export function formatMonthLabelPtBr(monthKey: string): string {
  const { year, monthIndex } = parseMonthKey(monthKey)
  return new Date(year, monthIndex, 1).toLocaleString('pt-BR', {
    month: 'long',
    year: 'numeric',
  })
}

export function getMonthRange(monthKey: string): {
  year: number
  monthIndex: number
  startIso: string
  endIso: string
  daysInMonth: number
} {
  const { year, monthIndex } = parseMonthKey(monthKey)
  const start = new Date(year, monthIndex, 1, 0, 0, 0, 0)
  const end = new Date(year, monthIndex + 1, 1, 0, 0, 0, 0)
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
  return {
    year,
    monthIndex,
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    daysInMonth,
  }
}

function isSameLocalCalendarDay(dateStr: string, referenceDate: Date): boolean {
  const parsed = new Date(dateStr)
  if (Number.isNaN(parsed.getTime())) return false
  return (
    parsed.getFullYear() === referenceDate.getFullYear()
    && parsed.getMonth() === referenceDate.getMonth()
    && parsed.getDate() === referenceDate.getDate()
  )
}

function resolveBillStatus(
  isPaid: boolean,
  dueDay: number | null,
  monthKey: string,
  currentMonthKey: string,
  currentDay: number,
): FixedBillStatus {
  if (isPaid) return 'paid'
  if (dueDay === null || !Number.isFinite(dueDay)) return 'no_due_day'
  if (monthKey < currentMonthKey) return 'overdue'
  if (monthKey > currentMonthKey) return 'upcoming'
  if (dueDay < currentDay) return 'overdue'
  if (dueDay === currentDay) return 'due_today'
  return 'upcoming'
}

const BILL_STATUS_PRIORITY: Record<FixedBillStatus, number> = {
  overdue: 0,
  due_today: 1,
  upcoming: 2,
  no_due_day: 3,
  paid: 4,
}

export function calculateMonthlyPanorama(
  input: CalculateMonthlyPanoramaInput,
): MonthlyPanorama {
  const referenceDate = input.referenceDate ?? new Date()
  const currentMonthKey = formatMonthKey(referenceDate)
  const isCurrentMonth = input.monthKey === currentMonthKey
  const { year, monthIndex, daysInMonth } = getMonthRange(input.monthKey)
  const currentDay = referenceDate.getDate()
  const daysRemaining = isCurrentMonth
    ? Math.max(daysInMonth - currentDay + 1, 1)
    : input.monthKey < currentMonthKey
    ? 1
    : daysInMonth
  const daysElapsed = isCurrentMonth
    ? Math.max(currentDay, 1)
    : input.monthKey < currentMonthKey
    ? daysInMonth
    : 1

  const activeTransactions = input.monthTransactions.filter((txn) => !txn.voidedAt)
  const extraIncomeCentsList: MoneyCents[] = []
  const variableSurvivalCentsList: MoneyCents[] = []
  const freeCentsList: MoneyCents[] = []
  const freeTodayCentsList: MoneyCents[] = []
  const fallbackFutureTxCentsList: MoneyCents[] = []

  for (const txn of activeTransactions) {
    const amountCents = toCents(txn.amount)
    if (amountCents <= ZERO_CENTS) continue
    const isIncome = txn.type === 'income' || txn.category === 'extra_income'
    if (isIncome) {
      extraIncomeCentsList.push(amountCents)
      continue
    }
    if (txn.category === 'survival') {
      variableSurvivalCentsList.push(amountCents)
    } else if (txn.category === 'free') {
      freeCentsList.push(amountCents)
      if (isCurrentMonth && isSameLocalCalendarDay(txn.createdAt, referenceDate)) {
        freeTodayCentsList.push(amountCents)
      }
    } else if (txn.category === 'future') {
      fallbackFutureTxCentsList.push(amountCents)
    }
  }

  const activeFixedExpenses = input.fixedExpenses.filter((exp) => !exp.archived)
  const extraIncomeCents = sumMoney(extraIncomeCentsList)
  const variableSurvivalSpentCents = sumMoney(variableSurvivalCentsList)
  const freeSpentCents = sumMoney(freeCentsList)
  const freeSpentTodayCents = sumMoney(freeTodayCentsList)
  const fallbackFutureTxCents = sumMoney(fallbackFutureTxCentsList)

  const core = calculateFinancialCore({
    incomeType: input.profile.incomeType,
    monthlyIncomeCents: toCents(input.profile.monthlyIncome),
    extraIncomeCents,
    hourlyRateCents: toCents(input.profile.hourlyRate),
    monthlyHours: input.profile.monthlyHours ?? input.profile.workHoursPerMonth,
    survivalExpensesCents: activeFixedExpenses.map((exp) => toCents(exp.amount)),
    futurePercentage: input.profile.savingsGoalPercent,
    titheEnabled: input.profile.enableTithe,
    tithePercentage: input.profile.tithePercentage,
    freeSpentCents,
    daysRemaining,
  })

  const activePaymentsByExpenseId = new Map<string, PanoramaPaymentInput>()
  for (const payment of input.fixedExpensePayments) {
    if (!payment.voidedAt && payment.monthKey === input.monthKey) {
      activePaymentsByExpenseId.set(payment.fixedExpenseId, payment)
    }
  }

  const paidBillsCentsList: MoneyCents[] = []
  const pendingBillsCentsList: MoneyCents[] = []

  const bills: FixedBillItem[] = activeFixedExpenses
    .map((exp) => {
      const payment = activePaymentsByExpenseId.get(exp.id)
      const isPaid = Boolean(payment)
      const status = resolveBillStatus(
        isPaid,
        exp.dueDay ?? null,
        input.monthKey,
        currentMonthKey,
        currentDay,
      )
      const amountCents = toCents(exp.amount)
      if (isPaid) {
        paidBillsCentsList.push(amountCents)
      } else {
        pendingBillsCentsList.push(amountCents)
      }
      return {
        id: exp.id,
        title: exp.title,
        amount: fromCents(amountCents),
        dueDay: exp.dueDay ?? null,
        category: exp.category ?? 'other',
        isPaid,
        status,
        paidAt: payment?.paidAt ?? null,
        paymentId: payment?.id ?? null,
      }
    })
    .sort((a, b) => {
      const priorityDiff = BILL_STATUS_PRIORITY[a.status] - BILL_STATUS_PRIORITY[b.status]
      if (priorityDiff !== 0) return priorityDiff
      const dayA = a.dueDay ?? 99
      const dayB = b.dueDay ?? 99
      if (dayA !== dayB) return dayA - dayB
      return a.title.localeCompare(b.title, 'pt-BR')
    })

  const paidFixedBillsCents = sumMoney(paidBillsCentsList)
  const pendingFixedBillsCents = sumMoney(pendingBillsCentsList)
  const paidBillsCount = bills.filter((bill) => bill.isPaid).length
  const nextPendingBill = bills.find((bill) => !bill.isPaid) ?? null

  const futureSavedThisMonthCents = calculateMonthlyFutureSavedCents(
    input.allFutureContributions,
    fallbackFutureTxCents,
    new Date(year, monthIndex, 15),
  )

  const totalExecutedOutflowCents =
    paidFixedBillsCents
    + variableSurvivalSpentCents
    + freeSpentCents
    + futureSavedThisMonthCents

  const cashInHandCents = core.monthlyIncomeCents - totalExecutedOutflowCents

  const rawFutureReserveCents =
    toCents(input.profile.initialFutureBalance ?? 0)
    + sumSignedMoney(input.allFutureContributions.map((item) => toCents(item.amount)))
  const futureReserveTotalCents =
    rawFutureReserveCents > ZERO_CENTS ? rawFutureReserveCents : ZERO_CENTS

  const totalTrackedBalanceCents =
    (cashInHandCents > ZERO_CENTS ? cashInHandCents : ZERO_CENTS)
    + futureReserveTotalCents

  const dailyQuotaAvailableTodayCents = core.isFreeBalanceNegative
    ? ZERO_CENTS
    : core.dailyAllowanceCents > freeSpentTodayCents
    ? core.dailyAllowanceCents - freeSpentTodayCents
    : ZERO_CENTS

  const shareBaseCents = totalExecutedOutflowCents > ZERO_CENTS
    ? totalExecutedOutflowCents
    : ZERO_CENTS

  const bucketItemsRaw: Array<{
    id: BucketBreakdownItem['id']
    label: string
    cents: MoneyCents
  }> = [
    { id: 'fixed_paid', label: 'Contas Fixas Pagas', cents: paidFixedBillsCents },
    { id: 'survival_variable', label: 'Essenciais do Dia a Dia', cents: variableSurvivalSpentCents },
    { id: 'free', label: 'Pote Livre', cents: freeSpentCents },
    { id: 'future', label: 'Guardado no Futuro', cents: futureSavedThisMonthCents },
  ]
  if (core.titheCents > ZERO_CENTS) {
    bucketItemsRaw.push({ id: 'tithe', label: 'Dízimo / Contribuição', cents: core.titheCents })
  }

  const byBucket: BucketBreakdownItem[] = bucketItemsRaw.map((item) => ({
    id: item.id,
    label: item.label,
    amount: fromCents(item.cents),
    sharePercent: basisPointsToWholePercent(
      calculateProgressBasisPoints(item.cents, shareBaseCents),
    ),
  }))

  const expenseTransactions = activeTransactions.filter(
    (txn) => txn.type !== 'income' && txn.category !== 'extra_income',
  )
  const subcategoryMap = new Map<
    SpendingSubcategory,
    { cents: MoneyCents; count: number }
  >()
  const expenseTotalForSubcategoryCents = sumMoney(
    expenseTransactions.map((txn) => toCents(txn.amount)),
  )

  const classifiedExpenses: TopExpenseItem[] = []
  for (const txn of expenseTransactions) {
    const cents = toCents(txn.amount)
    if (cents <= ZERO_CENTS) continue
    const sub = inferSpendingSubcategory({
      description: txn.description,
      category: txn.category,
      type: txn.type,
      explicitSubcategory: txn.subcategory,
    })
    const meta = SUBCATEGORY_META[sub]
    const prev = subcategoryMap.get(sub) ?? { cents: ZERO_CENTS, count: 0 }
    subcategoryMap.set(sub, { cents: prev.cents + cents, count: prev.count + 1 })
    classifiedExpenses.push({
      id: txn.id,
      description: txn.description,
      amount: fromCents(cents),
      category: txn.category,
      subcategory: sub,
      subcategoryLabel: meta.label,
      subcategoryEmoji: meta.emoji,
      createdAt: txn.createdAt,
    })
  }

  const bySubcategory: SubcategoryBreakdownItem[] = Array.from(subcategoryMap.entries())
    .sort((a, b) => (b[1].cents > a[1].cents ? 1 : b[1].cents < a[1].cents ? -1 : 0))
    .map(([sub, agg]) => {
      const meta = SUBCATEGORY_META[sub]
      return {
        subcategory: sub,
        label: meta.label,
        emoji: meta.emoji,
        amount: fromCents(agg.cents),
        count: agg.count,
        sharePercent: basisPointsToWholePercent(
          calculateProgressBasisPoints(agg.cents, expenseTotalForSubcategoryCents),
        ),
      }
    })

  const topExpenses = [...classifiedExpenses]
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5)

  const averageDailyFreeSpendCents = divideRoundedCents(freeSpentCents, BigInt(daysElapsed))
  const futureDaysRemaining = isCurrentMonth ? Math.max(daysInMonth - currentDay, 0) : 0
  const projectedRemainingFreeSpendCents =
    averageDailyFreeSpendCents * BigInt(futureDaysRemaining)
  const projectedEndOfMonthFreeCents = isCurrentMonth
    ? core.freeBudgetCents - (freeSpentCents + projectedRemainingFreeSpendCents)
    : core.freeBalanceCents

  let projectedDepletionDay: number | null = null
  if (isCurrentMonth) {
    if (core.freeBalanceCents < ZERO_CENTS) {
      projectedDepletionDay = currentDay
    } else if (projectedEndOfMonthFreeCents < ZERO_CENTS && averageDailyFreeSpendCents > ZERO_CENTS) {
      const daysUntilDepleted = Number(core.freeBalanceCents / averageDailyFreeSpendCents)
      projectedDepletionDay = Math.min(daysInMonth, currentDay + Math.max(0, daysUntilDepleted))
    }
  }

  const pendingQuarantineCents = sumMoney(
    input.pendingImpulseItems
      .filter((item) => item.status === 'pending')
      .map((item) => toCents(item.amount)),
  )
  const freeBalanceAfterQuarantineCents = core.freeBalanceCents - pendingQuarantineCents

  const remainingFutureGoalCents = core.futureCents > futureSavedThisMonthCents
    ? core.futureCents - futureSavedThisMonthCents
    : ZERO_CENTS

  return {
    monthKey: input.monthKey,
    monthLabel: formatMonthLabelPtBr(input.monthKey),
    isCurrentMonth,
    whatYouHave: {
      baseIncome: fromCents(core.baseMonthlyIncomeCents),
      extraIncome: fromCents(core.extraIncomeCents),
      totalMonthIncome: fromCents(core.monthlyIncomeCents),
      paidFixedBills: fromCents(paidFixedBillsCents),
      pendingFixedBills: fromCents(pendingFixedBillsCents),
      variableSurvivalSpent: fromCents(variableSurvivalSpentCents),
      freeSpent: fromCents(freeSpentCents),
      futureSavedThisMonth: fromCents(futureSavedThisMonthCents),
      totalExecutedOutflow: fromCents(totalExecutedOutflowCents),
      cashInHand: fromCents(cashInHandCents),
      futureReserveTotal: fromCents(futureReserveTotalCents),
      totalTrackedBalance: fromCents(totalTrackedBalanceCents),
      quotaFormula: {
        baseIncome: fromCents(core.baseMonthlyIncomeCents),
        extraIncome: fromCents(core.extraIncomeCents),
        totalIncome: fromCents(core.monthlyIncomeCents),
        titheAmount: fromCents(core.titheCents),
        fixedBillsReserved: fromCents(core.survivalCents),
        futureGoalAmount: fromCents(core.futureCents),
        freeBudget: fromCents(core.freeBudgetCents),
        freeSpentMonth: fromCents(core.freeSpentCents),
        freeRemainingMonth: fromCents(core.freeBalanceCents),
        daysRemaining: core.daysRemaining,
        dailyQuotaTotal: fromCents(core.dailyAllowanceCents),
        freeSpentToday: fromCents(freeSpentTodayCents),
        dailyQuotaAvailableToday: fromCents(dailyQuotaAvailableTodayCents),
        isNegative: core.isFreeBalanceNegative,
      },
    },
    howYouSpent: {
      totalIncome: fromCents(core.monthlyIncomeCents),
      paidFixedBills: fromCents(paidFixedBillsCents),
      variableExpensesTotal: fromCents(variableSurvivalSpentCents + freeSpentCents),
      futureSavedThisMonth: fromCents(futureSavedThisMonthCents),
      totalCommittedOutflow: fromCents(totalExecutedOutflowCents),
      netMonthBalance: fromCents(cashInHandCents),
      byBucket,
      bySubcategory,
      averageDailyFreeSpend: fromCents(averageDailyFreeSpendCents),
      topExpenses,
    },
    whatYouWillHave: {
      bills,
      paidBillsCount,
      totalBillsCount: bills.length,
      paidFixedBills: fromCents(paidFixedBillsCents),
      pendingFixedBills: fromCents(pendingFixedBillsCents),
      nextPendingBill,
      remainingFutureGoal: fromCents(remainingFutureGoalCents),
      plannedEndOfMonthFree: fromCents(core.freeBalanceCents),
      projectedEndOfMonthFree: fromCents(projectedEndOfMonthFreeCents),
      projectedDepletionDay,
      pendingQuarantineTotal: fromCents(pendingQuarantineCents),
      freeBalanceAfterQuarantine: fromCents(freeBalanceAfterQuarantineCents),
      futureProjections: {
        currentReserve: fromCents(futureReserveTotalCents),
        monthlyGoal: fromCents(core.futureCents),
        months3: fromCents(futureReserveTotalCents + core.futureCents * 3n),
        months6: fromCents(futureReserveTotalCents + core.futureCents * 6n),
        months12: fromCents(futureReserveTotalCents + core.futureCents * 12n),
      },
    },
  }
}

export interface DescribedFinancialEvent {
  title: string
  badge: string
  tone: 'positive' | 'neutral' | 'terra'
}

export function describeFinancialEventPtBr(input: {
  eventType: FinancialEventType
  metadata?: Record<string, unknown>
}): DescribedFinancialEvent {
  const meta = input.metadata ?? {}
  switch (input.eventType) {
    case 'income_created':
      return { title: 'Entrada adicionada ao mês', badge: 'Entrada', tone: 'positive' }
    case 'expense_created':
      return { title: 'Gasto registrado', badge: 'Gasto', tone: 'neutral' }
    case 'fixed_bill_paid': {
      const title = typeof meta.title === 'string' && meta.title.trim()
        ? `Conta paga: ${meta.title.trim()}`
        : 'Conta fixa marcada como paga'
      return { title, badge: 'Conta fixa', tone: 'positive' }
    }
    case 'future_contribution':
      return { title: 'Guardado no Pote Futuro', badge: 'Futuro', tone: 'positive' }
    case 'future_withdrawal':
      return { title: 'Retirada da reserva Futuro', badge: 'Retirada', tone: 'terra' }
    case 'quarantine_status_changed': {
      const nextStatus = meta.status === 'bought'
        ? 'Compra confirmada da Quarentena'
        : meta.status === 'cancelled'
        ? 'Impulso evitado na Quarentena'
        : 'Quarentena atualizada'
      return {
        title: nextStatus,
        badge: 'Quarentena',
        tone: meta.status === 'cancelled' ? 'positive' : 'neutral',
      }
    }
    case 'subscription_savings':
      return { title: 'Assinatura cancelada e convertida em reserva', badge: 'Economia', tone: 'positive' }
    case 'bucket_transfer':
      return { title: 'Movimentação sem culpa entre potes', badge: 'Ajuste', tone: 'terra' }
    case 'operation_correction':
      return { title: 'Correção de lançamento', badge: 'Correção', tone: 'neutral' }
    case 'operation_reversal':
      return { title: 'Estorno / cancelamento de pagamento', badge: 'Estorno', tone: 'terra' }
  }
}
