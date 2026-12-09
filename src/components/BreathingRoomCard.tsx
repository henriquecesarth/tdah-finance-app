import { useState } from 'react'
import { Check, Loader2, ShieldCheck } from 'lucide-react'
import type { FixedBillItem } from '../domain/financialPanorama'

interface BreathingRoomCardProps {
  hasFixedExpenses?: boolean
  isFullyCovered: boolean
  coveredUntilDay: number
  paidBillsCount?: number
  totalBillsCount?: number
  paidFixedBills?: number
  pendingFixedBills?: number
  nextPendingBill?: FixedBillItem | null
  onPayNextBill?: (expenseId: string) => Promise<void>
  onViewAllBills?: () => void
  onSetupFixedExpenses?: () => void
}

function formatCurrency(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export function BreathingRoomCard({
  hasFixedExpenses = true,
  isFullyCovered,
  coveredUntilDay,
  paidBillsCount = 0,
  totalBillsCount = 0,
  paidFixedBills = 0,
  pendingFixedBills = 0,
  nextPendingBill = null,
  onPayNextBill,
  onViewAllBills,
  onSetupFixedExpenses,
}: BreathingRoomCardProps) {
  const [isPaying, setIsPaying] = useState(false)

  const allBillsPaid = totalBillsCount > 0 && paidBillsCount === totalBillsCount

  const title = !hasFixedExpenses
    ? '🏡 Cadastre suas contas fixas para ativar seu escudo do mês'
    : allBillsPaid
    ? `🛡️ Todas as ${totalBillsCount} contas fixas do mês estão pagas!`
    : totalBillsCount > 0
    ? `🛡️ Contas fixas do mês: ${paidBillsCount} de ${totalBillsCount} pagas`
    : isFullyCovered
    ? '🛡️ Suas contas essenciais do mês estão 100% cobertas!'
    : `🛡️ Suas contas essenciais estão garantidas até o dia ${coveredUntilDay}!`

  const description = !hasFixedExpenses
    ? 'Adicione aluguel, luz ou internet em Ajustes para acompanhar vencimentos e marcar cada conta paga com 1 toque.'
    : allBillsPaid
    ? `Total pago no ciclo: ${formatCurrency(paidFixedBills)}. Pode respirar fundo!`
    : totalBillsCount > 0
    ? `Pagas: ${formatCurrency(paidFixedBills)} • Faltam vencer: ${formatCurrency(pendingFixedBills)}${
        !isFullyCovered ? ` (cobertura atual até dia ${coveredUntilDay})` : ''
      }`
    : isFullyCovered
    ? 'Pode respirar fundo. Suas necessidades básicas estão protegidas.'
    : 'Você já tem clareza sobre o que está protegido neste ciclo.'

  const dueHint = nextPendingBill
    ? nextPendingBill.status === 'overdue' && nextPendingBill.dueDay
      ? `venceu dia ${nextPendingBill.dueDay}`
      : nextPendingBill.status === 'due_today'
      ? 'vence hoje!'
      : nextPendingBill.dueDay
      ? `vence dia ${nextPendingBill.dueDay}`
      : 'sem dia definido'
    : null

  async function handleQuickPay() {
    if (!nextPendingBill || !onPayNextBill || isPaying) return
    setIsPaying(true)
    try {
      await onPayNextBill(nextPendingBill.id)
    } finally {
      setIsPaying(false)
    }
  }

  return (
    <section
      className="mx-5 mt-3 p-4 rounded-2xl border border-theme bg-theme-surface shadow-theme-card font-sans space-y-3"
      aria-label="Escudo das contas fixas"
    >
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 shrink-0 rounded-xl bg-theme-sage-light text-theme-sage flex items-center justify-center">
          <ShieldCheck size={19} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-theme-primary">{title}</p>
          <p className="text-xs text-theme-secondary mt-1 leading-relaxed">{description}</p>
          {!hasFixedExpenses && onSetupFixedExpenses && (
            <button
              type="button"
              onClick={onSetupFixedExpenses}
              className="mt-2.5 text-xs font-bold text-theme-sage-text underline underline-offset-4 hover:opacity-80 cursor-pointer"
            >
              Cadastrar contas fixas →
            </button>
          )}
        </div>
      </div>

      {hasFixedExpenses && nextPendingBill && (
        <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-theme-surface-alt border border-theme-border">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-theme-muted">
              Próxima conta ({dueHint})
            </p>
            <p className="text-xs font-bold text-theme-primary truncate mt-0.5">
              {nextPendingBill.title} • {formatCurrency(nextPendingBill.amount)}
            </p>
          </div>
          {onPayNextBill && (
            <button
              type="button"
              disabled={isPaying}
              onClick={() => void handleQuickPay()}
              className="px-3 py-2 rounded-xl bg-theme-sage text-white text-xs font-bold hover:opacity-95 active:scale-95 disabled:opacity-50 transition-all flex items-center gap-1 shrink-0 cursor-pointer"
            >
              {isPaying ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              <span>Marcar paga</span>
            </button>
          )}
        </div>
      )}

      {hasFixedExpenses && totalBillsCount > 0 && onViewAllBills && (
        <button
          type="button"
          onClick={onViewAllBills}
          className="text-xs font-bold text-theme-sage-text hover:underline cursor-pointer"
        >
          Ver checklist completo do Pote Sobrevivência →
        </button>
      )}
    </section>
  )
}
