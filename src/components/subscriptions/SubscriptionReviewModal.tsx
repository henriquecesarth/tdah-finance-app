import { useEffect, useRef, useState } from 'react'
import confetti from 'canvas-confetti'
import { Check, Rocket, Sparkles, X } from 'lucide-react'
import type { FixedExpense } from '../../types/finance'
import { cancelSubscriptionAndSave } from '../../services/financeService'
import { playSuccessChime, triggerHaptic } from '../../utils/feedback'
import { createIdempotencyKey } from '../../services/idempotency'

interface SubscriptionReviewModalProps { isOpen: boolean; expenses: FixedExpense[]; onClose: () => void; onUpdated: () => void }
const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export function SubscriptionReviewModal({ isOpen, expenses, onClose, onUpdated }: SubscriptionReviewModalProps) {
  const [index, setIndex] = useState(0)
  const [savedAnnual, setSavedAnnual] = useState<number | null>(null)
  const cancelCommandKeyRef = useRef<string | null>(null)
  useEffect(() => { if (isOpen) { setIndex(0); setSavedAnnual(null); cancelCommandKeyRef.current = null } }, [isOpen])
  if (!isOpen) return null
  const expense = expenses[index]
  const next = () => index + 1 < expenses.length ? setIndex(index + 1) : onClose()
  async function cancel() {
    if (!expense) return
    cancelCommandKeyRef.current ??= createIdempotencyKey()
    const result = await cancelSubscriptionAndSave(expense, cancelCommandKeyRef.current)
    if (result.success) {
      cancelCommandKeyRef.current = null
      const annual = expense.amount * 12
      setSavedAnnual(annual); triggerHaptic([60, 30, 60]); playSuccessChime(); onUpdated()
      try { confetti({ particleCount: 45, spread: 55, origin: { y: 0.65 }, colors: ['#87A96B', '#DDA15E', '#F4ACB7'] }) } catch { /* visual enhancement only */ }
    }
  }
  return <div role="dialog" aria-modal="true" aria-label="Limpeza de Primavera" className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
    <div className="w-full max-w-sm rounded-card bg-theme-surface border border-theme-border shadow-2xl p-6 space-y-5 text-center font-sans">
      <button type="button" onClick={onClose} aria-label="Fechar" className="float-right text-theme-muted"><X size={19} /></button>
      {savedAnnual !== null ? <><div className="w-16 h-16 mx-auto rounded-full bg-theme-sage-light text-theme-sage flex items-center justify-center"><Sparkles size={30} /></div><h2 className="text-xl font-bold text-theme-primary">Incrível!</h2><p className="text-sm text-theme-secondary">Você economizou <strong className="text-theme-sage-text">{money(savedAnnual)}/ano</strong> para o seu futuro! 🌿</p><button type="button" onClick={() => { setSavedAnnual(null); next() }} className="w-full py-3 rounded-2xl bg-theme-sage text-white font-bold text-sm">Continuar</button></> : !expense ? <><div className="w-16 h-16 mx-auto rounded-full bg-theme-sage-light text-theme-sage flex items-center justify-center"><Check size={30} /></div><h2 className="text-xl font-bold text-theme-primary">Tudo revisado!</h2><p className="text-sm text-theme-secondary">Nenhuma assinatura para revisar agora. Você está cuidando bem do seu espaço. 🌿</p></> : <><span className="text-xs font-bold uppercase tracking-wider text-theme-sage-text">Limpeza de Primavera 🧹 · {index + 1}/{expenses.length}</span><div className="p-4 rounded-2xl bg-theme-surface-alt border border-theme-border"><p className="text-lg font-bold text-theme-primary">{expense.title}</p><p className="text-sm text-theme-secondary mt-1">{money(expense.amount)}/mês</p></div><p className="text-sm font-semibold text-theme-primary">Você ainda está usando e aproveitando esse serviço?</p><div className="space-y-2"><button type="button" onClick={next} className="w-full py-3 rounded-2xl bg-theme-sage text-white font-bold text-sm">Sim, continuar usufruindo 🌿</button><button type="button" onClick={() => void cancel()} className="w-full py-3 rounded-2xl border border-theme-gold bg-theme-gold-light text-theme-gold-text font-bold text-sm flex items-center justify-center gap-2"><Rocket size={16} />Cancelei! Mover valor pro Pote Futuro</button></div></>}
    </div>
  </div>
}
