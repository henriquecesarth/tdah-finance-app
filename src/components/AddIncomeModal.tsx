/**
 * AddIncomeModal.tsx — Atalho "+ Entrou R$" para registrar entradas avulsas / renda extra
 */

import React, { useRef, useState } from 'react'
import { X, DollarSign, Sparkles, Check, Loader2 } from 'lucide-react'
import { addTransaction } from '../services/financeService'
import { createIdempotencyKey } from '../services/idempotency'
import { triggerHaptic, playSuccessChime } from '../utils/feedback'

interface AddIncomeModalProps {
  isOpen: boolean
  onClose: () => void
  currentIncome: number
  onIncomeAdded: () => void
}

export function AddIncomeModal({
  isOpen,
  onClose,
  onIncomeAdded,
}: AddIncomeModalProps) {
  const [amountInput, setAmountInput] = useState('')
  const [descriptionInput, setDescriptionInput] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isSuccess, setIsSuccess] = useState(false)
  const [wasQueued, setWasQueued] = useState(false)
  const incomeCommandKeyRef = useRef<string | null>(null)

  if (!isOpen) return null

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const addedAmount = parseFloat(amountInput.replace(',', '.')) || 0
    if (addedAmount <= 0) return

    setIsSubmitting(true)
    triggerHaptic(40)

    try {
      incomeCommandKeyRef.current ??= createIdempotencyKey()
      const res = await addTransaction({
        intent: 'log_transaction',
        type: 'income',
        amount: addedAmount,
        description: descriptionInput.trim() || 'Renda extra',
        category: 'extra_income',
        is_impulse: false,
        idempotencyKey: incomeCommandKeyRef.current,
      })

      if (res.success) {
        incomeCommandKeyRef.current = null
        setWasQueued(Boolean(res.queued))
        if (!res.queued) playSuccessChime()
        setIsSuccess(true)
        setTimeout(() => {
          setIsSuccess(false)
          setWasQueued(false)
          setAmountInput('')
          setDescriptionInput('')
          if (!res.queued) onIncomeAdded()
          onClose()
        }, 1200)
      }
    } catch {
      // The service emits the allow-listed structured operation log.
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{
        background: 'rgba(30, 27, 24, 0.75)',
        backdropFilter: 'blur(6px)',
      }}
    >
      <div
        className="w-full max-w-md rounded-3xl p-6 shadow-2xl border font-sans animate-modal-slide-up relative"
        style={{
          background: 'var(--color-bg)',
          borderColor: 'var(--color-border)',
          color: 'var(--color-text-primary)',
        }}
      >
        {/* Close button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-5 right-5 p-2 rounded-xl text-theme-muted hover:text-theme-primary hover:bg-theme-surface transition-colors cursor-pointer"
        >
          <X size={18} />
        </button>

        {/* Header */}
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-2xl bg-theme-sage-light flex items-center justify-center">
            <DollarSign size={20} className="text-theme-sage" />
          </div>
          <div>
            <h3 className="font-bold text-lg text-theme-primary">Entrou R$ / Renda Extra 🌿</h3>
            <p className="text-xs text-theme-secondary">
              Soma somente ao mês atual, sem alterar sua renda fixa base dos próximos meses.
            </p>
          </div>
        </div>

        {isSuccess ? (
          <div className="py-8 text-center space-y-2">
            <div className="w-12 h-12 rounded-full bg-theme-sage-light text-theme-sage mx-auto flex items-center justify-center">
              <Check size={24} strokeWidth={3} />
            </div>
            <p className="font-bold text-theme-primary text-base">
              {wasQueued ? 'Entrada guardada com segurança! 🌿' : 'Renda atualizada com sucesso! 🌿'}
            </p>
            <p className="text-xs text-theme-secondary">
              {wasQueued
                ? 'Vamos atualizar sua renda assim que a conexão estiver pronta.'
                : 'Seu limite livre foi recalculado sem estresse.'}
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase text-theme-muted mb-1">
                Valor que Entrou (R$)
              </label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 font-bold text-theme-muted">
                  R$
                </span>
                <input
                  type="number"
                  step="0.01"
                  autoFocus
                  required
                  value={amountInput}
                  onChange={(e) => {
                    incomeCommandKeyRef.current = null
                    setAmountInput(e.target.value)
                  }}
                  placeholder="150,00"
                  className="w-full pl-12 pr-4 py-3.5 rounded-2xl font-bold text-xl border focus:outline-none bg-theme-surface text-theme-primary"
                  style={{ borderColor: 'var(--color-border)', minHeight: '52px' }}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase text-theme-muted mb-1">
                Origem / Descrição (Opcional)
              </label>
              <input
                type="text"
                value={descriptionInput}
                onChange={(e) => {
                  incomeCommandKeyRef.current = null
                  setDescriptionInput(e.target.value)
                }}
                placeholder="Ex: Freela, Venda de bolo, Comissão..."
                className="w-full px-4 py-3 rounded-2xl font-semibold text-sm border focus:outline-none bg-theme-surface text-theme-primary"
                style={{ borderColor: 'var(--color-border)', minHeight: '48px' }}
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting || !amountInput}
              className="w-full py-3.5 rounded-2xl bg-theme-sage text-white font-bold text-sm hover:opacity-95 active:scale-[0.98] disabled:opacity-50 transition-all flex items-center justify-center gap-2 shadow-sm cursor-pointer"
              style={{ minHeight: '52px' }}
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
                  <span>Atualizando orçamento...</span>
                </>
              ) : (
                <>
                  <Sparkles size={18} />
                  <span>+ Confirmar Entrada de R$</span>
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
