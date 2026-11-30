import type { UserProfile } from '../../types/finance'

interface TransactionCostBadgeProps {
  amount: number
  profile: UserProfile | null
}

/** A quiet, awareness-focused estimate of the cost of a purchase. */
export function TransactionCostBadge({ amount, profile }: TransactionCostBadgeProps) {
  if (!profile || amount <= 0) return null

  if (profile.incomeType === 'sporadic') {
    const monthlyIncome = profile.monthlyIncome
    if (monthlyIncome <= 0) return null
    const percentage = (amount / monthlyIncome) * 100
    const formatted = percentage < 1 ? percentage.toFixed(1).replace('.', ',') : Math.round(percentage).toString()
    return <span className="text-[11px] font-medium" style={{ color: '#786C60' }}>📊 {formatted}% da renda do mês</span>
  }

  if (profile.hourlyRate <= 0) return null
  const hours = amount / profile.hourlyRate
  if (hours < 1) {
    const minutes = Math.max(1, Math.round(hours * 60))
    return <span className="text-[11px] font-medium" style={{ color: '#786C60' }}>⏱️ {minutes} min de trabalho</span>
  }
  return <span className="text-[11px] font-medium" style={{ color: '#786C60' }}>⏱️ {hours.toFixed(1).replace('.', ',')}h de trabalho</span>
}
