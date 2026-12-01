import { Check, RotateCcw } from 'lucide-react'
import { getVoiceConfirmationCopy } from '../../domain/voiceConfirmation'
import { CATEGORY_META, UNDO_SECONDS, formatCurrency } from './voiceMeta'
import type { ParsedTransaction } from '../../types/finance'

function UndoSnackbar({ message, onUndo }: { message: string; onUndo: () => void }) {
  return (
    <div
      className="rounded-2xl overflow-hidden shadow-theme-card"
      style={{ background: 'var(--color-surface-alt)', border: '1px solid var(--color-border)' }}
    >
      {/* Draining progress bar */}
      <div
        className="h-1"
        style={{
          background:        'var(--color-sage)',
          animation:         `drain ${UNDO_SECONDS}s linear forwards`,
          transformOrigin:   'left',
        }}
      />
      <div className="flex items-center justify-between px-4 py-3">
        <p className="text-sm font-semibold text-theme-primary font-sans">
          {message}
        </p>
        <button
          type="button"
          onClick={onUndo}
          className="flex items-center gap-1.5 text-sm font-bold px-3 py-1.5 rounded-xl active:scale-95 transition-all"
          style={{
            color:       'var(--color-terra-text)',
            background:  'var(--color-terra-light)',
            border:      '1px solid var(--color-terra)',
          }}
        >
          <RotateCcw size={13} />
          Desfazer
        </button>
      </div>
    </div>
  )
}

interface SuccessViewProps {
  parsed: ParsedTransaction
  onUndo: () => void
}

export function SuccessView({ parsed, onUndo }: SuccessViewProps) {
  const meta = CATEGORY_META[parsed.category]
  const copy = getVoiceConfirmationCopy(parsed)

  return (
    <div className="flex flex-col items-center gap-5 py-4">
      {/* Animated checkmark */}
      <div
        className="w-20 h-20 rounded-full flex items-center justify-center animate-check-pop"
        style={{ background: 'var(--color-sage-light)' }}
      >
        <Check size={40} strokeWidth={3} style={{ color: 'var(--color-sage)' }} />
      </div>

      <div className="text-center">
        <p
          className="text-2xl font-bold text-theme-primary mb-1"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          {formatCurrency(parsed.amount)}
        </p>
        <p className="text-sm text-theme-secondary font-sans">
          {parsed.description}
        </p>
        <div className="flex justify-center mt-2">
          <span
            className="text-xs font-bold px-3 py-1 rounded-full font-sans"
            style={{ background: meta.bgVar, color: meta.colorVar }}
          >
            {meta.label}
          </span>
        </div>
      </div>

      <div className="w-full">
        <UndoSnackbar message={copy.snackbarText} onUndo={onUndo} />
      </div>
    </div>
  )
}
