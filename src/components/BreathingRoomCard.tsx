import { ShieldCheck } from 'lucide-react'

interface BreathingRoomCardProps {
  hasFixedExpenses?: boolean
  isFullyCovered: boolean
  coveredUntilDay: number
  onSetupFixedExpenses?: () => void
}

export function BreathingRoomCard({
  hasFixedExpenses = true,
  isFullyCovered,
  coveredUntilDay,
  onSetupFixedExpenses,
}: BreathingRoomCardProps) {
  const title = !hasFixedExpenses
    ? '🏡 Cadastre suas contas fixas para ativar seu escudo do mês'
    : isFullyCovered
    ? '🛡️ Suas contas essenciais do mês estão 100% pagas até o fim do mês!'
    : `🛡️ Suas contas essenciais estão garantidas até o dia ${coveredUntilDay}!`

  const description = !hasFixedExpenses
    ? 'Adicione aluguel, luz ou internet em Ajustes para acompanhar até que dia suas contas essenciais estão cobertas.'
    : isFullyCovered
    ? 'Pode respirar fundo. Suas necessidades básicas estão protegidas.'
    : 'Você já tem clareza sobre o que está protegido neste ciclo.'

  return (
    <section className="mx-5 mt-2 p-4 rounded-2xl border border-theme-border font-sans" style={{ background: '#F7F4EB' }} aria-label="Dias de respiro">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 shrink-0 rounded-xl bg-theme-sage-light text-theme-sage flex items-center justify-center"><ShieldCheck size={19} /></div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-theme-primary">{title}</p>
          <p className="text-xs text-theme-secondary mt-1 leading-relaxed">{description}</p>
          {!hasFixedExpenses && onSetupFixedExpenses && (
            <button
              type="button"
              onClick={onSetupFixedExpenses}
              className="mt-2.5 text-xs font-bold text-theme-sage-text underline underline-offset-4 hover:opacity-80"
            >
              Cadastrar contas fixas →
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
