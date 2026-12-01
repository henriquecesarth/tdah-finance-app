import { Check, MicOff, ShoppingBag } from 'lucide-react'
import { getVoiceConfirmationCopy } from '../../domain/voiceConfirmation'
import { CATEGORY_META, formatCurrency } from './voiceMeta'
import type { ParsedTransaction } from '../../types/finance'

interface ConfirmViewProps {
  parsed: ParsedTransaction
  onReRecord: () => void
  onConfirm: (parsed: ParsedTransaction) => void
}

export function ConfirmView({ parsed, onReRecord, onConfirm }: ConfirmViewProps) {
  const meta = CATEGORY_META[parsed.category]
  const CatIcon = meta.Icon
  const copy = getVoiceConfirmationCopy(parsed)

  return (
    <div className="flex flex-col gap-4 py-2">
      <p className="text-sm font-bold text-theme-muted uppercase tracking-widest font-sans text-center">
        {copy.heading}
      </p>

      {/* Parsed result card */}
      <div
        className="rounded-2xl p-5 space-y-4"
        style={{ background: 'var(--color-surface-alt)', border: '1px solid var(--color-border)' }}
      >
        {/* Amount */}
        <div className="text-center">
          <span
            className="text-4xl font-bold text-theme-primary"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {formatCurrency(parsed.amount)}
          </span>
        </div>

        {/* Description */}
        <p className="text-base text-theme-primary text-center font-sans">
          {parsed.description}
        </p>

        {/* Category pill */}
        <div className="flex justify-center">
          <div
            className="flex items-center gap-2 rounded-full px-4 py-1.5"
            style={{ background: meta.bgVar }}
          >
            <CatIcon size={14} style={{ color: meta.colorVar }} />
            <span
              className="text-sm font-bold font-sans"
              style={{ color: meta.colorVar }}
            >
              {meta.label}
            </span>
          </div>
        </div>

        {/* Impulse warning */}
        {copy.quarantineCallout && (
          <div
            className="flex items-start gap-2 rounded-xl px-3 py-2.5"
            style={{
              background:  'var(--color-terra-light)',
              border:      '1px solid var(--color-terra)',
            }}
          >
            <ShoppingBag
              size={15}
              className="shrink-0 mt-0.5"
              style={{ color: 'var(--color-terra-text)' }}
            />
            <p
              className="text-xs font-semibold font-sans leading-snug"
              style={{ color: 'var(--color-terra-text)' }}
            >
              {copy.quarantineCallout}
            </p>
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="flex gap-3">
        <button
          type="button"
          id="btn-confirm-cancel"
          onClick={onReRecord}
          className="flex-1 py-3.5 rounded-2xl font-bold text-sm font-sans active:scale-95 transition-transform flex items-center justify-center gap-2"
          style={{
            background: 'var(--color-surface-alt)',
            border:     '1px solid var(--color-border)',
            color:      'var(--color-text-secondary)',
          }}
        >
          <MicOff size={16} />
          Regravar
        </button>
        <button
          type="button"
          id="btn-confirm-save"
          onClick={() => onConfirm(parsed)}
          className="flex-2 flex-grow py-3.5 rounded-2xl font-bold text-sm text-white font-sans active:scale-95 transition-transform flex items-center justify-center gap-2"
          style={{ background: 'var(--color-sage)' }}
        >
          <Check size={16} />
          {copy.confirmLabel}
        </button>
      </div>
    </div>
  )
}
