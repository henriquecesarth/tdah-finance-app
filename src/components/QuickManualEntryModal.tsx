import { useEffect, useRef, useState } from 'react'
import { Check, Home, Loader2, Sparkles, TrendingUp, X } from 'lucide-react'
import { fromCents, toCents } from '../domain/financialCore'
import {
  EXPENSE_SUBCATEGORY_OPTIONS,
  inferSpendingSubcategory,
  SUBCATEGORY_META,
  type SpendingSubcategory,
} from '../domain/spendingSubcategory'
import { createIdempotencyKey } from '../services/idempotency'
import type { BucketCategory, ParsedTransaction } from '../types/finance'

interface QuickManualEntryModalProps {
  isOpen: boolean
  onClose: () => void
  onSaveTransaction: (transaction: ParsedTransaction) => Promise<void>
}

const BUCKET_OPTIONS: Array<{
  id: Exclude<BucketCategory, 'extra_income'>
  label: string
  hint: string
  Icon: typeof Home
}> = [
  { id: 'free', label: 'Livre', hint: 'Dia a dia e lazer', Icon: Sparkles },
  { id: 'survival', label: 'Sobrevivência', hint: 'Mercado, saúde, conta', Icon: Home },
  { id: 'future', label: 'Futuro', hint: 'Guardar reserva', Icon: TrendingUp },
]

export function QuickManualEntryModal({
  isOpen,
  onClose,
  onSaveTransaction,
}: QuickManualEntryModalProps) {
  const [amountInput, setAmountInput] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState<Exclude<BucketCategory, 'extra_income'>>('free')
  const [subcategory, setSubcategory] = useState<SpendingSubcategory | null>(null)
  const [isImpulse, setIsImpulse] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const commandKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (isOpen) {
      commandKeyRef.current = null
    }
  }, [isOpen])

  if (!isOpen) return null

  const normalizedAmount = fromCents(toCents(amountInput))
  const canSubmit = normalizedAmount > 0 && description.trim().length > 0 && !isSubmitting

  const suggestedSubcategory = inferSpendingSubcategory({
    description,
    category,
    type: 'expense',
    explicitSubcategory: subcategory,
  })

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!canSubmit) return

    setIsSubmitting(true)
    commandKeyRef.current ??= createIdempotencyKey()

    const payload: ParsedTransaction = {
      intent: isImpulse ? 'impulse_quarantine' : 'log_transaction',
      type: 'expense',
      amount: normalizedAmount,
      description: description.trim(),
      category: isImpulse ? 'free' : category,
      subcategory: isImpulse ? null : suggestedSubcategory,
      is_impulse: isImpulse,
      quarantineHours: isImpulse ? 48 : undefined,
      idempotencyKey: commandKeyRef.current,
    }

    try {
      await onSaveTransaction(payload)
      commandKeyRef.current = null
      setAmountInput('')
      setDescription('')
      setCategory('free')
      setSubcategory(null)
      setIsImpulse(false)
      onClose()
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Lançamento manual rápido"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/45 backdrop-blur-sm"
    >
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl bg-theme-surface border border-theme-border shadow-2xl p-5 space-y-4 font-sans animate-modal-slide-up">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-theme-sage-text">
              Registro rápido
            </p>
            <h2 className="text-lg font-bold text-theme-primary">Lançar gasto manualmente</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar lançamento manual"
            className="p-2 rounded-xl bg-theme-surface-alt border border-theme-border text-theme-secondary cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold uppercase text-theme-muted mb-1">
                Valor (R$)
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                autoFocus
                value={amountInput}
                onChange={(e) => {
                  commandKeyRef.current = null
                  setAmountInput(e.target.value)
                }}
                placeholder="Ex: 45,90"
                className="w-full px-3.5 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-base font-bold focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase text-theme-muted mb-1">
                O que foi?
              </label>
              <input
                type="text"
                required
                value={description}
                onChange={(e) => {
                  commandKeyRef.current = null
                  setDescription(e.target.value)
                }}
                placeholder="Ex: Mercado, Almoço, Uber"
                className="w-full px-3.5 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase text-theme-muted mb-1.5">
              De qual pote sai?
            </label>
            <div className="grid grid-cols-3 gap-2">
              {BUCKET_OPTIONS.map(({ id, label, hint, Icon }) => {
                const selected = !isImpulse && category === id
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      commandKeyRef.current = null
                      setIsImpulse(false)
                      setCategory(id)
                    }}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      selected
                        ? 'bg-theme-sage-light border-theme-sage text-theme-sage-text ring-2 ring-theme-sage/20'
                        : 'bg-theme-surface-alt border-theme-border text-theme-secondary'
                    }`}
                  >
                    <Icon size={15} />
                    <p className="text-xs font-bold mt-1">{label}</p>
                    <p className="text-[10px] opacity-85 leading-tight">{hint}</p>
                  </button>
                )
              })}
            </div>
          </div>

          {!isImpulse && category !== 'future' && (
            <div>
              <label className="block text-xs font-bold uppercase text-theme-muted mb-1.5">
                Detalhe / Subcategoria ({SUBCATEGORY_META[suggestedSubcategory].emoji}{' '}
                {SUBCATEGORY_META[suggestedSubcategory].label})
              </label>
              <div className="flex flex-wrap gap-1.5">
                {EXPENSE_SUBCATEGORY_OPTIONS.filter((item) => item !== 'savings').map((item) => {
                  const meta = SUBCATEGORY_META[item]
                  const active = suggestedSubcategory === item
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => {
                        commandKeyRef.current = null
                        setSubcategory(item)
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all cursor-pointer ${
                        active
                          ? 'bg-theme-sage text-white border-theme-sage'
                          : 'bg-theme-surface-alt text-theme-secondary border-theme-border'
                      }`}
                    >
                      {meta.emoji} {meta.label}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-theme-terra-light/70 border border-theme-terra/30 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={isImpulse}
              onChange={(e) => {
                commandKeyRef.current = null
                setIsImpulse(e.target.checked)
              }}
              className="w-4 h-4 accent-theme-terra"
            />
            <span className="font-semibold text-theme-terra-text">
              Estou só pensando em comprar — colocar na Quarentena (48h)
            </span>
          </label>

          <button
            type="submit"
            disabled={!canSubmit}
            className="w-full py-3.5 rounded-2xl bg-theme-sage text-white font-bold text-sm hover:opacity-95 active:scale-[0.98] disabled:opacity-50 transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            {isSubmitting ? (
              <Loader2 size={18} className="animate-spin" />
            ) : (
              <Check size={18} strokeWidth={3} />
            )}
            <span>
              {isImpulse ? 'Guardar na Quarentena 48h' : 'Salvar registro'}
            </span>
          </button>
        </form>
      </div>
    </div>
  )
}
