import { useEffect, useRef, useState } from 'react'
import { Check, Clock, Loader2, Sprout, X } from 'lucide-react'
import { fromCents, toCents } from '../../domain/financialCore'
import { createIdempotencyKey } from '../../services/idempotency'
import { simulatePurchase } from '../../services/decisionEngine'
import type { ParsedTransaction } from '../../types/finance'

interface PurchaseDecisionModalProps {
  isOpen?: boolean
  decision: ParsedTransaction | null
  currentDailyAllowance: number
  daysLeftInMonth: number
  onClose: () => void
  onConfirmPurchase?: (transaction: ParsedTransaction) => Promise<void>
  onPutInQuarantine?: (transaction: ParsedTransaction) => Promise<void>
}

const money = (value: number) =>
  value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  })

export function PurchaseDecisionModal({
  isOpen = false,
  decision,
  currentDailyAllowance,
  daysLeftInMonth,
  onClose,
  onConfirmPurchase,
  onPutInQuarantine,
}: PurchaseDecisionModalProps) {
  const [descriptionInput, setDescriptionInput] = useState('')
  const [amountInput, setAmountInput] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const actionKeyRef = useRef<string | null>(null)

  const modalVisible = isOpen || Boolean(decision)

  useEffect(() => {
    if (decision) {
      setDescriptionInput(decision.description)
      setAmountInput(String(decision.amount))
      actionKeyRef.current = null
    } else if (isOpen) {
      setDescriptionInput('')
      setAmountInput('')
      actionKeyRef.current = null
    }
  }, [decision, isOpen])

  if (!modalVisible) return null

  const normalizedAmount = fromCents(toCents(amountInput))
  const hasValidAmount = normalizedAmount > 0
  const result = simulatePurchase(
    hasValidAmount ? normalizedAmount : 0,
    currentDailyAllowance,
    daysLeftInMonth,
  )
  const resolvedTitle = descriptionInput.trim() || 'Compra planejada'

  async function handleAction(mode: 'buy' | 'quarantine') {
    if (!hasValidAmount || isSubmitting) return
    setIsSubmitting(true)
    actionKeyRef.current ??= createIdempotencyKey()

    try {
      if (mode === 'quarantine' && onPutInQuarantine) {
        await onPutInQuarantine({
          intent: 'impulse_quarantine',
          type: 'expense',
          amount: normalizedAmount,
          description: resolvedTitle,
          category: 'free',
          is_impulse: true,
          quarantineHours: 48,
          idempotencyKey: actionKeyRef.current,
        })
        actionKeyRef.current = null
        onClose()
      } else if (mode === 'buy' && onConfirmPurchase) {
        await onConfirmPurchase({
          intent: 'log_transaction',
          type: 'expense',
          amount: normalizedAmount,
          description: resolvedTitle,
          category: 'free',
          is_impulse: false,
          idempotencyKey: actionKeyRef.current,
        })
        actionKeyRef.current = null
        onClose()
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Decisão de compra"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-card bg-theme-surface border border-theme-border shadow-2xl p-5 space-y-4 animate-modal-slide-up font-sans">
        <div className="flex justify-between gap-3">
          <div className="flex gap-3">
            <div className="w-11 h-11 shrink-0 rounded-2xl bg-theme-sage-light text-theme-sage flex items-center justify-center">
              <Sprout size={22} />
            </div>
            <div>
              <p className="text-xs font-bold text-theme-sage-text uppercase tracking-wider">
                Pausa para decidir
              </p>
              <h2 className="text-lg font-bold text-theme-primary">
                {decision ? decision.description : 'Posso comprar isso hoje?'}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-1.5 h-fit rounded-xl text-theme-muted hover:bg-theme-surface-alt cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        <div className="rounded-2xl bg-theme-sage-light px-3 py-2 text-xs font-bold text-theme-sage-text">
          Simulação — nenhum valor foi movimentado
        </div>

        {/* Campos editáveis para simular qualquer compra na hora */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-bold uppercase text-theme-muted mb-1">
              O que você quer comprar?
            </label>
            <input
              type="text"
              value={descriptionInput}
              onChange={(e) => {
                actionKeyRef.current = null
                setDescriptionInput(e.target.value)
              }}
              placeholder="Ex: Tênis, Fone, Jantar"
              className="w-full px-3 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm font-semibold focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase text-theme-muted mb-1">
              Valor (R$)
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              autoFocus={!decision}
              value={amountInput}
              onChange={(e) => {
                actionKeyRef.current = null
                setAmountInput(e.target.value)
              }}
              placeholder="0,00"
              className="w-full px-3 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-base font-bold focus:outline-none"
            />
          </div>
        </div>

        {hasValidAmount ? (
          <>
            {result.canAfford ? (
              <p className="text-sm leading-relaxed text-theme-primary">
                Dá sim! 🌿 Esta compra cabe no saldo considerado. Veja com calma como ela mudaria sua Cota Diária.
              </p>
            ) : (
              <p className="text-sm leading-relaxed text-theme-primary">
                Esta compra ultrapassaria seu Pote Livre em{' '}
                <strong>{money(result.overflowAmount)}</strong>. Tudo bem pausar e pensar com calma.
              </p>
            )}

            <dl className="grid grid-cols-2 gap-3 text-sm p-3.5 rounded-2xl bg-theme-surface-alt border border-theme-border">
              <div>
                <dt className="text-xs text-theme-muted">Valor da compra</dt>
                <dd className="font-bold text-theme-primary">{money(result.purchaseAmount)}</dd>
              </div>
              <div>
                <dt className="text-xs text-theme-muted">Dias considerados</dt>
                <dd className="font-bold text-theme-primary">{result.daysRemaining}</dd>
              </div>
              <div>
                <dt className="text-xs text-theme-muted">Cota antes</dt>
                <dd className="font-bold text-theme-primary">
                  {money(result.dailyAllowanceBefore)}/dia
                </dd>
              </div>
              <div>
                <dt className="text-xs text-theme-muted">Cota depois</dt>
                <dd className="font-bold text-theme-primary">
                  {money(result.dailyAllowanceAfter)}/dia
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-xs text-theme-muted">Diferença diária</dt>
                <dd className="font-bold text-theme-primary">
                  − {money(result.differencePerDay)}/dia
                </dd>
              </div>
            </dl>

            {(onPutInQuarantine || onConfirmPurchase) && (
              <div className="space-y-2">
                {onPutInQuarantine && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void handleAction('quarantine')}
                    className="w-full py-3 rounded-2xl bg-theme-terra-light border border-theme-terra/40 text-theme-terra-text font-bold text-sm hover:opacity-90 active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Clock size={16} />}
                    <span>Guardar na Quarentena (48h)</span>
                  </button>
                )}

                {onConfirmPurchase && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => void handleAction('buy')}
                    className="w-full py-3 rounded-2xl bg-theme-sage text-white font-bold text-sm hover:opacity-95 active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                    <span>Registrar compra agora (Pote Livre)</span>
                  </button>
                )}
              </div>
            )}
          </>
        ) : (
          <p className="text-xs text-theme-secondary text-center py-2">
            Digite o valor acima para ver na hora como a compra impacta sua Cota Diária.
          </p>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full py-3 rounded-2xl border border-theme-border text-theme-primary font-bold text-sm cursor-pointer"
        >
          Fechar simulação
        </button>
      </div>
    </div>
  )
}
