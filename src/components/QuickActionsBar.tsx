import { Mic, PenLine, DollarSign, HelpCircle } from 'lucide-react'

interface QuickActionsBarProps {
  onVoicePress: () => void
  onManualPress: () => void
  onAddIncomePress: () => void
  onSimulatePress: () => void
}

export function QuickActionsBar({
  onVoicePress,
  onManualPress,
  onAddIncomePress,
  onSimulatePress,
}: QuickActionsBarProps) {
  return (
    <section aria-label="Ações rápidas" className="px-5 mt-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <button
          type="button"
          id="btn-quick-voice"
          onClick={onVoicePress}
          className="py-2.5 px-3 rounded-2xl bg-theme-sage text-white font-bold text-xs hover:opacity-95 active:scale-95 transition-all flex items-center justify-center gap-1.5 shadow-sm cursor-pointer min-h-[44px]"
        >
          <Mic size={15} />
          <span>Falar gasto</span>
        </button>

        <button
          type="button"
          id="btn-quick-manual"
          onClick={onManualPress}
          className="py-2.5 px-3 rounded-2xl bg-theme-surface border border-theme-border text-theme-primary font-bold text-xs hover:bg-theme-surface-alt active:scale-95 transition-all flex items-center justify-center gap-1.5 shadow-sm cursor-pointer min-h-[44px]"
        >
          <PenLine size={15} className="text-theme-sage-text" />
          <span>Lançar manual</span>
        </button>

        <button
          type="button"
          id="btn-add-income-shortcut"
          onClick={onAddIncomePress}
          className="py-2.5 px-3 rounded-2xl bg-theme-sage-light border border-theme-sage/40 text-theme-sage-text font-bold text-xs hover:opacity-90 active:scale-95 transition-all flex items-center justify-center gap-1.5 shadow-sm cursor-pointer min-h-[44px]"
        >
          <DollarSign size={15} />
          <span>+ Entrou R$</span>
        </button>

        <button
          type="button"
          id="btn-quick-simulate"
          onClick={onSimulatePress}
          className="py-2.5 px-3 rounded-2xl bg-theme-gold-light border border-theme-gold/40 text-theme-gold-text font-bold text-xs hover:opacity-90 active:scale-95 transition-all flex items-center justify-center gap-1.5 shadow-sm cursor-pointer min-h-[44px]"
        >
          <HelpCircle size={15} />
          <span>Posso comprar?</span>
        </button>
      </div>
    </section>
  )
}
