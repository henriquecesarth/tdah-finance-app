/**
 * ImpulseQuarantinePanel.tsx — Painel Completo de Quarentena de Impulsos
 *
 * Inclui:
 * - Lista de desejos em quarentena de 48h
 * - Cronômetro regressivo em tempo real
 * - Calculador de esforço em horas de trabalho
 * - Opção "Desisti da Compra" (Vitória!) com celebração de economias
 * - Opção "Ainda Quero Comprar" (Liberado pós-48h) com escolha de Pote
 */

import { useState, useEffect, useRef } from 'react'
import confetti from 'canvas-confetti'
import {
  ShoppingBag,
  Unlock,
  Lock,
  Leaf,
  TrendingDown,
  Sparkles,
  CheckCircle2,
  Trophy,
  X,
  Home,
  TrendingUp,
} from 'lucide-react'
import { buyImpulseItem, updateImpulseItemStatus } from '../../services/financeService'
import { calculateHourCost } from '../../services/financeEngine'
import { triggerHaptic, playSuccessChime } from '../../utils/feedback'
import { createIdempotencyKey } from '../../services/idempotency'
import type { ImpulseItem, BucketCategory, UserProfile } from '../../types/finance'

interface ImpulseQuarantinePanelProps {
  items: ImpulseItem[]
  profile: UserProfile | null
  onUpdated: () => void
}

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
// Single Card Component with Live Countdown
// ─────────────────────────────────────────────────────────────

interface ImpulseCardProps {
  item: ImpulseItem
  hourlyRate: number
  onCancel: (item: ImpulseItem) => void
  onBuyClick: (item: ImpulseItem) => void
}

