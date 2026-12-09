import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownLeft, ArrowLeft, Loader2, Plus, Sprout, TrendingUp } from 'lucide-react'
import { fromCents, sumSignedMoney, toCents } from '../../domain/financialCore'
import type { FutureProjections } from '../../domain/financialPanorama'
import type { FutureContribution, UserProfile } from '../../types/finance'
import {
  addFutureContribution,
  fetchFutureContributions,
  updateUserProfile,
  withdrawFromFuture,
} from '../../services/financeService'
import { playSuccessChime, triggerHaptic } from '../../utils/feedback'
import { createIdempotencyKey } from '../../services/idempotency'

interface FutureBucketScreenProps {
  profile: UserProfile | null
  futureProjections?: FutureProjections
  onBack: () => void
  onUpdated: () => void
}

const money = (value: number) =>
  value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const monthNames = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
]

function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
  })
}

export function FutureBucketScreen({
  profile,
  futureProjections,
  onBack,
  onUpdated,
}: FutureBucketScreenProps) {
  const [contributions, setContributions] = useState<FutureContribution[]>([])
  const [amount, setAmount] = useState('')
  const [isDepositOpen, setIsDepositOpen] = useState(false)
  const [isWithdrawOpen, setIsWithdrawOpen] = useState(false)
  const [withdrawAmount, setWithdrawAmount] = useState('')
  const [withdrawReason, setWithdrawReason] = useState('')
  const [withdrawError, setWithdrawError] = useState<string | null>(null)
  const [initialBalance, setInitialBalance] = useState(
    String(profile?.initialFutureBalance ?? 0),
  )
  const [isSaving, setIsSaving] = useState(false)
  const depositCommandKeyRef = useRef<string | null>(null)
  const withdrawCommandKeyRef = useRef<string | null>(null)

  async function load() {
    setContributions(await fetchFutureContributions())
  }

  useEffect(() => {
    void load()
  }, [])

  useEffect(() => {
    setInitialBalance(String(profile?.initialFutureBalance ?? 0))
  }, [profile?.initialFutureBalance])

  const currentYear = new Date().getFullYear()
  const monthlyTotals = useMemo(
    () =>
      monthNames.map((_, month) => {
        const items = contributions.filter((item) => {
          const date = new Date(item.createdAt)
          return date.getFullYear() === currentYear && date.getMonth() === month
        })
        return fromCents(sumSignedMoney(items.map((item) => toCents(item.amount))))
      }),
    [contributions, currentYear],
  )

  const total = fromCents(
    sumSignedMoney([
      toCents(profile?.initialFutureBalance ?? 0),
      ...contributions.map((item) => toCents(item.amount)),
    ]),
  )

  const max = Math.max(...monthlyTotals.map((v) => Math.max(v, 0)), 1)

  async function saveDeposit() {
    const value = parseFloat(amount.replace(',', '.'))
    if (!value || value <= 0) return
    depositCommandKeyRef.current ??= createIdempotencyKey()
    setIsSaving(true)
    const result = await addFutureContribution(
      value,
      'adhoc_deposit',
      'Aporte avulso para o Futuro',
      depositCommandKeyRef.current,
    )
    setIsSaving(false)
    if (result.success) {
      depositCommandKeyRef.current = null
      setAmount('')
      setIsDepositOpen(false)
      triggerHaptic(40)
      playSuccessChime()
      await load()
      onUpdated()
    }
  }

  async function saveWithdrawal() {
    setWithdrawError(null)
    const value = parseFloat(withdrawAmount.replace(',', '.'))
    if (!value || value <= 0) {
      setWithdrawError('Informe um valor válido maior que zero.')
      return
    }
    if (toCents(value) > toCents(total)) {
      setWithdrawError('Valor maior que o saldo disponível na reserva.')
      return
    }

    withdrawCommandKeyRef.current ??= createIdempotencyKey()
    setIsSaving(true)
    const result = await withdrawFromFuture(
      value,
      withdrawReason.trim() || 'Retirada da reserva do Futuro',
      withdrawCommandKeyRef.current,
    )
    setIsSaving(false)
    if (result.success) {
      withdrawCommandKeyRef.current = null
      setWithdrawAmount('')
      setWithdrawReason('')
      setIsWithdrawOpen(false)
      triggerHaptic(40)
      await load()
      onUpdated()
    } else {
      setWithdrawError(result.error || 'Não foi possível registrar a retirada.')
    }
  }

  async function saveInitial() {
    const value = Math.max(0, parseFloat(initialBalance.replace(',', '.')) || 0)
    await updateUserProfile({ initialFutureBalance: value })
    onUpdated()
  }

  const recentEntries = contributions.slice(0, 12)

  return (
    <div className="px-5 mt-4 pb-6 space-y-5 font-sans animate-modal-slide-up">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1 text-sm font-bold text-theme-secondary"
      >
        <ArrowLeft size={17} />
        Voltar
      </button>

      <div>
        <p className="text-xs font-bold uppercase tracking-wider text-theme-sage-text">
          Pote Futuro
        </p>
        <h2 className="text-xl font-bold text-theme-primary">
          Sua colheita, no seu ritmo
        </h2>
      </div>

      <section className="p-5 rounded-card bg-theme-sage-light border border-theme-sage/30 text-center space-y-2">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-theme-sage text-white flex items-center justify-center">
          <Sprout size={24} />
        </div>
        <p className="text-3xl font-bold text-theme-primary font-display">
          {money(total)}
        </p>
        <p className="text-sm font-bold text-theme-sage-text">
          protegidos para o seu amanhã 🌿
        </p>
      </section>

      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => setIsDepositOpen(true)}
          className="py-3.5 px-3 rounded-2xl bg-theme-sage text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5"
        >
          <Plus size={16} />
          Guardar Valor
        </button>
        <button
          type="button"
          onClick={() => {
            setWithdrawError(null)
            setIsWithdrawOpen(true)
          }}
          className="py-3.5 px-3 rounded-2xl border border-theme-border bg-theme-surface text-theme-primary font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 hover:bg-theme-surface-alt transition-colors"
        >
          <ArrowDownLeft size={16} />
          Retirar da Reserva
        </button>
      </div>

      {futureProjections && (
        <section className="p-4 rounded-2xl bg-theme-surface border border-theme-border space-y-3">
          <div className="flex items-center gap-2 text-theme-sage-text">
            <TrendingUp size={17} />
            <h3 className="text-base font-bold text-theme-primary">
              O que você vai ter no Futuro
            </h3>
          </div>
          <p className="text-xs text-theme-secondary">
            Mantendo sua meta de {money(futureProjections.monthlyGoal)}/mês além do saldo atual:
          </p>
          <div className="grid grid-cols-3 gap-2">
            <div className="p-2.5 rounded-xl bg-theme-surface-alt border border-theme-border text-center">
              <p className="text-[11px] font-bold text-theme-muted">Em 3 meses</p>
              <p className="text-xs sm:text-sm font-bold text-theme-primary mt-1">
                {money(futureProjections.months3)}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-theme-surface-alt border border-theme-border text-center">
              <p className="text-[11px] font-bold text-theme-muted">Em 6 meses</p>
              <p className="text-xs sm:text-sm font-bold text-theme-primary mt-1">
                {money(futureProjections.months6)}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-theme-sage-light border border-theme-sage/30 text-center">
              <p className="text-[11px] font-bold text-theme-sage-text">Em 12 meses</p>
              <p className="text-xs sm:text-sm font-bold text-theme-primary mt-1">
                {money(futureProjections.months12)}
              </p>
            </div>
          </div>
        </section>
      )}

      <section className="p-4 rounded-2xl bg-theme-surface border border-theme-border space-y-2">
        <label className="text-xs font-bold text-theme-primary">
          Saldo inicial que você já tinha guardado
        </label>
        <div className="flex gap-2">
          <input
            type="number"
            min="0"
            step="0.01"
            value={initialBalance}
            onChange={(event) => setInitialBalance(event.target.value)}
            className="min-w-0 flex-1 px-3 py-2 rounded-xl border border-theme-border bg-theme-bg text-theme-primary"
          />
          <button
            type="button"
            onClick={() => void saveInitial()}
            className="px-3 rounded-xl border border-theme-sage text-theme-sage-text text-xs font-bold"
          >
            Salvar
          </button>
        </div>
      </section>

      <section className="p-4 rounded-2xl bg-theme-surface border border-theme-border space-y-4">
        <div>
          <h3 className="text-base font-bold text-theme-primary">
            Linha do Tempo da Colheita
          </h3>
          <p className="text-xs text-theme-secondary">
            Cada pequena semente guardada constrói a sua tranquilidade!
          </p>
        </div>
        <div className="space-y-2">
          {monthlyTotals.map((value, index) => (
            <div key={monthNames[index]} className="flex items-center gap-2">
              <span className="w-7 text-[11px] font-bold text-theme-muted">
                {monthNames[index]}
              </span>
              <div className="h-2.5 flex-1 rounded-full bg-theme-surface-alt overflow-hidden">
                <div
                  className="h-full rounded-full bg-theme-sage transition-all"
                  style={{ width: `${(Math.max(value, 0) / max) * 100}%` }}
                />
              </div>
              <span className="w-24 text-right text-[11px] text-theme-secondary">
                {value !== 0 ? money(value) : '—'}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="p-4 rounded-2xl bg-theme-surface border border-theme-border space-y-3">
        <h3 className="text-base font-bold text-theme-primary">
          Aportes e Retiradas Recentes
        </h3>
        {recentEntries.length === 0 ? (
          <p className="text-xs text-theme-muted">
            Nenhuma movimentação registrada no Pote Futuro ainda.
          </p>
        ) : (
          <div className="space-y-2">
            {recentEntries.map((item) => {
              const isWithdrawal = item.type === 'withdrawal' || item.amount < 0
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-theme-surface-alt border border-theme-border"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-theme-primary truncate">
                      {item.description ||
                        (isWithdrawal ? 'Retirada da reserva' : 'Aporte no Futuro')}
                    </p>
                    <p className="text-[11px] text-theme-muted">
                      {formatShortDate(item.createdAt)}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-bold shrink-0 ${
                      isWithdrawal ? 'text-theme-rose-text' : 'text-theme-sage-text'
                    }`}
                  >
                    {isWithdrawal ? '-' : '+'}
                    {money(Math.abs(item.amount))}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {isDepositOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Guardar valor avulso"
          className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm p-5 rounded-card bg-theme-surface border border-theme-border shadow-2xl space-y-4">
            <h3 className="text-lg font-bold text-theme-primary">
              Guardar para o Futuro 🌿
            </h3>
            <input
              autoFocus
              type="number"
              min="0"
              step="0.01"
              value={amount}
              onChange={(event) => {
                depositCommandKeyRef.current = null
                setAmount(event.target.value)
              }}
              placeholder="R$ 0,00"
              className="w-full px-3 py-3 rounded-xl border border-theme-border bg-theme-bg text-theme-primary"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  depositCommandKeyRef.current = null
                  setIsDepositOpen(false)
                }}
                className="flex-1 py-3 rounded-2xl border border-theme-border text-theme-primary font-bold text-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isSaving || !amount}
                onClick={() => void saveDeposit()}
                className="flex-1 py-3 rounded-2xl bg-theme-sage text-white font-bold text-sm disabled:opacity-50 flex justify-center items-center gap-1"
              >
                {isSaving && <Loader2 size={16} className="animate-spin" />}
                Guardar
              </button>
            </div>
          </div>
        </div>
      )}

      {isWithdrawOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Retirar da reserva"
          className="fixed inset-0 z-[70] bg-black/40 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm p-5 rounded-card bg-theme-surface border border-theme-border shadow-2xl space-y-4">
            <div>
              <h3 className="text-lg font-bold text-theme-primary">
                Retirar da Reserva
              </h3>
              <p className="text-xs text-theme-secondary mt-0.5">
                Disponível agora: {money(total)}
              </p>
            </div>
            <div className="space-y-3">
              <input
                autoFocus
                type="number"
                min="0"
                step="0.01"
                value={withdrawAmount}
                onChange={(event) => {
                  withdrawCommandKeyRef.current = null
                  setWithdrawAmount(event.target.value)
                }}
                placeholder="R$ 0,00"
                className="w-full px-3 py-3 rounded-xl border border-theme-border bg-theme-bg text-theme-primary"
              />
              <input
                type="text"
                value={withdrawReason}
                onChange={(event) => setWithdrawReason(event.target.value)}
                placeholder="Motivo opcional (ex.: imprevisto médico)"
                className="w-full px-3 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm"
              />
              {withdrawError && (
                <p className="text-xs font-semibold text-theme-rose-text">
                  {withdrawError}
                </p>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  withdrawCommandKeyRef.current = null
                  setIsWithdrawOpen(false)
                }}
                className="flex-1 py-3 rounded-2xl border border-theme-border text-theme-primary font-bold text-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isSaving || !withdrawAmount}
                onClick={() => void saveWithdrawal()}
                className="flex-1 py-3 rounded-2xl bg-theme-rose text-white font-bold text-sm disabled:opacity-50 flex justify-center items-center gap-1"
              >
                {isSaving && <Loader2 size={16} className="animate-spin" />}
                Retirar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
