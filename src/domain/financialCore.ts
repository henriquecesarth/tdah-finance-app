import type { IncomeType } from '../types/finance.ts'

/**
 * Monetary values inside the domain are integer cents.
 * BigInt keeps addition, subtraction, multiplication and division deterministic.
 */
export type MoneyCents = bigint
export type DecimalInput = number | string | null | undefined

const ZERO_CENTS = 0n
const CENT_SCALE = 2
const HOUR_SCALE = 2
const PERCENTAGE_SCALE = 2
const ONE_HUNDRED_PERCENT_IN_BASIS_POINTS = 10_000n
const DEFAULT_MONTHLY_HOURS = 220
const DEFAULT_HOURLY_RATE_CENTS = 2_500n

export interface IncomeCalculationInput {
  incomeType?: IncomeType
  monthlyIncomeCents?: MoneyCents
  hourlyRateCents?: MoneyCents
  monthlyHours?: DecimalInput
  fallbackHourlyRateCents?: MoneyCents
}

export interface IncomeCalculation {
  incomeType: IncomeType
  monthlyIncomeCents: MoneyCents
  hourlyRateCents: MoneyCents
  monthlyHours: number
}

export interface FinancialCoreInput extends IncomeCalculationInput {
  extraIncomeCents?: MoneyCents
  survivalExpensesCents?: readonly MoneyCents[]
  futurePercentage?: DecimalInput
  titheEnabled?: boolean
  tithePercentage?: DecimalInput
  freeSpentCents?: MoneyCents
  daysRemaining?: number
}

export interface FinancialCoreResult extends IncomeCalculation {
  baseMonthlyIncomeCents: MoneyCents
  extraIncomeCents: MoneyCents
  survivalCents: MoneyCents
  futureCents: MoneyCents
  titheCents: MoneyCents
  freeBudgetCents: MoneyCents
  freeSpentCents: MoneyCents
  freeBalanceCents: MoneyCents
  dailyAllowanceCents: MoneyCents
  daysRemaining: number
  isFreeBalanceNegative: boolean
}

export interface PurchaseSimulationCents {
  isSimulation: true
  purchaseAmountCents: MoneyCents
  dailyAllowanceBeforeCents: MoneyCents
  canAfford: boolean
  newDailyAllowanceCents: MoneyCents
  differencePerDayCents: MoneyCents
  remainingFreeCents: MoneyCents
  overflowCents: MoneyCents
  daysRemaining: number
}

export type BreathingRoomStatus =
  | 'no_fixed_expenses'
  | 'partially_covered'
  | 'fully_covered'

export interface BreathingRoomInput {
  monthlyIncomeCents?: MoneyCents
  survivalCents?: MoneyCents
  daysInMonth?: number
}

export interface BreathingRoomResult {
  status: BreathingRoomStatus
  hasFixedExpenses: boolean
  isFullyCovered: boolean
  coveredUntilDay: number
  monthlyIncomeCents: MoneyCents
  survivalCents: MoneyCents
}

function powerOfTen(exponent: number): bigint {
  return 10n ** BigInt(exponent)
}

/** Divides integers and rounds ties away from zero. */
function divideRounded(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) return ZERO_CENTS

  const isNegative = numerator < 0n
  const absoluteNumerator = isNegative ? -numerator : numerator
  const quotient = absoluteNumerator / denominator
  const remainder = absoluteNumerator % denominator
  const rounded = remainder * 2n >= denominator ? quotient + 1n : quotient
  return isNegative ? -rounded : rounded
}

/**
 * Parses a decimal without binary floating-point arithmetic.
 * Extra decimal places are rounded to the requested scale, with halves away
 * from zero.
 */
