import { Mic, MicOff, Sparkles } from 'lucide-react'

interface ManualInputViewProps {
  title: string
  message: string
  manualText: string
  onManualTextChange: (value: string) => void
  onSubmit: () => void
  isSupported: boolean
  onTryMicrophone: () => void
}

export function ManualInputView({
  title,
  message,
  manualText,
  onManualTextChange,
  onSubmit,
  isSupported,
  onTryMicrophone,
}: ManualInputViewProps) {
  return (
    <div className="flex flex-col gap-4 py-2 font-sans animate-modal-slide-up">
      <div className="p-4 rounded-2xl bg-theme-terra-light border border-theme-terra/40 text-theme-terra-text space-y-1.5">
        <p className="font-bold text-sm flex items-center gap-1.5">
          <MicOff size={18} />
          <span>{title}</span>
        </p>
        <p className="text-xs opacity-90 leading-relaxed">
          {message}
        </p>
      </div>

      <div>
        <label className="block text-xs font-bold text-theme-primary mb-1">
          Cole ou digite seu gasto aqui
        </label>
        <textarea
          rows={3}
          required
          autoFocus
          placeholder="Ex: Gastei 35 reais no almoço"
          value={manualText}
          onChange={(e) => onManualTextChange(e.target.value)}
          className="w-full p-3 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm focus:outline-none focus:ring-2 focus:ring-theme-sage/40 resize-none"
        />
      </div>

      <button
        type="button"
        disabled={!manualText.trim()}
        onClick={onSubmit}
        className="w-full py-3.5 rounded-xl bg-theme-sage text-white font-bold text-sm shadow-sm hover:opacity-90 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
      >
        <Sparkles size={18} />
        <span>Processar com IA ✨</span>
      </button>

      {isSupported && (
        <button
          type="button"
          onClick={onTryMicrophone}
          className="w-full py-3 rounded-xl border border-theme-border bg-theme-surface-alt text-theme-secondary font-bold text-xs flex items-center justify-center gap-2 active:scale-95 transition-transform"
        >
          <Mic size={16} />
          <span>Tentar usar o microfone</span>
        </button>
      )}
    </div>
  )
}
