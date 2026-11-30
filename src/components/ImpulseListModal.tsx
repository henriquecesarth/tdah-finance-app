/**
 * ImpulseListModal.tsx — Quarentena de Compras por Impulso
 *
 * Exibe todos os itens em quarentena 48h com:
 * - Cronômetro regressivo ao vivo
 * - Calculador "quantas horas de trabalho vale?"
 * - Botão "Ainda quero" (ativo apenas após 48h)
 * - Botão "Desisti — Economizado!" (sempre disponível)
 */

import { useState, useEffect, useCallback } from 'react'
import {
  X,
  ShoppingBag,
  TrendingDown,
  CheckCircle,
  Lock,
  Unlock,
  Leaf,
  AlertCircle,
} from 'lucide-react'
import { updateImpulseItemStatus } from '../services/financeService'
import type { ImpulseItem, UserProfile } from '../types/finance'

// ─────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────

/** Assumed hourly wage fallback */
const HOURLY_WAGE_BRL = 25

// ─────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────

function formatCurrency(value: number) {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function getCountdown(unlocksAt: string): { label: string; unlocked: boolean } {
  const diff = new Date(unlocksAt).getTime() - Date.now()
  if (diff <= 0) return { label: 'Liberado! 🌼', unlocked: true }

  const totalSecs = Math.floor(diff / 1000)
  const h = Math.floor(totalSecs / 3600)
  const m = Math.floor((totalSecs % 3600) / 60)
  const s = totalSecs % 60

  return {
    label: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`,
    unlocked: false,
  }
}

// ─────────────────────────────────────────────────────────────
// Live Countdown Hook
// ─────────────────────────────────────────────────────────────

function useLiveCountdown(unlocksAt: string) {
  const [state, setState] = useState(() => getCountdown(unlocksAt))

  useEffect(() => {
    if (state.unlocked) return
    const id = setInterval(() => {
      const next = getCountdown(unlocksAt)
      setState(next)
      if (next.unlocked) clearInterval(id)
    }, 1000)
    return () => clearInterval(id)
  }, [unlocksAt, state.unlocked])

  return state
}

// ─────────────────────────────────────────────────────────────
// Single Impulse Item Card
// ─────────────────────────────────────────────────────────────

interface ImpulseCardProps {
  item: ImpulseItem
  onUpdate: (id: string, status: 'bought' | 'cancelled') => void
  isUpdating: boolean
  profile?: UserProfile | null
}

function ImpulseCard({ item, onUpdate, isUpdating, profile }: ImpulseCardProps) {
  const { label: countdown, unlocked } = useLiveCountdown(item.unlocksAt)

  const isSporadic = profile?.incomeType === 'sporadic'
  const monthlyIncome = profile?.monthlyIncome ?? 0
  const monthlyHours = profile?.monthlyHours ?? profile?.workHoursPerMonth ?? 220
  const hourlyRate = profile?.hourlyRate && profile.hourlyRate > 0 ? profile.hourlyRate : HOURLY_WAGE_BRL

  const workHoursNum = item.amount / hourlyRate
  const workHoursText =
    workHoursNum < 1
      ? `${Math.round(workHoursNum * 60)} min`
      : `${workHoursNum.toFixed(1)}h`

  const sporadicPct =
    monthlyIncome > 0 ? ((item.amount / monthlyIncome) * 100).toFixed(1) : '0'

  // Progress toward unlock (0→1)
  const quarantineDuration = 48 * 60 * 60 * 1000
  const elapsed = Date.now() - (new Date(item.unlocksAt).getTime() - quarantineDuration)
  const progress = Math.min(Math.max(elapsed / quarantineDuration, 0), 1)

  return (
    <div
      className="rounded-2xl border border-theme overflow-hidden"
      style={{ background: 'var(--color-surface)' }}
    >
      {/* Progress bar at top — drains from terra to sage over 48h */}
      <div
        className="h-1"
        style={{ background: 'var(--color-border)' }}
      >
        <div
          className="h-full transition-all"
          style={{
            width: `${progress * 100}%`,
            background: unlocked ? 'var(--color-sage)' : 'var(--color-terra)',
          }}
        />
      </div>

      <div className="p-4 space-y-4">
        {/* Header: title + amount */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <p className="font-bold text-theme-primary text-base font-sans leading-snug">
              {item.title}
            </p>
            <p
              className="text-xl font-bold mt-0.5"
              style={{ fontFamily: 'var(--font-display)', color: 'var(--color-terra-text)' }}
            >
              {formatCurrency(item.amount)}
            </p>
          </div>
          <div
            className="shrink-0 w-10 h-10 rounded-xl flex items-center justify-center"
            style={{ background: 'var(--color-terra-light)' }}
          >
            <ShoppingBag size={20} style={{ color: 'var(--color-terra)' }} />
          </div>
        </div>

        {/* Countdown */}
        <div
          className="flex items-center justify-between rounded-xl px-3 py-2.5"
          style={{
            background: unlocked ? 'var(--color-sage-light)' : 'var(--color-surface-alt)',
            border: `1px solid ${unlocked ? 'var(--color-sage)' : 'var(--color-border)'}`,
          }}
        >
          <div className="flex items-center gap-2">
            {unlocked
              ? <Unlock size={14} style={{ color: 'var(--color-sage)' }} />
              : <Lock size={14} style={{ color: 'var(--color-terra)' }} />
            }
            <span
              className="text-xs font-semibold font-sans uppercase tracking-wide"
              style={{ color: unlocked ? 'var(--color-sage-text)' : 'var(--color-terra-text)' }}
            >
              {unlocked ? 'Pronto para decidir' : 'Liberação em'}
            </span>
          </div>
          <span
            className="text-base font-bold tabular-nums"
            style={{
              fontFamily: 'var(--font-display)',
              color: unlocked ? 'var(--color-sage-text)' : 'var(--color-terra-text)',
            }}
          >
            {countdown}
          </span>
        </div>

        {/* Dynamic Equivalency calculation */}
        <div
          className="flex items-center gap-2 rounded-xl px-3 py-2.5"
          style={{ background: 'var(--color-surface-alt)', border: '1px solid var(--color-border)' }}
        >
          <TrendingDown size={14} style={{ color: 'var(--color-text-muted)' }} />
          {isSporadic ? (
            <p className="text-xs text-theme-secondary font-sans">
              Essa compra representa{' '}
              <span className="font-bold text-theme-primary">{sporadicPct}%</span>
              {' '}de todo o seu dinheiro disponível no mês!
            </p>
          ) : (
            <p className="text-xs text-theme-secondary font-sans">
              Isso equivale a{' '}
              <span className="font-bold text-theme-primary">{workHoursText}</span>
              {' '}do seu trabalho (baseado em {monthlyHours}h/mês).
            </p>
          )}
        </div>

        {/* Action buttons */}
        <div className="flex gap-2">
          {/* Cancel — always available */}
          <button
            id={`btn-impulse-cancel-${item.id}`}
            onClick={() => onUpdate(item.id, 'cancelled')}
            disabled={isUpdating}
            className="flex-1 py-3 rounded-xl font-bold text-sm font-sans active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-1.5"
            style={{
              background:   'var(--color-sage-light)',
              border:       '1px solid var(--color-sage)',
              color:        'var(--color-sage-text)',
            }}
          >
            <Leaf size={14} />
            Desisti! 💰
          </button>

          {/* Buy — only after 48h */}
          <button
            id={`btn-impulse-buy-${item.id}`}
            onClick={() => onUpdate(item.id, 'bought')}
            disabled={isUpdating || !unlocked}
            className="flex-1 py-3 rounded-xl font-bold text-sm font-sans active:scale-95 transition-all disabled:opacity-40 flex items-center justify-center gap-1.5"
            style={{
              background: unlocked ? 'var(--color-terra)' : 'var(--color-surface-alt)',
              border:     `1px solid ${unlocked ? 'var(--color-terra)' : 'var(--color-border)'}`,
              color:      unlocked ? '#fff' : 'var(--color-text-muted)',
              cursor:     unlocked ? 'pointer' : 'not-allowed',
            }}
            title={unlocked ? undefined : 'Disponível após a quarentena de 48h'}
          >
            {unlocked
              ? <><Unlock size={14} /> Ainda quero</>
              : <><Lock size={14} /> Ainda quero</>
            }
          </button>
        </div>

        {!unlocked && (
          <p className="text-xs text-theme-muted text-center font-sans">
            💡 O botão "Ainda quero" desbloqueia após 48h de reflexão
          </p>
        )}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// Empty state
// ─────────────────────────────────────────────────────────────

function EmptyQuarantine() {
  return (
    <div className="flex flex-col items-center gap-4 py-10">
      <div
        className="w-20 h-20 rounded-full flex items-center justify-center"
        style={{ background: 'var(--color-sage-light)' }}
      >
        <CheckCircle size={40} style={{ color: 'var(--color-sage)' }} />
      </div>
      <div className="text-center">
        <p className="text-lg font-bold text-theme-primary font-sans mb-1">
          Nenhum item em quarentena
        </p>
        <p className="text-sm text-theme-secondary font-sans">
          🌿 Sua mente está livre de impulsos agora!
        </p>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// Modal Props & Main Component
// ─────────────────────────────────────────────────────────────

interface ImpulseListModalProps {
  isOpen: boolean
  items: ImpulseItem[]
  profile?: UserProfile | null
  onClose: () => void
  onItemUpdated: () => void  // Trigger refetch in parent
}

export function ImpulseListModal({
  isOpen,
  items,
  profile,
  onClose,
  onItemUpdated,
}: ImpulseListModalProps) {
  const [updatingId, setUpdatingId] = useState<string | null>(null)
  const [resolvedIds, setResolvedIds] = useState<Set<string>>(new Set())

  const pendingItems = items.filter(
    (i) => i.status === 'pending' && !resolvedIds.has(i.id)
  )

  const handleUpdate = useCallback(
    async (id: string, status: 'bought' | 'cancelled') => {
      setUpdatingId(id)
      const result = await updateImpulseItemStatus(id, status)
      setUpdatingId(null)

      if (result.success) {
        // Optimistically remove from local list
        setResolvedIds((prev) => new Set([...prev, id]))
        onItemUpdated()

        if (status === 'cancelled') {
          // Haptic for savings feedback
          if ('vibrate' in navigator) navigator.vibrate([40, 20, 40])
        }
      }
    },
    [onItemUpdated]
  )

  // Reset resolved IDs when modal closes
  useEffect(() => {
    if (!isOpen) setResolvedIds(new Set())
  }, [isOpen])

  if (!isOpen) return null

  const totalValue = pendingItems.reduce((sum, i) => sum + i.amount, 0)

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40"
        style={{ background: 'rgba(58,50,44,0.4)', backdropFilter: 'blur(4px)' }}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Bottom sheet */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Lista de quarentena de impulsos"
        className="fixed bottom-0 left-0 right-0 z-50 animate-modal-slide-up flex flex-col"
        style={{
          background:    'var(--color-surface)',
          borderRadius:  '1.5rem 1.5rem 0 0',
          boxShadow:     '0 -4px 32px rgba(58,50,44,0.12)',
          maxHeight:     '85dvh',
          paddingBottom: 'env(safe-area-inset-bottom, 16px)',
        }}
      >
        {/* Handle */}
        <div className="flex justify-center pt-3 pb-1" aria-hidden="true">
          <div className="w-12 h-1 rounded-full" style={{ background: 'var(--color-border-strong)' }} />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 shrink-0">
          <div>
            <p className="text-sm font-bold text-theme-secondary uppercase tracking-widest font-sans">
              🧺 Quarentena 48h
            </p>
            {pendingItems.length > 0 && (
              <p className="text-xs text-theme-muted font-sans mt-0.5">
                {pendingItems.length} {pendingItems.length === 1 ? 'item' : 'itens'} — {formatCurrency(totalValue)} em espera
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Fechar quarentena"
            className="w-9 h-9 rounded-xl flex items-center justify-center active:scale-90 transition-transform"
            style={{
              background: 'var(--color-surface-alt)',
              border:     '1px solid var(--color-border)',
              color:      'var(--color-text-secondary)',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Info banner */}
        {pendingItems.length > 0 && (
          <div
            className="mx-5 mb-3 rounded-xl px-3 py-2.5 flex items-start gap-2 shrink-0"
            style={{ background: 'var(--color-terra-light)', border: '1px solid var(--color-terra)' }}
          >
            <AlertCircle size={14} className="shrink-0 mt-0.5" style={{ color: 'var(--color-terra-text)' }} />
            <p className="text-xs font-semibold font-sans leading-snug" style={{ color: 'var(--color-terra-text)' }}>
              Aguarde 48h antes de decidir. Muitos impulsos passam sozinhos. 🌿
            </p>
          </div>
        )}

        {/* Scrollable list */}
        <div className="overflow-y-auto flex-1 px-5 pb-5 space-y-3">
          {pendingItems.length === 0 ? (
            <EmptyQuarantine />
          ) : (
            pendingItems.map((item) => (
              <ImpulseCard
                key={item.id}
                item={item}
                onUpdate={handleUpdate}
                isUpdating={updatingId === item.id}
                profile={profile}
              />
            ))
          )}
        </div>
      </div>
    </>
  )
}