function decimalToScaledInteger(
  value: DecimalInput,
  scale: number,
  fallback: bigint = 0n,
): bigint {
  if (value === null || value === undefined) return fallback
  if (typeof value === 'number' && !Number.isFinite(value)) return fallback

  const text = String(value).trim().replace(',', '.')
  const match = /^([+-]?)(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(text)
  if (!match) return fallback

  const sign = match[1] === '-' ? -1n : 1n
  const integerPart = match[2]
  const fractionPart = match[3] ?? ''
  const exponent = Number(match[4] ?? 0)
  if (!Number.isSafeInteger(exponent)) return fallback

  const coefficient = BigInt(`${integerPart}${fractionPart}`)
  const scaledExponent = exponent - fractionPart.length + scale
  const absoluteScaled = scaledExponent >= 0
    ? coefficient * powerOfTen(scaledExponent)
    : divideRounded(coefficient, powerOfTen(-scaledExponent))

  return sign * absoluteScaled
}

function nonNegative(value: MoneyCents | undefined): MoneyCents {
  return value !== undefined && value > ZERO_CENTS ? value : ZERO_CENTS
}

function normalizeDays(days: number | undefined): number {
  if (days === undefined || !Number.isFinite(days)) return 1
  return Math.max(1, Math.floor(days))
}

function normalizeHours(hours: DecimalInput): { scaled: bigint; value: number } {
  const scaled = decimalToScaledInteger(hours, HOUR_SCALE)
  const safeScaled = scaled > 0n
    ? scaled
    : BigInt(DEFAULT_MONTHLY_HOURS * (10 ** HOUR_SCALE))

  return {
    scaled: safeScaled,
    value: Number(safeScaled) / (10 ** HOUR_SCALE),
  }
}

export function toCents(value: DecimalInput): MoneyCents {
  return decimalToScaledInteger(value, CENT_SCALE)
}

/**
 * Converts domain cents to the legacy UI representation in reais.
 * No monetary arithmetic should be performed after this boundary conversion.
 */
export function fromCents(value: MoneyCents): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError('Valor monetário excede o intervalo seguro da interface.')
  }
  return Number(value) / 100
}

export function sumMoney(values: readonly MoneyCents[]): MoneyCents {
  return values.reduce((total, value) => total + nonNegative(value), ZERO_CENTS)
}

export function sumSignedMoney(values: readonly MoneyCents[]): MoneyCents {
  return values.reduce((total, value) => total + value, ZERO_CENTS)
}

/**
 * Computes progress in basis points (10_000n = 100%) without division by zero.
 */
export function calculateProgressBasisPoints(
  currentCents: MoneyCents,
  targetCents: MoneyCents,
): bigint {
  if (targetCents <= ZERO_CENTS) return ZERO_CENTS
  const safeCurrent = nonNegative(currentCents)
  return divideRounded(
    safeCurrent * ONE_HUNDRED_PERCENT_IN_BASIS_POINTS,
    targetCents,
  )
}

/**
 * Percentages use basis points (0.01%). Missing/invalid values use the supplied
 * fallback; valid values are clamped to the 0%–100% interval.
 */
export function percentageToBasisPoints(
  value: DecimalInput,
  fallbackPercentage: DecimalInput = 0,
): bigint {
  const fallback = decimalToScaledInteger(fallbackPercentage, PERCENTAGE_SCALE)
  const parsed = decimalToScaledInteger(value, PERCENTAGE_SCALE, fallback)
  if (parsed <= 0n) return 0n
  if (parsed >= ONE_HUNDRED_PERCENT_IN_BASIS_POINTS) {
    return ONE_HUNDRED_PERCENT_IN_BASIS_POINTS
  }
  return parsed
}

export function calculatePercentageAmount(
  amountCents: MoneyCents,
  percentage: DecimalInput,
  fallbackPercentage: DecimalInput = 0,
): MoneyCents {
  const safeAmount = nonNegative(amountCents)
  const basisPoints = percentageToBasisPoints(percentage, fallbackPercentage)
  return divideRounded(
    safeAmount * basisPoints,
    ONE_HUNDRED_PERCENT_IN_BASIS_POINTS,
  )
}

export function calculateIncome(input: IncomeCalculationInput): IncomeCalculation {
  const incomeType = input.incomeType ?? 'fixed'
  const monthlyHours = normalizeHours(input.monthlyHours)
  const providedMonthlyIncome = nonNegative(input.monthlyIncomeCents)
  const providedHourlyRate = nonNegative(input.hourlyRateCents)

  const variableMonthlyIncome = providedHourlyRate > 0n
    ? divideRounded(
        providedHourlyRate * monthlyHours.scaled,
        powerOfTen(HOUR_SCALE),
      )
    : ZERO_CENTS

  const monthlyIncomeCents = incomeType === 'variable_hourly'
    ? variableMonthlyIncome
    : providedMonthlyIncome

  const fallbackHourlyRate = input.fallbackHourlyRateCents === undefined
    ? DEFAULT_HOURLY_RATE_CENTS
    : nonNegative(input.fallbackHourlyRateCents)
  const derivedHourlyRate = monthlyIncomeCents > 0n
    ? divideRounded(
        monthlyIncomeCents * powerOfTen(HOUR_SCALE),
        monthlyHours.scaled,
      )
    : fallbackHourlyRate

  return {
    incomeType,
    monthlyIncomeCents,
    hourlyRateCents: providedHourlyRate > 0n ? providedHourlyRate : derivedHourlyRate,
    monthlyHours: monthlyHours.value,
  }
}

