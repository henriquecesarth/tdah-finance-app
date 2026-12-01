import {
  calculateProgressBasisPoints,
  sumSignedMoney,
  toCents,
  type DecimalInput,
  type MoneyCents,
} from './financialCore.ts'

export type BucketMode = 'spending' | 'accumulation' | 'allocation'
export type BucketTone = 'empty' | 'neutral' | 'positive' | 'complete' | 'danger'

export interface EvaluateBucketProgressInput {
  id: string
  currentCents: MoneyCents
  limitCents: MoneyCents
}

export interface BucketProgressState {
  mode: BucketMode
  isEmpty: boolean
  isDanger: boolean
  tone: BucketTone
  progressBasisPoints: bigint
  progressPercent: number
  barPercent: number
  primaryAmountCents: MoneyCents
  statusText: string
  emptyInvite: string | null
}

const DANGER_THRESHOLD_BASIS_POINTS = 8_500n
const ONE_HUNDRED_PERCENT_BASIS_POINTS = 10_000n

function nonNegativeCents(value: MoneyCents): MoneyCents {
  return value > 0n ? value : 0n
}

function resolveBucketMode(bucketId: string): BucketMode {
  if (bucketId === 'future') return 'accumulation'
  if (bucketId === 'tithe') return 'allocation'
  return 'spending'
}

function getEmptyInvite(bucketId: string): string {
  switch (bucketId) {
    case 'survival':
      return 'Cadastre suas contas fixas em Ajustes'
    case 'future':
      return 'Defina sua meta de reserva em Ajustes'
    case 'free':
      return 'Ajuste sua renda e contas em Ajustes'
    case 'tithe':
      return 'Defina o percentual de contribuição em Ajustes'
    default:
      return 'Defina uma meta para este pote em Ajustes'
  }
}

function basisPointsToWholePercent(basisPoints: bigint): number {
  if (basisPoints <= 0n) return 0
  return Number((basisPoints + 50n) / 100n)
}

/**
 * Evaluates display progress for spending, accumulation (`future`), and allocation (`tithe`) buckets.
 * Zero-limit buckets return a non-error empty state without dividing by zero.
 */
export function evaluateBucketProgress(
  input: EvaluateBucketProgressInput,
): BucketProgressState {
  const mode = resolveBucketMode(input.id)
  const safeCurrent = nonNegativeCents(input.currentCents)
  const safeLimit = nonNegativeCents(input.limitCents)

  if (safeLimit <= 0n) {
    return {
      mode,
      isEmpty: true,
      isDanger: false,
      tone: 'empty',
      progressBasisPoints: 0n,
      progressPercent: 0,
      barPercent: 0,
      primaryAmountCents: 0n,
      statusText: '⚙️ Toque para configurar em Ajustes',
      emptyInvite: getEmptyInvite(input.id),
    }
  }

  if (mode === 'allocation') {
    return {
      mode,
      isEmpty: false,
      isDanger: false,
      tone: 'complete',
      progressBasisPoints: ONE_HUNDRED_PERCENT_BASIS_POINTS,
      progressPercent: 100,
      barPercent: 100,
      primaryAmountCents: safeLimit,
      statusText: 'separado com gratidão 🌿',
      emptyInvite: null,
    }
  }

  const progressBasisPoints = calculateProgressBasisPoints(safeCurrent, safeLimit)
  const progressPercent = basisPointsToWholePercent(progressBasisPoints)
  const barPercent = Math.min(progressPercent, 100)

  if (mode === 'accumulation') {
    if (safeCurrent <= 0n) {
      return {
        mode,
        isEmpty: false,
        isDanger: false,
        tone: 'neutral',
        progressBasisPoints,
        progressPercent,
        barPercent,
        primaryAmountCents: safeCurrent,
        statusText: '🌱 Comece no seu ritmo',
        emptyInvite: null,
      }
    }

    if (progressBasisPoints >= ONE_HUNDRED_PERCENT_BASIS_POINTS) {
      return {
        mode,
        isEmpty: false,
        isDanger: false,
        tone: 'complete',
        progressBasisPoints,
        progressPercent,
        barPercent,
        primaryAmountCents: safeCurrent,
        statusText: '✨ Meta do mês alcançada!',
        emptyInvite: null,
      }
    }

    return {
      mode,
      isEmpty: false,
      isDanger: false,
      tone: 'positive',
      progressBasisPoints,
      progressPercent,
      barPercent,
      primaryAmountCents: safeCurrent,
      statusText: `🌱 ${progressPercent}% da meta guardada`,
      emptyInvite: null,
    }
  }

  const remainingCents = safeLimit > safeCurrent ? safeLimit - safeCurrent : 0n
  const isDanger = progressBasisPoints > DANGER_THRESHOLD_BASIS_POINTS

  return {
    mode,
    isEmpty: false,
    isDanger,
    tone: isDanger ? 'danger' : 'neutral',
    progressBasisPoints,
    progressPercent,
    barPercent,
    primaryAmountCents: remainingCents,
    statusText: isDanger ? `🍁 ${barPercent}% utilizado — cuidado!` : '',
    emptyInvite: null,
  }
}

export interface FutureContributionLike {
  amount: DecimalInput
  createdAt: string
}

/**
 * Calculates the net amount saved for `future` in the reference calendar month (in cents).
 * Falls back to transaction-derived `future` spending only when no contribution rows exist this month.
 */
export function calculateMonthlyFutureSavedCents(
  contributions: readonly FutureContributionLike[],
  fallbackTransactionFutureCents: MoneyCents = 0n,
  referenceDate: Date = new Date(),
): MoneyCents {
  const targetYear = referenceDate.getFullYear()
  const targetMonth = referenceDate.getMonth()

  const monthAmounts: MoneyCents[] = []
  for (const item of contributions) {
    const parsedDate = new Date(item.createdAt)
    if (Number.isNaN(parsedDate.getTime())) continue
    if (
      parsedDate.getFullYear() === targetYear
      && parsedDate.getMonth() === targetMonth
    ) {
      monthAmounts.push(toCents(item.amount))
    }
  }

  if (monthAmounts.length === 0) {
    return nonNegativeCents(fallbackTransactionFutureCents)
  }

  return nonNegativeCents(sumSignedMoney(monthAmounts))
}
