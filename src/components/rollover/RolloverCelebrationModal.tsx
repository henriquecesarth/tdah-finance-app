import { useEffect, useRef } from 'react'
import confetti from 'canvas-confetti'
import { Sprout, Sparkles, TrendingUp, Heart, ArrowRight } from 'lucide-react'
import { triggerHaptic, playSuccessChime } from '../../utils/feedback'
import { addTransaction } from '../../services/financeService'
import { createIdempotencyKey } from '../../services/idempotency'
import type { ParsedTransaction } from '../../types/finance'

interface RolloverCelebrationModalProps {
  isOpen: boolean
  leftoverAmount: number
  previousMonthLabel: string
  onClose: () => void
  onActionComplete: () => void
}

function formatCurrency(val: number) {
  return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export function RolloverCelebrationModal({
  isOpen,
  leftoverAmount,
  previousMonthLabel,
  onClose,
  onActionComplete,
}: RolloverCelebrationModalProps) {
  const moveCommandKeyRef = useRef<string | null>(null)
  useEffect(() => {
    if (isOpen && leftoverAmount > 0) {
      playSuccessChime()
      triggerHaptic([60, 40, 60])

      // Fire sage green & terracota confetti
      try {
        confetti({
          particleCount: 50,
          spread: 70,
          origin: { y: 0.6 },
          colors: ['#87A96B', '#DDA15E', '#F4ACB7', '#C9A84C'],
        })
      } catch (err) {
        console.warn('[RolloverCelebrationModal] Confetti error:', err)
      }
    }
  }, [isOpen, leftoverAmount])

  if (!isOpen || leftoverAmount <= 0) return null

  // Action 1: Move leftover to Future Bucket (Savings)
  async function handleMoveToFuture() {
    triggerHaptic(50)
    playSuccessChime()

    moveCommandKeyRef.current ??= createIdempotencyKey()
    const transaction: ParsedTransaction = {
      amount: leftoverAmount,
      description: `Sobra do Pote Livre (${previousMonthLabel || 'mês anterior'})`,
      category: 'future',
      is_impulse: false,
      idempotencyKey: moveCommandKeyRef.current,
    }

    const result = await addTransaction(transaction)
    if (result.success) {
      moveCommandKeyRef.current = null
      if (!result.queued) onActionComplete()
      onClose()
    }
  }

  // Action 2: Keep in Free Bucket
  function handleKeepInFree() {
    triggerHaptic(30)
    onActionComplete()
    onClose()
  }

  return (
    <div
      aria-modal="true"
      role="dialog"
      aria-label="Celebração de Virada de Mês"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-fade-in"
    >
      <div
        className="w-full max-w-sm p-6 rounded-card shadow-2xl border space-y-5 animate-modal-slide-up text-center font-sans"
        style={{
          background: 'var(--color-surface)',
          borderColor: 'var(--color-border)',
          color: 'var(--color-text-primary)',
        }}
      >
        {/* Header Icon */}
        <div className="relative inline-flex items-center justify-center w-20 h-20 rounded-full bg-theme-sage-light text-theme-sage shadow-sm mx-auto">
          <Sprout size={40} />
          <div className="absolute -top-1 -right-1 p-1 rounded-full bg-theme-gold-light text-theme-gold-text">
            <Sparkles size={16} />
          </div>
        </div>

        {/* Text Body */}
        <div className="space-y-2">
          <span className="inline-block px-3 py-1 rounded-full bg-theme-sage-light text-theme-sage-text text-xs font-bold uppercase tracking-wider">
            Novo Mês Começou! 🌿
          </span>
          <h3 className="text-xl font-bold font-display text-theme-primary leading-snug">
            Você mandou muito bem!
          </h3>
          <p className="text-xs text-theme-secondary leading-relaxed px-1">
            Sobraram <strong className="text-theme-sage-text text-sm font-bold">{formatCurrency(leftoverAmount)}</strong> no seu Pote Livre em {previousMonthLabel || 'mês passado'}. O que você quer fazer com essa conquista?
          </p>
        </div>

        {/* Informative Note */}
        <div className="p-3 rounded-xl bg-theme-surface-alt border border-theme-border text-left flex items-start gap-2.5 text-xs text-theme-secondary">
          <Heart size={16} className="shrink-0 text-theme-rose mt-0.5" />
          <span className="leading-relaxed">
            Guardar no Pote Futuro fortalece sua reserva sem que você nem sinta.
          </span>
        </div>

        {/* Actions */}
        <div className="space-y-2.5 pt-1">
          {/* Primary Action */}
          <button
            type="button"
            onClick={handleMoveToFuture}
            className="w-full py-3.5 px-4 rounded-2xl bg-theme-sage text-white font-bold text-sm hover:opacity-90 active:scale-[0.98] transition-all flex items-center justify-center gap-2 shadow-sm"
          >
            <TrendingUp size={18} />
            <span>Mandar para o Pote Futuro 🌿</span>
          </button>

          {/* Secondary Action */}
          <button
            type="button"
            onClick={handleKeepInFree}
            className="w-full py-3 px-4 rounded-2xl border border-theme-border bg-theme-surface hover:bg-theme-surface-alt text-theme-primary font-bold text-xs transition-all flex items-center justify-center gap-1.5"
          >
            <span>Manter no Pote Livre para este mês ✨</span>
            <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </div>
  )
}