export function calculateDailyAllowance(
  freeBalanceCents: MoneyCents,
  daysRemaining: number,
): MoneyCents {
  if (freeBalanceCents <= 0n) return ZERO_CENTS
  return divideRounded(freeBalanceCents, BigInt(normalizeDays(daysRemaining)))
}

export function calculateFinancialCore(input: FinancialCoreInput): FinancialCoreResult {
  const baseIncome = calculateIncome(input)
  const extraIncomeCents = nonNegative(input.extraIncomeCents)
  const effectiveMonthlyIncomeCents = baseIncome.monthlyIncomeCents + extraIncomeCents
  const survivalCents = sumMoney(input.survivalExpensesCents ?? [])
  const titheCents = input.titheEnabled
    ? calculatePercentageAmount(effectiveMonthlyIncomeCents, input.tithePercentage, 10)
    : ZERO_CENTS
  const futureCents = calculatePercentageAmount(
    effectiveMonthlyIncomeCents,
    input.futurePercentage,
  )
  const rawFreeBudget = effectiveMonthlyIncomeCents
    - titheCents
    - survivalCents
    - futureCents
  const freeBudgetCents = rawFreeBudget > 0n ? rawFreeBudget : ZERO_CENTS
  const freeSpentCents = nonNegative(input.freeSpentCents)
  const freeBalanceCents = freeBudgetCents - freeSpentCents
  const daysRemaining = normalizeDays(input.daysRemaining)

  return {
    ...baseIncome,
    baseMonthlyIncomeCents: baseIncome.monthlyIncomeCents,
    extraIncomeCents,
    monthlyIncomeCents: effectiveMonthlyIncomeCents,
    survivalCents,
    futureCents,
    titheCents,
    freeBudgetCents,
    freeSpentCents,
    freeBalanceCents,
    dailyAllowanceCents: calculateDailyAllowance(freeBalanceCents, daysRemaining),
    daysRemaining,
    isFreeBalanceNegative: freeBalanceCents < 0n,
  }
}

export function simulatePurchaseImpact(
  amountCents: MoneyCents,
  currentDailyAllowanceCents: MoneyCents,
  daysRemaining: number,
): PurchaseSimulationCents {
  const safeDays = normalizeDays(daysRemaining)
  const safeAmount = nonNegative(amountCents)
  const safeDailyAllowance = nonNegative(currentDailyAllowanceCents)
  const remainingFreeCents = (safeDailyAllowance * BigInt(safeDays)) - safeAmount
  const newDailyAllowanceCents = calculateDailyAllowance(remainingFreeCents, safeDays)

  return {
    isSimulation: true,
    purchaseAmountCents: safeAmount,
    dailyAllowanceBeforeCents: safeDailyAllowance,
    canAfford: remainingFreeCents >= 0n,
    newDailyAllowanceCents,
    differencePerDayCents: safeDailyAllowance - newDailyAllowanceCents,
    remainingFreeCents,
    overflowCents: remainingFreeCents < 0n ? -remainingFreeCents : ZERO_CENTS,
    daysRemaining: safeDays,
  }
}

export function calculateBreathingRoomCents(
  input: BreathingRoomInput,
): BreathingRoomResult {
  const safeIncome = nonNegative(input.monthlyIncomeCents)
  const safeSurvival = nonNegative(input.survivalCents)
  const safeDays = normalizeDays(input.daysInMonth)

  if (safeSurvival <= ZERO_CENTS) {
    return {
      status: 'no_fixed_expenses',
      hasFixedExpenses: false,
      isFullyCovered: false,
      coveredUntilDay: 0,
      monthlyIncomeCents: safeIncome,
      survivalCents: ZERO_CENTS,
    }
  }

  if (safeIncome >= safeSurvival) {
    return {
      status: 'fully_covered',
      hasFixedExpenses: true,
      isFullyCovered: true,
      coveredUntilDay: safeDays,
      monthlyIncomeCents: safeIncome,
      survivalCents: safeSurvival,
    }
  }

  const rawCoveredDays = (safeIncome * BigInt(safeDays)) / safeSurvival
  const coveredUntilDay = Math.max(0, Math.min(safeDays, Number(rawCoveredDays)))

  return {
    status: 'partially_covered',
    hasFixedExpenses: true,
    isFullyCovered: false,
    coveredUntilDay,
    monthlyIncomeCents: safeIncome,
    survivalCents: safeSurvival,
  }
}
