import { useRef, useState } from 'react'
import { Heart, TrendingUp, Calendar, Settings, Check, X } from 'lucide-react'
import { triggerHaptic, playSuccessChime } from '../../utils/feedback'
import { transferBetweenBuckets } from '../../services/financeService'
import { createIdempotencyKey } from '../../services/idempotency'
import type { CalculatedFinancialSummary, UserProfile } from '../../types/finance'

interface ZeroGuiltAdjustModalProps {
  isOpen: boolean
  onClose: () => void
  summary: CalculatedFinancialSummary | null
  profile: UserProfile | null
  onAdjusted: () => void
  onOpenSettingsFixedExpenses?: () => void
}



export function ZeroGuiltAdjustModal({
  isOpen,
  onClose,
  summary,
  onAdjusted,
  onOpenSettingsFixedExpenses,
}: ZeroGuiltAdjustModalProps) {
  const [borrowAmount, setBorrowAmount] = useState<string>('50')
  const [isBorrowing, setIsBorrowing] = useState(false)
  const [activeTab, setActiveTab] = useState<'options' | 'borrow'>('options')
  const borrowCommandKeyRef = useRef<string | null>(null)

  if (!isOpen) return null

  const daysLeft = summary?.daysRemainingInMonth ?? 15
  const recalculatedQuotaLabel = (summary?.dailyQuotaAvailable ?? 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  })

  // Option A: Borrow from Future Bucket (Savings)
  async function handleConfirmBorrow(e: React.FormEvent) {
    e.preventDefault()
    const amt = parseFloat(borrowAmount.replace(',', '.')) || 0
    if (amt <= 0) return

    setIsBorrowing(true)
    triggerHaptic(50)
    playSuccessChime()

    borrowCommandKeyRef.current ??= createIdempotencyKey()
    const result = await transferBetweenBuckets(
      amt,
      'future',
      'free',
      'Reajuste sem culpa (Empréstimo do Pote Futuro)',
      borrowCommandKeyRef.current,
    )

    setIsBorrowing(false)
    if (result.success) {
      borrowCommandKeyRef.current = null
      onAdjusted()
      onClose()
    }
  }

  // Option B: Recalculate quota (Just refresh / notification)
  function handleRecalculateQuota() {
    triggerHaptic(40)
    playSuccessChime()
    onAdjusted()
    onClose()
  }

  // Option C: Go to settings fixed expenses
  function handleGoToFixedExpenses() {
    triggerHaptic(30)
    onClose()
    onOpenSettingsFixedExpenses?.()
  }

  return (
    <div
      aria-modal="true"
      role="dialog"
      aria-label="Reajuste de Orçamento Sem Culpa"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-fade-in"
    >
      <div
        className="w-full max-w-sm p-6 rounded-card shadow-2xl border space-y-5 animate-modal-slide-up font-sans"
        style={{
          background: 'var(--color-surface)',
          borderColor: 'var(--color-border)',
          color: 'var(--color-text-primary)',
        }}
      >
        {/* Top Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-theme-sage-text">
            <Heart className="w-5 h-5 text-theme-rose" />
            <span className="font-bold text-xs uppercase tracking-wider">Reorganizar Sem Culpa</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full text-theme-muted hover:text-theme-primary transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Reassuring Banner */}
        <div className="p-4 rounded-2xl bg-theme-terra-light border border-theme-terra/30 space-y-1.5 text-left">
          <h3 className="font-bold text-sm text-theme-terra-text flex items-center gap-1.5">
            <span>O mês ficou agitado? Tudo bem! 🌿</span>
          </h3>
          <p className="text-xs text-theme-terra-text opacity-90 leading-relaxed">
            Sem cobranças ou punições: o orçamento é uma ferramenta para te servir, não uma regra para te limitar. Escolha como quer reorganizar:
          </p>
        </div>

        {activeTab === 'options' ? (
          /* Options List */
          <div className="space-y-3 pt-1">
            {/* Option A: Borrow from Future */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic(30)
                setActiveTab('borrow')
              }}
              className="w-full text-left p-3.5 rounded-2xl border border-theme-border bg-theme-surface-alt hover:border-theme-sage/50 transition-all flex items-start gap-3 group"
            >
              <div className="p-2 rounded-xl bg-theme-gold-light text-theme-gold-text group-hover:scale-105 transition-transform">
                <TrendingUp size={20} />
              </div>
              <div className="flex-1">
                <p className="text-xs font-bold text-theme-primary">
                  Opção A — Empréstimo do Pote Futuro
                </p>
                <p className="text-[11px] text-theme-secondary mt-0.5 leading-tight">
                  Transfira uma quantia da sua reserva para cobrir o Pote Livre sem estresse.
                </p>
              </div>
            </button>

            {/* Option B: Recalculate Quota */}
            <button
              type="button"
              onClick={handleRecalculateQuota}
              className="w-full text-left p-3.5 rounded-2xl border border-theme-border bg-theme-surface-alt hover:border-theme-sage/50 transition-all flex items-start gap-3 group"
            >
              <div className="p-2 rounded-xl bg-theme-sage-light text-theme-sage-text group-hover:scale-105 transition-transform">
                <Calendar size={20} />
              </div>
              <div className="flex-1">
                <p className="text-xs font-bold text-theme-primary">
                  Opção B — Recalcular Cota por Dia ({daysLeft}d restantes)
                </p>
                <p className="text-[11px] text-theme-secondary mt-0.5 leading-tight">
                  Mantém o saldo atual e redistribui em {recalculatedQuotaLabel}/dia pelos dias que faltam.
                </p>
              </div>
            </button>

            {/* Option C: Review Fixed Expenses */}
            <button
              type="button"
              onClick={handleGoToFixedExpenses}
              className="w-full text-left p-3.5 rounded-2xl border border-theme-border bg-theme-surface-alt hover:border-theme-sage/50 transition-all flex items-start gap-3 group"
            >
              <div className="p-2 rounded-xl bg-theme-rose-light text-theme-rose-text group-hover:scale-105 transition-transform">
                <Settings size={20} />
              </div>
              <div className="flex-1">
                <p className="text-xs font-bold text-theme-primary">
                  Opção C — Revisar Contas Fixas
                </p>
                <p className="text-[11px] text-theme-secondary mt-0.5 leading-tight">
                  Ajuste ou remova alguma despesa fixa no Pote Sobrevivência.
                </p>
              </div>
            </button>
          </div>
        ) : (
          /* Option A Borrow Form */
          <form onSubmit={handleConfirmBorrow} className="space-y-4 pt-1 animate-modal-slide-up">
            <div>
              <label className="block text-xs font-bold text-theme-primary mb-1">
                Quanto quer transferir do Pote Futuro? (R$)
              </label>
              <input
                type="number"
                step="5"
                min="5"
                required
                autoFocus
                value={borrowAmount}
                onChange={(e) => {
                  borrowCommandKeyRef.current = null
                  setBorrowAmount(e.target.value)
                }}
                className="w-full px-3.5 py-3 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-base font-bold focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
              />
            </div>

            <p className="text-[11px] text-theme-secondary italic leading-relaxed">
              Dica: Você pode devolver essa quantia no mês que vem assim que sua rotina estabilizar! ✨
            </p>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setActiveTab('options')}
                className="flex-1 py-3 px-3 rounded-xl border border-theme-border bg-theme-surface hover:bg-theme-surface-alt text-theme-primary font-bold text-xs"
              >
                Voltar
              </button>
              <button
                type="submit"
                disabled={isBorrowing || !borrowAmount}
                className="flex-1 py-3 px-3 rounded-xl bg-theme-sage text-white font-bold text-xs hover:opacity-90 active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 shadow-sm"
              >
                <Check size={16} strokeWidth={3} />
                <span>Confirmar Empréstimo</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
