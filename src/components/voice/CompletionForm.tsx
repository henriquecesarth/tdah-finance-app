import type { FormEvent } from 'react'
import { Check, Mic } from 'lucide-react'
import {
  resolveVisibleCompletionFields,
  type ExpenseBucketCategory,
  type VoiceCompletionPlan,
  type VoiceOperationKind,
} from '../../domain/voiceConfirmation'
import { CATEGORY_META, OPERATION_LABELS, OPERATION_OPTIONS } from './voiceMeta'

interface CompletionFormProps {
  plan: VoiceCompletionPlan
  editTranscript: string
  onTranscriptChange: (value: string) => void
  editAmount: string
  onAmountChange: (value: string) => void
  editOperation: VoiceOperationKind | null
  onOperationChange: (op: VoiceOperationKind) => void
  editCategory: ExpenseBucketCategory | null
  onCategoryChange: (cat: ExpenseBucketCategory) => void
  editValidationError: string | null
  canReRecord: boolean
  onReRecord: () => void
  onSubmit: (e: FormEvent) => void
}

export function CompletionForm({
  plan,
  editTranscript,
  onTranscriptChange,
  editAmount,
  onAmountChange,
  editOperation,
  onOperationChange,
  editCategory,
  onCategoryChange,
  editValidationError,
  canReRecord,
  onReRecord,
  onSubmit,
}: CompletionFormProps) {
  const visible = resolveVisibleCompletionFields(plan, editOperation)
  const inferredChips: string[] = []
  if (!visible.showAmount && editAmount.trim()) {
    inferredChips.push(`Valor: R$ ${editAmount.trim()}`)
  }
  if (!visible.showOperation && editOperation) {
    inferredChips.push(`Tipo: ${OPERATION_LABELS[editOperation]}`)
  }
  if (!visible.showCategory && editOperation === 'income') {
    inferredChips.push(`Pote: ${CATEGORY_META.extra_income.label}`)
  } else if (!visible.showCategory && editCategory) {
    inferredChips.push(`Pote: ${CATEGORY_META[editCategory].label}`)
  }

  return (
    <form
      onSubmit={onSubmit}
      className="flex flex-col gap-4 py-2 font-sans animate-modal-slide-up"
    >
      <div className="p-3.5 rounded-2xl bg-theme-terra-light border border-theme-terra/40 text-theme-terra-text space-y-1">
        <p className="font-bold text-sm">{plan.message}</p>
        {inferredChips.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {inferredChips.map((chip) => (
              <span
                key={chip}
                className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-theme-surface border border-theme-border text-theme-primary"
              >
                ✓ {chip}
              </span>
            ))}
          </div>
        )}
      </div>

      <div>
        <label
          htmlFor="voice-edit-transcript"
          className="block text-xs font-bold text-theme-primary mb-1"
        >
          O que você disse (pode editar)
        </label>
        <input
          id="voice-edit-transcript"
          type="text"
          required
          maxLength={120}
          value={editTranscript}
          onChange={(e) => onTranscriptChange(e.target.value)}
          className="w-full px-3.5 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
        />
      </div>

      {visible.showAmount && (
        <div>
          <label
            htmlFor="voice-edit-amount"
            className="block text-xs font-bold text-theme-primary mb-1"
          >
            Valor (R$)
          </label>
          <input
            id="voice-edit-amount"
            type="text"
            inputMode="decimal"
            autoFocus
            placeholder="Ex: 35,50"
            value={editAmount}
            onChange={(e) => onAmountChange(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-base font-bold focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
          />
        </div>
      )}

      {visible.showOperation && (
        <div>
          <p className="text-xs font-bold text-theme-primary mb-1.5">
            Tipo de registro
          </p>
          <div className="grid grid-cols-2 gap-2">
            {OPERATION_OPTIONS.map((option) => {
              const isSelected = editOperation === option.value
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => onOperationChange(option.value)}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition-all ${
                    isSelected
                      ? 'border-theme-sage bg-theme-sage-light text-theme-sage-text ring-2 ring-theme-sage/20'
                      : 'border-theme-border bg-theme-surface text-theme-secondary'
                  }`}
                >
                  {option.label}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {visible.showCategory && (
        <div>
          <p className="text-xs font-bold text-theme-primary mb-1.5">
            Pote
          </p>
          <div className="grid grid-cols-3 gap-2">
            {(['survival', 'future', 'free'] as ExpenseBucketCategory[]).map((cat) => {
              const meta = CATEGORY_META[cat]
              const isSelected = editCategory === cat
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => onCategoryChange(cat)}
                  className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all flex flex-col items-center gap-1 ${
                    isSelected
                      ? 'border-theme-sage bg-theme-sage-light text-theme-sage-text ring-2 ring-theme-sage/20'
                      : 'border-theme-border bg-theme-surface text-theme-secondary'
                  }`}
                >
                  <meta.Icon size={16} />
                  <span>{meta.label}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {editValidationError && (
        <p
          role="alert"
          className="text-xs font-semibold text-theme-danger px-1"
        >
          {editValidationError}
        </p>
      )}

      <div className="flex gap-3 pt-1">
        {canReRecord && (
          <button
            type="button"
            onClick={onReRecord}
            className="flex-1 py-3.5 rounded-2xl font-bold text-sm font-sans active:scale-95 transition-transform flex items-center justify-center gap-2 border border-theme-border bg-theme-surface-alt text-theme-secondary"
          >
            <Mic size={16} />
            Regravar
          </button>
        )}
        <button
          id="btn-complete-confirm"
          type="submit"
          className="flex-2 flex-grow py-3.5 rounded-2xl font-bold text-sm text-white font-sans active:scale-95 transition-transform flex items-center justify-center gap-2"
          style={{ background: 'var(--color-sage)' }}
        >
          <Check size={16} />
          Confirmar
        </button>
      </div>
    </form>
  )
}
