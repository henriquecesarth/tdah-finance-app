import { ShieldCheck } from 'lucide-react'

interface BreathingRoomCardProps {
  isFullyCovered: boolean
  coveredUntilDay: number
}

export function BreathingRoomCard({ isFullyCovered, coveredUntilDay }: BreathingRoomCardProps) {
  return <section className="mx-5 mt-2 p-4 rounded-2xl border border-theme-border font-sans" style={{ background: '#F7F4EB' }} aria-label="Dias de respiro">
    <div className="flex items-start gap-3">
      <div className="w-9 h-9 shrink-0 rounded-xl bg-theme-sage-light text-theme-sage flex items-center justify-center"><ShieldCheck size={19} /></div>
      <div>
        <p className="text-sm font-bold text-theme-primary">{isFullyCovered ? '🛡️ Suas contas essenciais do mês estão 100% pagas até o fim do mês!' : `🛡️ Suas contas essenciais estão garantidas até o dia ${coveredUntilDay}!`}</p>
        <p className="text-xs text-theme-secondary mt-1 leading-relaxed">{isFullyCovered ? 'Pode respirar fundo. Suas necessidades básicas estão protegidas.' : 'Você já tem clareza sobre o que está protegido neste ciclo.'}</p>
      </div>
    </div>
  </section>
}
