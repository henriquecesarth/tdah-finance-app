import type { FormEvent } from 'react'
import { Check } from 'lucide-react'
import { CATEGORY_META } from './voiceMeta'
import type { BucketCategory } from '../../types/finance'

interface OfflineQuickFormProps {
  offlineAmount: string
  onAmountChange: (value: string) => void
  offlineDesc: string
  onDescChange: (value: string) => void
  offlineCategory: BucketCategory
  onCategoryChange: (cat: BucketCategory) => void
  offlineIsImpulse: boolean
  onImpulseChange: (value: boolean) => void
  onSubmit: (e: FormEvent) => void
}

export function OfflineQuickForm({
  offlineAmount,
  onAmountChange,
  offlineDesc,
  onDescChange,
  offlineCategory,
  onCategoryChange,
  offlineIsImpulse,
  onImpulseChange,
  onSubmit,
}: OfflineQuickFormProps) {
  return (
    <form onSubmit={onSubmit} className="space-y-4 py-2 animate-modal-slide-up font-sans">
      <div className="p-3.5 rounded-2xl bg-theme-terra-light border border-theme-terra/40 text-theme-terra-text text-xs space-y-1">
        <p className="font-bold text-sm">Você está sem sinal no momento! 🌿</p>
        <p className="opacity-90">
          A IA por voz precisa de internet, mas você pode digitar seu gasto rapidinho aqui para não esquecer.
        </p>
      </div>

      <div>
        <label className="block text-xs font-bold text-theme-primary mb-1">
          Valor (R$)
        </label>
        <input
          type="number"
          step="0.01"
          required
          autoFocus
          placeholder="Ex: 35,50"
          value={offlineAmount}
          onChange={(e) => onAmountChange(e.target.value)}
          className="w-full px-3.5 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-base font-bold focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
        />
      </div>

      <div>
        <label className="block text-xs font-bold text-theme-primary mb-1">
          Descrição
        </label>
        <input
          type="text"
          required
          placeholder="Ex: Almoço, Café, Livro"
          value={offlineDesc}
          onChange={(e) => onDescChange(e.target.value)}
          className="w-full px-3.5 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
        />
      </div>

      <div>
        <label className="block text-xs font-bold text-theme-primary mb-1.5">
          Categoria (Pote)
        </label>
        <div className="grid grid-cols-3 gap-2">
          {(['survival', 'future', 'free'] as BucketCategory[]).map((cat) => {
            const meta = CATEGORY_META[cat]
            const isSelected = offlineCategory === cat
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

      <label className="flex items-center gap-2.5 p-3 rounded-xl bg-theme-surface-alt border border-theme-border text-xs cursor-pointer">
        <input
          type="checkbox"
          checked={offlineIsImpulse}
          onChange={(e) => onImpulseChange(e.target.checked)}
          className="w-4 h-4 accent-theme-terra rounded"
        />
        <span className="text-theme-primary font-medium">
          Colocar na Quarentena de Impulsos (48h)
        </span>
      </label>

      <button
        type="submit"
        disabled={!offlineAmount || !offlineDesc.trim()}
        className="w-full py-3.5 rounded-xl bg-theme-sage text-white font-bold text-sm shadow-sm hover:opacity-90 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
      >
        <Check size={18} strokeWidth={3} />
        <span>Salvar Gasto Offline 🌿</span>
      </button>
    </form>
  )
}
