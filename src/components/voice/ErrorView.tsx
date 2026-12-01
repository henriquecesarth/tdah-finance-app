import { AlertCircle, RotateCcw } from 'lucide-react'

interface ErrorViewProps {
  message: string
  onRetryVoice: () => void
  onSwitchToManual: () => void
}

export function ErrorView({ message, onRetryVoice, onSwitchToManual }: ErrorViewProps) {
  return (
    <div className="flex flex-col items-center gap-4 py-4">
      <div
        className="w-20 h-20 rounded-full flex items-center justify-center"
        style={{ background: 'var(--color-danger-light)' }}
      >
        <AlertCircle size={40} style={{ color: 'var(--color-danger)' }} />
      </div>
      <div className="text-center">
        <p className="text-base font-bold text-theme-primary font-sans mb-1">
          Algo deu errado
        </p>
        <p className="text-sm text-theme-secondary font-sans">
          {message}
        </p>
      </div>
      <button
        type="button"
        id="btn-retry-voice"
        onClick={onRetryVoice}
        className="w-full py-4 rounded-2xl font-bold text-base text-white font-sans active:scale-95 transition-transform flex items-center justify-center gap-2"
        style={{ background: 'var(--color-sage)' }}
      >
        <RotateCcw size={18} />
        Tentar novamente
      </button>
      <button
        type="button"
        onClick={onSwitchToManual}
        className="w-full py-3 rounded-2xl font-bold text-sm text-theme-secondary font-sans border border-theme-border bg-theme-surface-alt active:scale-95 transition-transform"
      >
        Digitar em vez de falar
      </button>
    </div>
  )
}
