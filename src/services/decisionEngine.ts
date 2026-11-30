import {
  fromCents,
  simulatePurchaseImpact,
  toCents,
} from '../domain/financialCore.ts'

export interface PurchaseSimulation {
  isSimulation: true
  purchaseAmount: number
  dailyAllowanceBefore: number
  dailyAllowanceAfter: number
  differencePerDay: number
  daysRemaining: number
  canAfford: boolean
  remainingFreeTotal: number
  overflowAmount: number
}

/**
 * Produces a deterministic purchase projection.
 * This boundary has no repository, browser storage or financial command access.
 */
export function simulatePurchase(
  amount: number,
  currentDailyAllowance: number,
  daysLeftInMonth: number,
): PurchaseSimulation {
  const result = simulatePurchaseImpact(
    toCents(amount),
    toCents(currentDailyAllowance),
    daysLeftInMonth,
  )

  return {
    isSimulation: result.isSimulation,
    purchaseAmount: fromCents(result.purchaseAmountCents),
    dailyAllowanceBefore: fromCents(result.dailyAllowanceBeforeCents),
    dailyAllowanceAfter: fromCents(result.newDailyAllowanceCents),
    differencePerDay: fromCents(result.differencePerDayCents),
    daysRemaining: result.daysRemaining,
    canAfford: result.canAfford,
    remainingFreeTotal: fromCents(result.remainingFreeCents),
    overflowAmount: fromCents(result.overflowCents),
  }
}
