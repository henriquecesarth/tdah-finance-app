import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Loader2, Plus, Sprout } from 'lucide-react'
import type { FutureContribution, UserProfile } from '../../types/finance'
import { addFutureContribution, fetchFutureContributions, updateUserProfile } from '../../services/financeService'
import { playSuccessChime, triggerHaptic } from '../../utils/feedback'
import { createIdempotencyKey } from '../../services/idempotency'

interface FutureBucketScreenProps { profile: UserProfile | null; onBack: () => void; onUpdated: () => void }
const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const monthNames = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']

export function FutureBucketScreen({ profile, onBack, onUpdated }: FutureBucketScreenProps) {
  const [contributions, setContributions] = useState<FutureContribution[]>([])
  const [amount, setAmount] = useState('')
  const [isDepositOpen, setIsDepositOpen] = useState(false)
  const [initialBalance, setInitialBalance] = useState(String(profile?.initialFutureBalance ?? 0))
  const [isSaving, setIsSaving] = useState(false)
  const depositCommandKeyRef = useRef<string | null>(null)
  async function load() { setContributions(await fetchFutureContributions()) }
  useEffect(() => { void load() }, [])
  useEffect(() => { setInitialBalance(String(profile?.initialFutureBalance ?? 0)) }, [profile?.initialFutureBalance])
  const currentYear = new Date().getFullYear()
  const monthlyTotals = useMemo(() => monthNames.map((_, month) => contributions.filter((item) => { const date = new Date(item.createdAt); return date.getFullYear() === currentYear && date.getMonth() === month }).reduce((sum, item) => sum + item.amount, 0)), [contributions, currentYear])
  const total = (profile?.initialFutureBalance ?? 0) + contributions.reduce((sum, item) => sum + item.amount, 0)
  const max = Math.max(...monthlyTotals, 1)
  async function saveDeposit() { const value = parseFloat(amount.replace(',', '.')); if (!value || value <= 0) return; depositCommandKeyRef.current ??= createIdempotencyKey(); setIsSaving(true); const result = await addFutureContribution(value, 'adhoc_deposit', 'Aporte avulso para o Futuro', depositCommandKeyRef.current); setIsSaving(false); if (result.success) { depositCommandKeyRef.current = null; setAmount(''); setIsDepositOpen(false); triggerHaptic(40); playSuccessChime(); await load(); onUpdated() } }
  async function saveInitial() { const value = Math.max(0, parseFloat(initialBalance.replace(',', '.')) || 0); await updateUserProfile({ initialFutureBalance: value }); onUpdated() }
  return <div className="px-5 mt-4 pb-40 space-y-5 font-sans animate-modal-slide-up">
    <button type="button" onClick={onBack} className="flex items-center gap-1 text-sm font-bold text-theme-secondary"><ArrowLeft size={17} />Voltar</button>
    <div><p className="text-xs font-bold uppercase tracking-wider text-theme-sage-text">Pote Futuro</p><h2 className="text-xl font-bold text-theme-primary">Sua colheita, no seu ritmo</h2></div>
    <section className="p-5 rounded-card bg-theme-sage-light border border-theme-sage/30 text-center space-y-2"><div className="w-12 h-12 mx-auto rounded-2xl bg-theme-sage text-white flex items-center justify-center"><Sprout size={24} /></div><p className="text-3xl font-bold text-theme-primary font-display">{money(total)}</p><p className="text-sm font-bold text-theme-sage-text">protegidos para o seu amanhã 🌿</p></section>
    <button type="button" onClick={() => setIsDepositOpen(true)} className="w-full py-3.5 rounded-2xl bg-theme-sage text-white font-bold text-sm flex items-center justify-center gap-2"><Plus size={18} />Guardar Valor Avulso</button>
    <section className="p-4 rounded-2xl bg-theme-surface border border-theme-border space-y-2"><label className="text-xs font-bold text-theme-primary">Saldo inicial que você já tinha guardado</label><div className="flex gap-2"><input type="number" min="0" step="0.01" value={initialBalance} onChange={(event) => setInitialBalance(event.target.value)} className="min-w-0 flex-1 px-3 py-2 rounded-xl border border-theme-border bg-theme-bg text-theme-primary" /><button type="button" onClick={() => void saveInitial()} className="px-3 rounded-xl border border-theme-sage text-theme-sage-text text-xs font-bold">Salvar</button></div></section>
    <section className="p-4 rounded-2xl bg-theme-surface border border-theme-border space-y-4"><div><h3 className="text-base font-bold text-theme-primary">Linha do Tempo da Colheita</h3><p className="text-xs text-theme-secondary">Cada pequena semente guardada constrói a sua tranquilidade!</p></div><div className="space-y-2">{monthlyTotals.map((value, index) => <div key={monthNames[index]} className="flex items-center gap-2"><span className="w-7 text-[11px] font-bold text-theme-muted">{monthNames[index]}</span><div className="h-2.5 flex-1 rounded-full bg-theme-surface-alt overflow-hidden"><div className="h-full rounded-full bg-theme-sage transition-all" style={{ width: `${(value / max) * 100}%` }} /></div><span className="w-20 text-right text-[11px] text-theme-secondary">{value ? money(value) : '—'}</span></div>)}</div></section>
    {isDepositOpen && <div role="dialog" aria-modal="true" aria-label="Guardar valor avulso" className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center p-4"><div className="w-full max-w-sm p-5 rounded-card bg-theme-surface border border-theme-border shadow-2xl space-y-4"><h3 className="text-lg font-bold text-theme-primary">Guardar para o Futuro 🌿</h3><input autoFocus type="number" min="0" step="0.01" value={amount} onChange={(event) => { depositCommandKeyRef.current = null; setAmount(event.target.value) }} placeholder="R$ 0,00" className="w-full px-3 py-3 rounded-xl border border-theme-border bg-theme-bg text-theme-primary" /><div className="flex gap-2"><button type="button" onClick={() => { depositCommandKeyRef.current = null; setIsDepositOpen(false) }} className="flex-1 py-3 rounded-2xl border border-theme-border text-theme-primary font-bold text-sm">Cancelar</button><button type="button" disabled={isSaving || !amount} onClick={() => void saveDeposit()} className="flex-1 py-3 rounded-2xl bg-theme-sage text-white font-bold text-sm disabled:opacity-50 flex justify-center items-center gap-1">{isSaving && <Loader2 size={16} className="animate-spin" />}Guardar</button></div></div></div>}
  </div>
}
