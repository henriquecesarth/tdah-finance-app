import { useState } from 'react'
import { AlertTriangle, Loader2, X } from 'lucide-react'

interface ResetConfirmationModalProps { isOpen: boolean; onClose: () => void; onConfirm: () => Promise<void> }

export function ResetConfirmationModal({ isOpen, onClose, onConfirm }: ResetConfirmationModalProps) {
  const [confirmation, setConfirmation] = useState('')
  const [isResetting, setIsResetting] = useState(false)
  const [error, setError] = useState('')
  if (!isOpen) return null
  async function confirm() { setIsResetting(true); setError(''); try { await onConfirm() } catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível concluir agora.') } finally { setIsResetting(false) } }
  return <div role="dialog" aria-modal="true" aria-label="Confirmar recomeço" className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
    <div className="w-full max-w-sm rounded-card bg-theme-surface border border-theme-border shadow-2xl p-6 space-y-4 font-sans">
      <div className="flex justify-between"><div className="w-11 h-11 rounded-2xl bg-theme-terra-light text-theme-terra-text flex items-center justify-center"><AlertTriangle size={22} /></div><button type="button" onClick={onClose} disabled={isResetting} aria-label="Fechar" className="text-theme-muted"><X size={20} /></button></div>
      <div><h2 className="text-xl font-bold text-theme-primary">Quer recomeçar com a folha em branco?</h2><p className="text-sm text-theme-secondary leading-relaxed mt-2">Isso apagará suas transações, contas e metas cadastradas para que você possa reconfigurar tudo do zero.</p></div>
      <label className="block text-xs font-bold text-theme-primary">Digite <strong>ZERAR</strong> para liberar a confirmação<input autoFocus value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="w-full mt-2 px-3 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm" /></label>
      {error && <p className="text-xs text-theme-danger">{error}</p>}
      <div className="flex gap-2"><button type="button" onClick={onClose} disabled={isResetting} className="flex-1 py-3 rounded-2xl border border-theme-border text-theme-primary font-bold text-sm">Cancelar / Voltar</button><button type="button" disabled={confirmation !== 'ZERAR' || isResetting} onClick={() => void confirm()} className="flex-1 py-3 rounded-2xl bg-theme-terra text-white font-bold text-sm disabled:opacity-40 flex justify-center items-center gap-1">{isResetting && <Loader2 size={16} className="animate-spin" />}Sim, Limpar Tudo e Recomeçar</button></div>
    </div>
  </div>
}
