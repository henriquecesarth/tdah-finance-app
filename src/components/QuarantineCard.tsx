import { Clock, ChevronRight, ShoppingBag } from 'lucide-react'
import type { ImpulseItem } from '../types/finance'

interface QuarantineCardProps {
  items: ImpulseItem[]
  onViewAll?: () => void
}

function formatCurrency(value: number) {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function getTimeRemaining(unlocksAt: string): string {
  const diff = new Date(unlocksAt).getTime() - Date.now()
  if (diff <= 0) return 'Liberado! 🌼'
  const hours = Math.floor(diff / (1000 * 60 * 60))
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60))
  return `${hours}h ${minutes}min`
}

export function QuarantineCard({ items, onViewAll }: QuarantineCardProps) {
  const pendingItems = items.filter((i) => i.status === 'pending')
  const count = pendingItems.length

  if (count === 0) return null

  const firstItem = pendingItems[0]

  return (
    <section aria-label="Quarentena de compras por impulso" className="px-5 mt-4">
      <button
        id="btn-quarantine"
        onClick={onViewAll}
        aria-label={`${count} ${count === 1 ? 'item' : 'itens'} aguardando liberação na quarentena`}
        className="w-full text-left rounded-2xl overflow-hidden border shadow-theme-card active:scale-[0.98] transition-all duration-200 focus-visible:ring-2 focus-visible:outline-none"
        style={{
          background:   'var(--color-terra-light)',
          borderColor:  'var(--color-terra)',
          outlineColor: 'var(--color-terra)',
        }}
      >
        <div className="p-4">
          {/* Header */}
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div
                className="w-8 h-8 rounded-xl flex items-center justify-center"
                style={{ background: 'rgba(221,161,94,0.2)' }}
              >
                <ShoppingBag size={16} style={{ color: 'var(--color-terra-text)' }} />
              </div>
              <span
                className="text-sm font-bold font-sans"
                style={{ color: 'var(--color-terra-text)' }}
              >
                Quarentena 48h 🧺
              </span>
            </div>

            {/* Badge + chevron */}
            <div className="flex items-center gap-2">
              <span
                className="min-w-[22px] h-[22px] px-1.5 text-xs font-bold rounded-full border flex items-center justify-center leading-none"
                aria-hidden="true"
                style={{
                  background: 'var(--color-surface)',
                  color: 'var(--color-terra-text)',
                  borderColor: 'var(--color-terra)',
                }}
              >
                {count}
              </span>
              <ChevronRight size={16} style={{ color: 'var(--color-terra-text)' }} />
            </div>
          </div>

          {/* First item preview */}
          <div
            className="flex items-center justify-between rounded-xl border px-3 py-2.5"
            style={{ background: 'var(--color-surface)', borderColor: 'var(--color-border)' }}
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-theme-primary truncate font-sans">
                {firstItem.title}
              </p>
              <p className="text-xs text-theme-secondary mt-0.5 font-sans">
                {formatCurrency(firstItem.amount)}
              </p>
            </div>
            <div className="flex items-center gap-1.5 ml-3 shrink-0">
              <Clock size={12} style={{ color: 'var(--color-terra)' }} />
              <span
                className="text-xs font-bold font-sans"
                style={{ color: 'var(--color-terra-text)' }}
              >
                {getTimeRemaining(firstItem.unlocksAt)}
              </span>
            </div>
          </div>

          {count > 1 && (
            <p
              className="text-xs mt-2 text-center font-sans"
              style={{ color: 'var(--color-terra-text)' }}
            >
              +{count - 1} {count - 1 === 1 ? 'outro item' : 'outros itens'} aguardando
            </p>
          )}
        </div>
      </button>
    </section>
  )
}
