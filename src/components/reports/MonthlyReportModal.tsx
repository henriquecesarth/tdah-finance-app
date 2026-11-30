import { useEffect, useState } from 'react'
import { Heart, Loader2, Sparkles, Sprout, X } from 'lucide-react'
import type { UserProfile } from '../../types/finance'
import { fetchMonthlyReport, generateMonthlyReflection, type MonthlyReportData } from '../../services/monthlyReport'

interface MonthlyReportModalProps { isOpen: boolean; profile: UserProfile | null; monthKey?: string; onClose: () => void }
const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export function MonthlyReportModal({ isOpen, profile, monthKey, onClose }: MonthlyReportModalProps) {
  const [report, setReport] = useState<MonthlyReportData | null>(null)
  const [reflection, setReflection] = useState('')
  useEffect(() => {
    if (!isOpen || !profile) return
    setReport(null); setReflection('')
    void fetchMonthlyReport(profile, monthKey).then(async (next) => { setReport(next); setReflection(await generateMonthlyReflection(next)) })
  }, [isOpen, profile, monthKey])
  if (!isOpen) return null
  const rows = report ? [
    { label: 'Sobrevivência', value: report.spending.survival, limit: report.limits.survival, color: 'var(--color-terra)' },
    { label: 'Pote Livre', value: report.spending.free, limit: report.limits.free, color: 'var(--color-rose)' },
    { label: 'Futuro', value: report.spending.future, limit: report.limits.future, color: 'var(--color-gold)' },
  ] : []
  return <div role="dialog" aria-modal="true" aria-label="Relatório do mês fechado" className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
    <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-card bg-theme-surface border border-theme-border shadow-2xl p-5 space-y-5 animate-modal-slide-up font-sans">
      <div className="flex justify-between gap-4"><div className="flex gap-3"><div className="w-11 h-11 rounded-2xl bg-theme-sage-light text-theme-sage flex items-center justify-center"><Sprout size={23} /></div><div><p className="text-xs font-bold text-theme-sage-text uppercase tracking-wider">Mês fechado</p><h2 className="text-xl font-bold text-theme-primary capitalize">{report?.monthLabel ?? 'Seu resumo'}</h2></div></div><button type="button" onClick={onClose} aria-label="Fechar relatório" className="p-2 h-fit rounded-xl text-theme-muted hover:bg-theme-surface-alt"><X size={18} /></button></div>
      {!report ? <div className="py-12 flex flex-col items-center gap-3 text-theme-secondary text-sm"><Loader2 className="animate-spin text-theme-sage" /><span>Preparando suas conquistas...</span></div> : <>
        <section className="grid grid-cols-1 gap-2">
          <div className="p-3 rounded-2xl bg-theme-gold-light"><p className="text-xs font-bold text-theme-gold-text">Total guardado no Futuro</p><p className="text-xl font-bold text-theme-primary mt-1">{money(report.futureSaved)}</p></div>
          {report.titheAmount > 0 && <div className="p-3 rounded-2xl bg-theme-sage-light"><p className="text-xs font-bold text-theme-sage-text">Dízimo / contribuição</p><p className="text-xl font-bold text-theme-primary mt-1">{money(report.titheAmount)}</p></div>}
          <div className="p-3 rounded-2xl bg-theme-rose-light"><p className="text-sm font-bold text-theme-rose-text">Você evitou {money(report.impulseSavings)} em compras por impulso este mês! 🌿</p></div>
        </section>
        <section className="space-y-3"><h3 className="text-sm font-bold text-theme-primary">Seu ritmo pelos potes</h3>{rows.map((row) => { const pct = row.limit > 0 ? Math.min((row.value / row.limit) * 100, 100) : 0; return <div key={row.label}><div className="flex justify-between text-xs mb-1"><span className="font-semibold text-theme-secondary">{row.label}</span><span className="text-theme-muted">{pct.toFixed(0)}% usado</span></div><div className="h-2.5 rounded-full bg-theme-surface-alt overflow-hidden"><div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: row.color }} /></div></div> })}</section>
        <section className="p-4 rounded-2xl border border-theme-sage/30 bg-theme-sage-light space-y-2"><div className="flex gap-2 items-center text-theme-sage-text"><Heart size={17} /><h3 className="text-sm font-bold">Uma reflexão para você</h3></div><p className="text-sm leading-relaxed text-theme-primary">{reflection || 'Preparando uma mensagem acolhedora...'}</p></section>
        <button type="button" onClick={onClose} className="w-full py-3.5 rounded-2xl bg-theme-sage text-white font-bold text-sm flex items-center justify-center gap-2"><Sparkles size={17} />Começar o novo mês com carinho</button>
      </>}
    </div>
  </div>
}
