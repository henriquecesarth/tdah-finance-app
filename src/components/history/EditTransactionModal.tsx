/**
 * EditTransactionModal.tsx — Modal Antierro para Edição/Exclusão
 *
 * Permite corrigir facilmente qualquer gasto sem culpa ou julgamento.
 */

import { useState, useEffect, useRef } from 'react'
import {
  X,
  Trash2,
  Check,
  Home,
  TrendingUp,
  Sparkles,
  AlertTriangle,
  Loader2,
} from 'lucide-react'
import { updateTransaction, deleteTransaction } from '../../services/financeService'
import { triggerHaptic } from '../../utils/feedback'
import { createIdempotencyKey } from '../../services/idempotency'
import {
  EXPENSE_SUBCATEGORY_OPTIONS,
  SUBCATEGORY_META,
  inferSpendingSubcategory,
  type SpendingSubcategory,
} from '../../domain/spendingSubcategory'
import type { Transaction, BucketCategory } from '../../types/finance'

interface EditTransactionModalProps {
  isOpen: boolean
  transaction: Transaction | null
  onClose: () => void
  onSaved: () => void
}

const CATEGORY_OPTIONS: Array<{
  id: BucketCategory
  label: string
  Icon: typeof Home
  colorVar: string
  bgVar: string
}> = [
  {
    id: 'survival',
    label: 'Sobrevivência',
    Icon: Home,
    colorVar: 'var(--color-terra-text)',
    bgVar: 'var(--color-terra-light)',
  },
  {
    id: 'future',
    label: 'Futuro',
    Icon: TrendingUp,
    colorVar: 'var(--color-gold-text)',
    bgVar: 'var(--color-gold-light)',
  },
  {
    id: 'free',
    label: 'Livre',
    Icon: Sparkles,
    colorVar: 'var(--color-rose-text)',
    bgVar: 'var(--color-rose-light)',
  },
]