function ImpulseCard({ item, hourlyRate, onCancel, onBuyClick }: ImpulseCardProps) {
  const [countdownState, setCountdownState] = useState(() => getCountdown(item.unlocksAt))

  useEffect(() => {
    if (countdownState.unlocked) return
    const id = setInterval(() => {
      const next = getCountdown(item.unlocksAt)
      setCountdownState(next)
      if (next.unlocked) clearInterval(id)
    }, 1000)
    return () => clearInterval(id)
  }, [item.unlocksAt, countdownState.unlocked])

  const { formattedText: workHoursText } = calculateHourCost(item.amount, hourlyRate)

  // Progress toward 48h
  const quarantineMs = 48 * 60 * 60 * 1000
  const elapsed = Date.now() - (new Date(item.unlocksAt).getTime() - quarantineMs)
  const progressPct = Math.min(Math.max(elapsed / quarantineMs, 0), 1) * 100

  return (
    <div
      className="rounded-3xl border border-theme overflow-hidden shadow-theme-card"
      style={{ background: 'var(--color-surface)' }}
    >
      {/* Top Progress Drain Bar */}
      <div className="h-1.5" style={{ background: 'var(--color-border)' }}>
        <div
          className="h-full transition-all duration-500"
          style={{
            width: `${progressPct}%`,
            background: countdownState.unlocked
              ? 'var(--color-sage)'
              : 'var(--color-terra)',
          }}
        />
      </div>

      <div className="p-5 space-y-4 font-sans">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-bold text-theme-primary text-base leading-snug">
              {item.title}
            </h3>
            <p
              className="text-2xl font-bold mt-1"
              style={{ fontFamily: 'var(--font-display)', color: 'var(--color-terra-text)' }}
            >
              {formatCurrency(item.amount)}
            </p>
          </div>
          <div
            className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0"
            style={{ background: 'var(--color-terra-light)' }}
          >
            <ShoppingBag size={20} style={{ color: 'var(--color-terra)' }} />
          </div>
        </div>

        {/* Work Cost Calculator Pill */}
        <div
          className="flex items-center gap-2 rounded-2xl px-3.5 py-2.5 border"
          style={{
            background: 'var(--color-surface-alt)',
            borderColor: 'var(--color-border)',
          }}
        >
          <TrendingDown size={16} style={{ color: 'var(--color-terra)' }} />
          <p className="text-xs text-theme-secondary font-sans">
            Custa <strong className="text-theme-primary">{workHoursText}</strong> do seu trabalho.
          </p>
        </div>

        {/* Countdown Box */}
        <div
          className="flex items-center justify-between rounded-2xl px-4 py-3 border"
          style={{
            background: countdownState.unlocked
              ? 'var(--color-sage-light)'
              : 'var(--color-surface-alt)',
            borderColor: countdownState.unlocked
              ? 'var(--color-sage)'
              : 'var(--color-border)',
          }}
        >
          <div className="flex items-center gap-2">
            {countdownState.unlocked ? (
              <Unlock size={16} style={{ color: 'var(--color-sage)' }} />
            ) : (
              <Lock size={16} style={{ color: 'var(--color-terra)' }} />
            )}
            <span
              className="text-xs font-bold uppercase tracking-wider font-sans"
              style={{
                color: countdownState.unlocked
                  ? 'var(--color-sage-text)'
                  : 'var(--color-terra-text)',
              }}
            >
              {countdownState.unlocked ? 'Pronto para decisão' : 'Tempo de espera'}
            </span>
          </div>

          <span
            className="text-lg font-bold tabular-nums"
            style={{
              fontFamily: 'var(--font-display)',
              color: countdownState.unlocked
                ? 'var(--color-sage-text)'
                : 'var(--color-terra-text)',
            }}
          >
            {countdownState.label}
          </span>
        </div>

        {/* Action Buttons */}
        <div className="flex gap-2.5 pt-1">
          {/* Victory Cancel */}
          <button
            onClick={() => onCancel(item)}
            className="flex-1 py-3 px-3 rounded-2xl font-bold text-xs font-sans active:scale-95 transition-all flex items-center justify-center gap-1.5 border"
            style={{
              background: 'var(--color-sage-light)',
              borderColor: 'var(--color-sage)',
              color: 'var(--color-sage-text)',
            }}
          >
            <Leaf size={14} />
            <span>Desisti (Economizei! 💰)</span>
          </button>

          {/* Buy (Unlocked after 48h) */}
          <button
            onClick={() => onBuyClick(item)}
            disabled={!countdownState.unlocked}
            className="flex-1 py-3 px-3 rounded-2xl font-bold text-xs font-sans active:scale-95 transition-all flex items-center justify-center gap-1.5 border disabled:opacity-40"
            style={{
              background: countdownState.unlocked
                ? 'var(--color-terra-light)'
                : 'var(--color-surface-alt)',
              borderColor: countdownState.unlocked
                ? 'var(--color-terra)'
                : 'var(--color-border)',
              color: countdownState.unlocked
                ? 'var(--color-terra-text)'
                : 'var(--color-text-muted)',
            }}
          >
            {countdownState.unlocked ? <Unlock size={14} /> : <Lock size={14} />}
            <span>Ainda Quero Comprar</span>
          </button>
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// Main Panel Component
// ─────────────────────────────────────────────────────────────

export function ImpulseQuarantinePanel({
  items,
  profile,
  onUpdated,
}: ImpulseQuarantinePanelProps) {
  const [victoryModalData, setVictoryModalData] = useState<{
    item: ImpulseItem
    workHoursText: string
  } | null>(null)

  const [buyingItem, setBuyingItem] = useState<ImpulseItem | null>(null)
  const [selectedBucketCategory, setSelectedBucketCategory] = useState<BucketCategory>('free')
  const buyCommandKeyRef = useRef<string | null>(null)

  const hourlyRate = profile?.hourlyRate ?? 25
  const pendingItems = items.filter((i) => i.status === 'pending')

  // ── Handle Desisti (Victory) ─────────────────────────────────────
  async function handleCancelImpulse(item: ImpulseItem) {
    const res = await updateImpulseItemStatus(item.id, 'cancelled')
    if (res.success) {
      const { formattedText } = calculateHourCost(item.amount, hourlyRate)
      setVictoryModalData({ item, workHoursText: formattedText })

      // Dopamine Victory Effects
      triggerHaptic([80, 40, 80, 40, 120])
      playSuccessChime()
      confetti({
        particleCount: 100,
        spread: 80,
        origin: { y: 0.5 },
        colors: ['#87A96B', '#DDA15E', '#F4ACB7', '#C9A84C'],
      })

      onUpdated()
    }
  }

  // ── Handle Buy Confirm ──────────────────────────────────────────
  async function handleConfirmBuy() {
    if (!buyingItem) return
    buyCommandKeyRef.current ??= createIdempotencyKey()
    const res = await buyImpulseItem(
      buyingItem.id,
      selectedBucketCategory,
      buyingItem.title,
      buyingItem.amount,
      buyCommandKeyRef.current,
    )

    if (res.success) {
      buyCommandKeyRef.current = null
      setBuyingItem(null)
      triggerHaptic(50)
      onUpdated()
    }
  }

  return (
    <div className="px-5 mt-4 pb-6 space-y-4 font-sans animate-modal-slide-up">
      {/* Title */}
      <div>
        <h2 className="text-xl font-bold text-theme-primary">Quarentena de Impulsos 48h</h2>
        <p className="text-xs text-theme-secondary">
          Dê tempo ao tempo! A maioria dos impulsos passa sozinhos depois de 48 horas. 🌿
        </p>
      </div>

      {/* Empty State */}
      {pendingItems.length === 0 ? (
        <div className="text-center py-12 space-y-3 rounded-3xl border p-6" style={{ background: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
          <div className="w-16 h-16 rounded-full mx-auto flex items-center justify-center bg-theme-sage-light">
            <CheckCircle2 size={36} style={{ color: 'var(--color-sage)' }} />
          </div>
          <h3 className="text-base font-bold text-theme-primary">
            Sua Quarentena está limpa! 🎉
          </h3>
          <p className="text-xs text-theme-secondary">
            Nenhum item aguardando liberação. Quando disser "quero comprar algo" na voz, ele virá para cá automaticamente.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {pendingItems.map((item) => (
            <ImpulseCard
              key={item.id}
              item={item}
              hourlyRate={hourlyRate}
              onCancel={handleCancelImpulse}
              onBuyClick={(itemToBuy) => {
                buyCommandKeyRef.current = null
                setBuyingItem(itemToBuy)
              }}
            />
          ))}
        </div>
      )}

      {/* ── MODAL CELEBRAÇÃO DA VITÓRIA (DESISTI) ────────────────── */}
      {victoryModalData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(58, 50, 44, 0.6)', backdropFilter: 'blur(6px)' }}>
          <div className="w-full max-w-sm rounded-3xl p-6 text-center space-y-4 border animate-check-pop" style={{ background: 'var(--color-bg)', borderColor: 'var(--color-sage)' }}>
            <div className="w-16 h-16 rounded-full mx-auto flex items-center justify-center bg-theme-sage-light">
              <Trophy size={36} style={{ color: 'var(--color-sage)' }} />
            </div>

            <div className="space-y-1">
              <h3 className="text-xl font-extrabold text-theme-primary">
                Vitória sobre o Impulso! 🌸
              </h3>
              <p className="text-sm font-semibold text-theme-sage-text">
                Você economizou{' '}
                <strong className="text-base font-display">
                  {formatCurrency(victoryModalData.item.amount)}
                </strong>{' '}
                e salvou <strong className="font-display">{victoryModalData.workHoursText}</strong>!
              </p>
              <p className="text-xs text-theme-secondary pt-1">
                Esse dinheiro permanece 100% livre no seu pote! 🌿
              </p>
            </div>

            <button
              onClick={() => setVictoryModalData(null)}
              className="w-full py-3.5 rounded-2xl font-bold text-white text-sm font-sans active:scale-95 transition-all"
              style={{ background: 'var(--color-sage)' }}
            >
              Comemorar e Continuar!
            </button>
          </div>
        </div>
      )}

      {/* ── MODAL ESCOLHA DE POTE (COMPRAR APÓS 48h) ─────────────── */}
      {buyingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(58, 50, 44, 0.6)', backdropFilter: 'blur(6px)' }}>
          <div className="w-full max-w-sm rounded-3xl p-6 space-y-4 border animate-modal-slide-up" style={{ background: 'var(--color-bg)', borderColor: 'var(--color-border)' }}>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-theme-primary">
                Confirmar Compra Liberada
              </h3>
              <button onClick={() => {
                buyCommandKeyRef.current = null
                setBuyingItem(null)
              }} className="p-1 text-theme-muted">
                <X size={18} />
              </button>
            </div>

            <div className="p-3 rounded-2xl border" style={{ background: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
              <p className="text-sm font-bold text-theme-primary">{buyingItem.title}</p>
              <p className="text-lg font-bold text-theme-terra-text font-display">
                {formatCurrency(buyingItem.amount)}
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase text-theme-muted mb-2">
                De qual pote sairá este dinheiro?
              </label>
              <div className="space-y-2">
                {[
                  { id: 'free', label: '🌸 Pote Livre (Lazer/Desejos)', Icon: Sparkles },
                  { id: 'survival', label: '🧡 Pote Sobrevivência (Essencial)', Icon: Home },
                  { id: 'future', label: '💛 Pote Futuro (Investimento)', Icon: TrendingUp },
                ].map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSelectedBucketCategory(id as BucketCategory)}
                    className="w-full p-3 rounded-xl border text-left text-xs font-bold flex items-center gap-2 transition-all active:scale-95"
                    style={{
                      background: selectedBucketCategory === id ? 'var(--color-sage-light)' : 'var(--color-surface)',
                      borderColor: selectedBucketCategory === id ? 'var(--color-sage)' : 'var(--color-border)',
                      color: selectedBucketCategory === id ? 'var(--color-sage-text)' : 'var(--color-text-secondary)',
                    }}
                  >
                    <Icon size={16} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            <button
              onClick={handleConfirmBuy}
              className="w-full py-3.5 rounded-2xl font-bold text-white text-sm font-sans active:scale-95 transition-all"
              style={{ background: 'var(--color-sage)' }}
            >
              Registrar Compra no Pote
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
