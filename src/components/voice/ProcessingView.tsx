import { Loader2 } from 'lucide-react'

interface ProcessingViewProps {
  transcript: string
}

export function ProcessingView({ transcript }: ProcessingViewProps) {
  return (
    <div className="flex flex-col items-center gap-5 py-6">
      <div
        className="w-20 h-20 rounded-full flex items-center justify-center"
        style={{ background: 'var(--color-sage-light)' }}
      >
        <Loader2
          size={36}
          className="animate-spin"
          style={{ color: 'var(--color-sage)' }}
        />
      </div>
      <div className="text-center">
        <p className="text-lg font-bold text-theme-primary font-sans mb-1">
          Entendendo...
        </p>
        <p className="text-sm text-theme-secondary font-sans">
          A IA está analisando o que você falou
        </p>
      </div>
      <div
        className="w-full rounded-xl px-4 py-3"
        style={{ background: 'var(--color-surface-alt)', border: '1px solid var(--color-border)' }}
      >
        <p className="text-sm text-theme-secondary italic font-sans text-center">
          "{transcript}"
        </p>
      </div>
    </div>
  )
}