export function EditTransactionModal({
  isOpen,
  transaction,
  onClose,
  onSaved,
}: EditTransactionModalProps) {
  const [description, setDescription] = useState('')
  const [amountInput, setAmountInput] = useState('')
  const [category, setCategory] = useState<BucketCategory>('free')
  const [subcategory, setSubcategory] = useState<SpendingSubcategory | null>(null)

  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const correctionKeyRef = useRef<string | null>(null)
  const reversalKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (transaction) {
      setDescription(transaction.description)
      setAmountInput(String(transaction.amount))
      setCategory(transaction.category)
      const isIncomeEntry =
        transaction.category === 'extra_income' || transaction.type === 'income'
      setSubcategory(
        isIncomeEntry
          ? 'extra_income'
          : (transaction.subcategory ??
            inferSpendingSubcategory({
              description: transaction.description,
              category: transaction.category,
              type: transaction.type,
            })),
      )
      setIsConfirmingDelete(false)
      correctionKeyRef.current = null
      reversalKeyRef.current = null
    }
  }, [transaction])

  if (!isOpen || !transaction) return null

  const amount = parseFloat(amountInput.replace(',', '.')) || 0
  const isIncomeTransaction = category === 'extra_income' || transaction.type === 'income'

  async function handleSave() {
    if (!description.trim() || amount <= 0) return
    setIsSubmitting(true)
    correctionKeyRef.current ??= createIdempotencyKey()

    const result = await updateTransaction(
      transaction!.id,
      {
        amount,
        description,
        category,
        subcategory: isIncomeTransaction ? 'extra_income' : subcategory,
      },
      correctionKeyRef.current,
    )

    setIsSubmitting(false)

    if (result.success) {
      correctionKeyRef.current = null
      triggerHaptic(50)
      onSaved()
      onClose()
    }
  }

  async function handleDelete() {
    setIsSubmitting(true)
    reversalKeyRef.current ??= createIdempotencyKey()
    const result = await deleteTransaction(transaction!.id, reversalKeyRef.current)
    setIsSubmitting(false)

    if (result.success) {
      reversalKeyRef.current = null
      triggerHaptic([40, 30, 40])
      onSaved()
      onClose()
    }
  }

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-50"
        style={{ background: 'rgba(58, 50, 44, 0.5)', backdropFilter: 'blur(4px)' }}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal Card */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Editar transação"
        className="fixed bottom-0 left-0 right-0 z-50 animate-modal-slide-up max-w-lg mx-auto"
        style={{
          background: 'var(--color-surface)',
          borderRadius: '1.5rem 1.5rem 0 0',
          boxShadow: '0 -4px 32px rgba(58, 50, 44, 0.15)',
          paddingBottom: 'max(env(safe-area-inset-bottom), 16px)',
        }}
      >
        {/* Handle bar */}
        <div className="flex justify-center pt-3 pb-1" aria-hidden="true">
          <div className="w-12 h-1 rounded-full" style={{ background: 'var(--color-border-strong)' }} />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3">
          <p className="text-sm font-bold text-theme-secondary uppercase tracking-widest font-sans">
            ✏️ Editar Gasto
          </p>
          <button
            onClick={onClose}
            aria-label="Fechar"
            className="w-9 h-9 rounded-xl flex items-center justify-center active:scale-90 transition-transform"
            style={{
              background: 'var(--color-surface-alt)',
              border: '1px solid var(--color-border)',
              color: 'var(--color-text-secondary)',
            }}
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-5 pb-5 space-y-4">
          {!isConfirmingDelete ? (
            <>
              {/* Descrição */}
              <div>
                <label className="block text-xs font-bold uppercase text-theme-muted mb-1 font-sans">
                  Descrição
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Descrição do gasto"
                  className="w-full px-4 py-3 rounded-xl border text-sm font-semibold font-sans focus:outline-none"
                  style={{
                    background: 'var(--color-surface-alt)',
                    borderColor: 'var(--color-border)',
                  }}
                />
              </div>

              {/* Valor */}
              <div>
                <label className="block text-xs font-bold uppercase text-theme-muted mb-1 font-sans">
                  Valor (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="0,00"
                  className="w-full px-4 py-3 rounded-xl border text-lg font-bold font-display focus:outline-none"
                  style={{
                    background: 'var(--color-surface-alt)',
                    borderColor: 'var(--color-border)',
                  }}
                />
              </div>

              {/* Pote / Categoria */}
              <div>
                <label className="block text-xs font-bold uppercase text-theme-muted mb-1.5 font-sans">
                  Pote / Categoria
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {CATEGORY_OPTIONS.map(({ id, label, Icon, colorVar, bgVar }) => {
                    const isSelected = category === id
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setCategory(id)}
                        className="py-2.5 px-2 rounded-xl border flex flex-col items-center gap-1 transition-all font-sans text-xs font-bold active:scale-95"
                        style={{
                          background: isSelected ? bgVar : 'var(--color-surface-alt)',
                          borderColor: isSelected ? colorVar : 'var(--color-border)',
                          color: isSelected ? colorVar : 'var(--color-text-secondary)',
                        }}
                      >
                        <Icon size={16} />
                        <span>{label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Subcategoria (apenas para despesas/futuro) */}
              {!isIncomeTransaction && (
                <div>
                  <label
                    htmlFor="edit-tx-subcategory"
                    className="block text-xs font-bold uppercase text-theme-muted mb-1.5 font-sans"
                  >
                    Subcategoria
                  </label>
                  <select
                    id="edit-tx-subcategory"
                    value={subcategory ?? 'other'}
                    onChange={(e) => setSubcategory(e.target.value as SpendingSubcategory)}
                    className="w-full px-3.5 py-2.5 rounded-xl border text-xs font-semibold text-theme-primary focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
                    style={{
                      background: 'var(--color-surface-alt)',
                      borderColor: 'var(--color-border)',
                    }}
                  >
                    {EXPENSE_SUBCATEGORY_OPTIONS.map((slug) => {
                      const meta = SUBCATEGORY_META[slug]
                      return (
                        <option key={slug} value={slug}>
                          {meta.emoji} {meta.label}
                        </option>
                      )
                    })}
                  </select>
                </div>
              )}

              {/* Actions */}
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsConfirmingDelete(true)}
                  disabled={isSubmitting}
                  className="py-3.5 px-4 rounded-xl text-xs font-bold font-sans flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                  style={{
                    background: 'var(--color-danger-light)',
                    color: 'var(--color-danger)',
                    border: '1px solid var(--color-danger)',
                  }}
                >
                  <Trash2 size={14} />
                  <span>Excluir</span>
                </button>

                <button
                  type="button"
                  onClick={handleSave}
                  disabled={isSubmitting || !description.trim() || amount <= 0}
                  className="flex-1 py-3.5 rounded-xl text-sm font-bold text-white font-sans flex items-center justify-center gap-2 active:scale-95 transition-all disabled:opacity-50"
                  style={{ background: 'var(--color-sage)' }}
                >
                  {isSubmitting ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <>
                      <Check size={16} />
                      <span>Salvar Alterações</span>
                    </>
                  )}
                </button>
              </div>
            </>
          ) : (
            /* Confirmação antierro de exclusão */
            <div className="py-4 space-y-4 text-center">
              <div className="w-14 h-14 rounded-full mx-auto flex items-center justify-center bg-theme-terra-light">
                <AlertTriangle size={28} style={{ color: 'var(--color-terra)' }} />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-theme-primary font-sans">
                  Excluir este registro?
                </h3>
                <p className="text-xs text-theme-secondary font-sans leading-relaxed">
                  Tudo bem errar! Se este gasto não aconteceu ou foi inserido errado, você pode excluir sem problemas. 🌿
                </p>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsConfirmingDelete(false)}
                  className="flex-1 py-3 rounded-xl text-xs font-bold border font-sans active:scale-95"
                  style={{
                    background: 'var(--color-surface-alt)',
                    borderColor: 'var(--color-border)',
                  }}
                >
                  Cancelar
                </button>

                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={isSubmitting}
                  className="flex-1 py-3 rounded-xl text-xs font-bold text-white font-sans active:scale-95 flex items-center justify-center gap-1.5"
                  style={{ background: 'var(--color-danger)' }}
                >
                  {isSubmitting ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <span>Sim, Excluir</span>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
