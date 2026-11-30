import { X, Sprout } from 'lucide-react'
import type { ParsedTransaction } from '../../types/finance'
import { simulatePurchase } from '../../services/decisionEngine'

interface PurchaseDecisionModalProps {
  decision: ParsedTransaction | null
  currentDailyAllowance: number
  daysLeftInMonth: number
  onClose: () => void
}

const money = (value: number) => value.toLocaleString('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})

export function PurchaseDecisionModal({
  decision,
  currentDailyAllowance,
  daysLeftInMonth,
  onClose,
}: PurchaseDecisionModalProps) {
  if (!decision) return null

  const result = simulatePurchase(
    decision.amount,
    currentDailyAllowance,
    daysLeftInMonth,
  )

  return <div role="dialog" aria-modal="true" aria-label="Decisão de compra" className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/40 p-4">
    <div className="w-full max-w-md rounded-card bg-theme-surface border border-theme-border shadow-2xl p-5 space-y-5 animate-modal-slide-up font-sans">
      <div className="flex justify-between gap-3">
        <div className="flex gap-3">
          <div className="w-11 h-11 shrink-0 rounded-2xl bg-theme-sage-light text-theme-sage flex items-center justify-center"><Sprout size={22} /></div>
          <div>
            <p className="text-xs font-bold text-theme-sage-text uppercase tracking-wider">Pausa para decidir</p>
            <h2 className="text-lg font-bold text-theme-primary">{decision.description}</h2>
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Fechar" className="p-1 text-theme-muted"><X size={20} /></button>
      </div>

      <div className="rounded-2xl bg-theme-sage-light px-3 py-2 text-xs font-bold text-theme-sage-text">
        Simulação — nenhum valor foi movimentado
      </div>

      {result.canAfford
        ? <p className="text-sm leading-relaxed text-theme-primary">Dá sim! 🌿 Esta compra cabe no saldo considerado. Veja com calma como ela mudaria sua Cota Diária.</p>
        : <p className="text-sm leading-relaxed text-theme-primary">Esta compra ultrapassaria seu Pote Livre em <strong>{money(result.overflowAmount)}</strong>. Tudo bem pausar e pensar com calma.</p>}

      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-theme-muted">Valor da compra</dt>
          <dd className="font-bold text-theme-primary">{money(result.purchaseAmount)}</dd>
        </div>
        <div>
          <dt className="text-theme-muted">Dias considerados</dt>
          <dd className="font-bold text-theme-primary">{result.daysRemaining}</dd>
        </div>
        <div>
          <dt className="text-theme-muted">Cota antes</dt>
          <dd className="font-bold text-theme-primary">{money(result.dailyAllowanceBefore)}/dia</dd>
        </div>
        <div>
          <dt className="text-theme-muted">Cota depois</dt>
          <dd className="font-bold text-theme-primary">{money(result.dailyAllowanceAfter)}/dia</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-theme-muted">Diferença diária</dt>
          <dd className="font-bold text-theme-primary">− {money(result.differencePerDay)}/dia</dd>
        </div>
      </dl>

      <button type="button" onClick={onClose} className="w-full py-3 rounded-2xl border border-theme-border text-theme-primary font-bold text-sm">
        Fechar simulação
      </button>
    </div>
  </div>
}
