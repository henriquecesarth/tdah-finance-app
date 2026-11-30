import { Leaf, AlertCircle, Calendar } from 'lucide-react'
import type { DailyBudget } from '../types/finance'

interface ThermometerCardProps {
  budget: DailyBudget
  onOpenAdjustModal?: () => void
}

function formatCurrency(value: number) {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export function ThermometerCard({ budget, onOpenAdjustModal }: ThermometerCardProps) {
  const isNegative = Boolean(budget.isNegative)
  const total = budget.total > 0 ? budget.total : 1
  const available = Math.max(budget.available, 0)
  const spent = Math.min(budget.spent, total)

  const usedPct = Math.min((spent / total) * 100, 100)
  const availablePct = isNegative ? 0 : Math.max(100 - usedPct, 0)

  // Color logic using CSS variables — theme-aware
  const barFillStyle = isNegative
    ? { background: 'var(--color-danger)' }
    : availablePct > 40
    ? { background: 'var(--color-sage)' }
    : availablePct > 15
    ? { background: 'var(--color-terra)' }
    : { background: 'var(--color-danger)' }

  const badgeStyle = isNegative
    ? {
        background: 'var(--color-terra-light)',
        color: 'var(--color-terra-text)',
        borderColor: 'var(--color-terra)',
      }
    : availablePct > 40
    ? {
        background: 'var(--color-sage-light)',
        color: 'var(--color-sage-text)',
        borderColor: 'var(--color-sage)',
      }
    : availablePct > 15
    ? {
        background: 'var(--color-terra-light)',
        color: 'var(--color-terra-text)',
        borderColor: 'var(--color-terra)',
      }
    : {
        background: 'var(--color-terra-light)',
        color: 'var(--color-terra-text)',
        borderColor: 'var(--color-terra)',
      }

  const statusLabel = isNegative
    ? '🌾 O mês ficou agitado? Imprevistos acontecem!'
    : availablePct > 40
    ? '🌿 Tranquila! Ainda tem espaço no mês.'
    : availablePct > 15
    ? '🍂 Cuidado! Chegando perto do limite.'
    : '🍁 Limite próximo do fim!'

  return (
    <section
      aria-label="Termômetro de dinheiro"
      className="mx-5 mt-4 rounded-3xl border border-theme shadow-theme-card overflow-hidden"
      style={{ background: 'var(--color-surface)' }}
    >
      <div className="p-6">
        {/* Header row */}
        <div className="flex items-center justify-between mb-3">
          <p className="text-xs font-semibold text-theme-muted uppercase tracking-widest font-sans">
            Disponível para gastar hoje
          </p>
          {budget.daysRemainingInMonth && (
            <div className="flex items-center gap-1 text-[11px] font-semibold text-theme-secondary font-sans">
              <Calendar size={12} />
              <span>{budget.daysRemainingInMonth}d restantes</span>
            </div>
          )}
        </div>

        {/* Value + Badge */}
        <div className="flex items-end gap-3 mb-5">
          <span
            className="text-5xl font-bold text-theme-primary leading-none tracking-tight"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {formatCurrency(available)}
          </span>
          <div
            className="flex items-center gap-1 mb-1 rounded-full px-2.5 py-1 border text-xs font-bold"
            style={badgeStyle}
          >
            {isNegative ? <AlertCircle size={12} /> : <Leaf size={10} />}
            <span>{isNegative ? 'Sem saldo' : `${availablePct.toFixed(0)}% livre`}</span>
          </div>
        </div>

        {/* Battery Progress Bar */}
        <div className="space-y-2.5">
          <div
            role="progressbar"
            aria-valuenow={Math.round(usedPct)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`${Math.round(usedPct)}% da cota diária utilizada`}
            className="relative h-4 rounded-full overflow-hidden"
            style={{ background: 'var(--color-surface-alt)' }}
          >
            {/* Used (left side — dimmed) */}
            <div
              className="absolute inset-y-0 left-0 transition-all duration-700"
              style={{
                width: `${usedPct}%`,
                background: 'var(--color-border)',
              }}
            />
            {/* Available (right side — bright) */}
            <div
              className="absolute inset-y-0 right-0 rounded-full transition-all duration-700"
              style={{ width: `${availablePct}%`, ...barFillStyle }}
            >
              {/* Top shine */}
              <div
                className="absolute inset-0 rounded-full"
                style={{
                  background: 'linear-gradient(to bottom, rgba(255,255,255,0.25) 0%, transparent 100%)',
                }}
              />
            </div>
          </div>

          {/* Labels */}
          <div className="flex justify-between items-center">
            <span className="text-xs text-theme-muted font-sans">{statusLabel}</span>
            <span className="text-xs text-theme-secondary font-sans font-bold">
              {formatCurrency(budget.total)} / dia
            </span>
          </div>

          {(isNegative || available === 0) && onOpenAdjustModal && (
            <button
              type="button"
              onClick={onOpenAdjustModal}
              className="w-full mt-3 py-2.5 px-4 rounded-xl bg-theme-terra-light border border-theme-terra/40 text-theme-terra-text font-bold text-xs hover:bg-theme-terra-light/80 active:scale-[0.98] transition-all flex items-center justify-center gap-1.5"
            >
              <Leaf size={14} />
              <span>Reorganizar Sem Culpa 🌿</span>
            </button>
          )}
        </div>
      </div>

      {/* Decorative bottom strip */}
      <div
        className="h-1"
        style={
          isNegative
            ? { background: 'var(--color-danger)' }
            : availablePct > 40
            ? { background: 'var(--color-sage)' }
            : availablePct > 15
            ? { background: 'var(--color-terra)' }
            : { background: 'var(--color-danger)' }
        }
      />
    </section>
  )
}
