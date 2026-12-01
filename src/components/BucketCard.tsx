import { Heart, Home, TrendingUp, Sparkles } from 'lucide-react'
import type { Bucket } from '../types/finance'
import { evaluateBucketProgress } from '../domain/bucketProgress'
import { fromCents, toCents } from '../domain/financialCore'

interface BucketCardProps {
  bucket: Bucket
  onClick?: () => void
}

const iconMap = {
  Home,
  TrendingUp,
  Sparkles,
  Heart,
} as const

type IconName = keyof typeof iconMap

// Maps semantic accent names → CSS variable pairs for theme-aware coloring
const accentMap: Record<
  Bucket['colorClass'],
  {
    bg: string
    border: string
    text: string
    iconBg: string
    fill: string
  }
> = {
  terra: {
    bg:     'var(--color-terra-light)',
    border: 'var(--color-terra)',
    text:   'var(--color-terra-text)',
    iconBg: 'rgba(221,161,94,0.18)',
    fill:   'var(--color-terra)',
  },
  gold: {
    bg:     'var(--color-gold-light)',
    border: 'var(--color-gold)',
    text:   'var(--color-gold-text)',
    iconBg: 'rgba(201,168,76,0.18)',
    fill:   'var(--color-gold)',
  },
  rose: {
    bg:     'var(--color-rose-light)',
    border: 'var(--color-rose)',
    text:   'var(--color-rose-text)',
    iconBg: 'rgba(244,172,183,0.3)',
    fill:   'var(--color-rose)',
  },
  sage: {
    bg:     'var(--color-sage-light)',
    border: 'var(--color-sage)',
    text:   'var(--color-sage-text)',
    iconBg: 'rgba(135,169,107,0.18)',
    fill:   'var(--color-sage)',
  },
}

function formatCurrency(value: number) {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export function BucketCard({ bucket, onClick }: BucketCardProps) {
  const Icon = iconMap[bucket.iconName as IconName] ?? Home
  const accent = accentMap[bucket.colorClass]
  const state = evaluateBucketProgress({
    id: bucket.id,
    currentCents: toCents(bucket.spent),
    limitCents: toCents(bucket.limit),
  })
  const primaryDisplay = formatCurrency(fromCents(state.primaryAmountCents))
  const ariaSummary = state.isEmpty
    ? `Pote ${bucket.label}: sem meta definida. ${state.emptyInvite ?? ''}`
    : state.mode === 'accumulation'
    ? `Pote ${bucket.label}: ${primaryDisplay} guardados de ${formatCurrency(bucket.limit)}`
    : state.mode === 'allocation'
    ? `Pote ${bucket.label}: ${primaryDisplay} separados`
    : `Pote ${bucket.label}: ${primaryDisplay} restantes`

  const subtitle = state.isEmpty
    ? state.emptyInvite
    : state.mode === 'allocation'
    ? state.statusText
    : state.mode === 'accumulation'
    ? `guardados de ${formatCurrency(bucket.limit)} no mês`
    : `de ${formatCurrency(bucket.limit)} no mês`

  const barFill = state.isDanger
    ? 'var(--color-danger)'
    : state.mode === 'accumulation' && state.tone === 'complete'
    ? 'var(--color-sage)'
    : accent.fill

  return (
    <button
      id={`bucket-${bucket.id}`}
      aria-label={ariaSummary}
      onClick={onClick}
      className="relative w-full text-left p-4 rounded-2xl overflow-hidden border shadow-theme-card active:scale-[0.98] transition-all duration-200 focus-visible:ring-2 focus-visible:outline-none"
      style={{
        background:   accent.bg,
        borderColor:  accent.border,
        outlineColor: accent.border,
      }}
    >
      {/* Header row */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2.5">
          <div
            className="w-8 h-8 rounded-xl flex items-center justify-center"
            style={{ background: accent.iconBg }}
          >
            <Icon size={16} style={{ color: accent.text }} />
          </div>
          <span className="text-sm font-bold text-theme-primary font-sans">
            {bucket.label}
          </span>
        </div>
        <span className="text-xl" aria-hidden="true">{bucket.emoji}</span>
      </div>

      {/* Headline amount */}
      <p className="text-2xl font-bold text-theme-primary leading-none mb-0.5" style={{ fontFamily: 'var(--font-display)' }}>
        {state.isEmpty ? 'Sem meta' : primaryDisplay}
      </p>
      <p className="text-xs text-theme-secondary mb-3 font-sans">
        {subtitle}
      </p>

      {/* Progress bar */}
      <div
        className="h-2 rounded-full overflow-hidden"
        style={{ background: 'var(--color-border)' }}
      >
        <div
          className="h-full rounded-full transition-all duration-700"
          style={{
            width: `${state.barPercent}%`,
            background: barFill,
          }}
        />
      </div>

      {/* Status message */}
      {state.isDanger ? (
        <p className="text-xs text-theme-danger mt-1.5 font-semibold font-sans">
          {state.statusText}
        </p>
      ) : (state.isEmpty || state.mode === 'accumulation') && state.statusText ? (
        <p
          className="text-xs mt-1.5 font-semibold font-sans"
          style={{ color: state.mode === 'accumulation' && state.tone === 'complete' ? 'var(--color-sage-text)' : accent.text }}
        >
          {state.statusText}
        </p>
      ) : null}
    </button>
  )
}
