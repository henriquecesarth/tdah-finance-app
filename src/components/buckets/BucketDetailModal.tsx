import { useState } from 'react'
import {
  CheckCircle2,
  Circle,
  Clock,
  Loader2,
  Settings,
  Sparkles,
  X,
} from 'lucide-react'
import { fromCents, sumMoney, toCents } from '../../domain/financialCore'
import type { FixedBillItem, MonthlyPanorama } from '../../domain/financialPanorama'
import {
  inferSpendingSubcategory,
  SUBCATEGORY_META,
} from '../../domain/spendingSubcategory'
import type { Bucket, Transaction } from '../../types/finance'

interface BucketDetailModalProps {
  bucket: Bucket | null
  panorama: MonthlyPanorama | null
  monthTransactions: Transaction[]
  onClose: () => void
  onToggleBillPayment: (
    expenseId: string,
    shouldPay: boolean,
  ) => Promise<{ success: boolean; error?: string }>
  onOpenSettings: () => void
}

function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
  })
}

function getBillBadge(bill: FixedBillItem): {
  label: string
  className: string
} {
  if (bill.isPaid) {
    return {
      label: 'Pago',
      className: 'bg-theme-sage-light text-theme-sage-text',
    }
  }
  switch (bill.status) {
    case 'overdue':
      return {
        label: `Atrasada (dia ${bill.dueDay})`,
        className: 'bg-theme-rose-light text-theme-rose-text',
      }
    case 'due_today':
      return {
        label: `Vence hoje (dia ${bill.dueDay})`,
        className: 'bg-theme-gold-light text-theme-gold-text',
      }
    case 'upcoming':
      return {
        label: `Dia ${bill.dueDay}`,
        className: 'bg-theme-surface-alt text-theme-secondary',
      }
    default:
      return {
        label: 'Sem vencimento',
        className: 'bg-theme-surface-alt text-theme-muted',
      }
  }
}

export function BucketDetailModal({
  bucket,
  panorama,
  monthTransactions,
  onClose,
  onToggleBillPayment,
  onOpenSettings,
}: BucketDetailModalProps) {
  const [pendingBillId, setPendingBillId] = useState<string | null>(null)
  const [billError, setBillError] = useState<string | null>(null)

  if (!bucket || !panorama) return null

  async function handleToggleBill(bill: FixedBillItem) {
    setBillError(null)
    setPendingBillId(bill.id)
    const result = await onToggleBillPayment(bill.id, !bill.isPaid)
    setPendingBillId(null)
    if (!result.success && result.error) {
      setBillError(result.error)
    }
  }

  const variableSurvivalTxs = monthTransactions.filter(
    (tx) => !tx.voidedAt && tx.type !== 'income' && tx.category === 'survival',
  )
  const variableSurvivalTotal = fromCents(
    sumMoney(variableSurvivalTxs.map((tx) => toCents(tx.amount))),
  )

  const freeTxs = monthTransactions.filter(
    (tx) => !tx.voidedAt && tx.type !== 'income' && tx.category === 'free',
  )

  const freeSubcategoryMap = new Map<
    string,
    { label: string; emoji: string; cents: bigint; count: number }
  >()
  for (const tx of freeTxs) {
    const slug = inferSpendingSubcategory({
      description: tx.description,
      category: tx.category,
      type: tx.type,
      explicitSubcategory: tx.subcategory,
    })
    const meta = SUBCATEGORY_META[slug]
    const existing = freeSubcategoryMap.get(slug)
    const txCents = toCents(tx.amount)
    if (existing) {
      existing.cents = existing.cents + txCents
      existing.count += 1
    } else {
      freeSubcategoryMap.set(slug, {
        label: meta.label,
        emoji: meta.emoji,
        cents: txCents,
        count: 1,
      })
    }
  }
  const freeSubcategories = Array.from(freeSubcategoryMap.values()).sort((a, b) =>
    a.cents === b.cents ? 0 : a.cents > b.cents ? -1 : 1,
  )

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Detalhes do pote ${bucket.label}`}
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-sm p-0 sm:p-4"
    >
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-card bg-theme-surface border border-theme-border shadow-2xl p-5 space-y-5 animate-modal-slide-up font-sans">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 shrink-0 rounded-2xl bg-theme-surface-alt border border-theme-border flex items-center justify-center text-xl">
              {bucket.emoji}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-theme-muted">
                Detalhes do pote · {panorama.monthLabel}
              </p>
              <h2 className="text-lg font-bold text-theme-primary truncate">
                {bucket.label}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar detalhes do pote"
            className="p-2 rounded-xl text-theme-muted hover:bg-theme-surface-alt transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Summary strip */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="p-3 rounded-2xl bg-theme-surface-alt border border-theme-border">
            <p className="text-[11px] font-semibold text-theme-muted">
              {bucket.id === 'tithe' ? 'Reservado no mês' : 'Usado no mês'}
            </p>
            <p className="text-base font-bold text-theme-primary mt-0.5">
              {formatBRL(bucket.spent)}
            </p>
          </div>
          <div className="p-3 rounded-2xl bg-theme-surface-alt border border-theme-border">
            <p className="text-[11px] font-semibold text-theme-muted">
              {bucket.id === 'survival' ? 'Teto previsto' : 'Limite do mês'}
            </p>
            <p className="text-base font-bold text-theme-primary mt-0.5">
              {formatBRL(bucket.limit)}
            </p>
          </div>
        </div>

        {/* SURVIVAL */}
        {bucket.id === 'survival' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-theme-primary">
                  Contas Fixas do Mês ({panorama.whatYouWillHave.paidBillsCount}/
                  {panorama.whatYouWillHave.totalBillsCount})
                </h3>
                <p className="text-xs text-theme-secondary">
                  Toque para marcar como paga ou desmarcar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onOpenSettings()
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-theme-border text-xs font-bold text-theme-secondary hover:bg-theme-surface-alt"
              >
                <Settings size={13} />
                Editar contas
              </button>
            </div>

            {billError && (
              <div className="p-3 rounded-xl bg-theme-rose-light text-theme-rose-text text-xs font-semibold">
                {billError}
              </div>
            )}

            {panorama.whatYouWillHave.bills.length === 0 ? (
              <div className="p-4 rounded-2xl bg-theme-surface-alt border border-theme-border text-center space-y-2">
                <p className="text-xs text-theme-secondary">
                  Você ainda não cadastrou contas fixas recorrentes (aluguel, luz, internet).
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose()
                    onOpenSettings()
                  }}
                  className="px-3.5 py-2 rounded-xl bg-theme-sage text-white text-xs font-bold"
                >
                  Cadastrar contas fixas
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {panorama.whatYouWillHave.bills.map((bill) => {
                  const badge = getBillBadge(bill)
                  const isBusy = pendingBillId === bill.id
                  return (
                    <button
                      key={bill.id}
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleBill(bill)}
                      className={`w-full text-left p-3 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                        bill.isPaid
                          ? 'bg-theme-sage-light/50 border-theme-sage/30'
                          : 'bg-theme-surface-alt border-theme-border hover:border-theme-terra/50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {isBusy ? (
                          <Loader2
                            size={18}
                            className="animate-spin text-theme-sage shrink-0"
                          />
                        ) : bill.isPaid ? (
                          <CheckCircle2
                            size={18}
                            className="text-theme-sage shrink-0"
                          />
                        ) : (
                          <Circle
                            size={18}
                            className="text-theme-muted shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <p
                            className={`text-sm font-bold truncate ${
                              bill.isPaid
                                ? 'line-through text-theme-secondary'
                                : 'text-theme-primary'
                            }`}
                          >
                            {bill.title}
                          </p>
                          <span
                            className={`inline-flex items-center gap-1 mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold ${badge.className}`}
                          >
                            {!bill.isPaid && bill.dueDay !== null && (
                              <Clock size={10} />
                            )}
                            {badge.label}
                          </span>
                        </div>
                      </div>
                      <span className="text-sm font-bold text-theme-primary shrink-0">
                        {formatBRL(bill.amount)}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}

            {/* Variable survival spending */}
            <div className="pt-2 border-t border-theme-border space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-theme-primary">
                  Gastos Variáveis Essenciais
                </h3>
                <span className="text-xs font-bold text-theme-terra-text">
                  {formatBRL(variableSurvivalTotal)}
                </span>
              </div>
              {variableSurvivalTxs.length === 0 ? (
                <p className="text-xs text-theme-muted">
                  Nenhum gasto variável essencial lançado neste mês (ex.: mercado, farmácia).
                </p>
              ) : (
                <div className="space-y-2">
                  {variableSurvivalTxs.map((tx) => {
                    const subSlug = inferSpendingSubcategory({
                      description: tx.description,
                      category: tx.category,
                      type: tx.type,
                      explicitSubcategory: tx.subcategory,
                    })
                    const meta = SUBCATEGORY_META[subSlug]
                    return (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-theme-surface-alt border border-theme-border"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-base shrink-0">{meta.emoji}</span>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-theme-primary truncate">
                              {tx.description}
                            </p>
                            <p className="text-[11px] text-theme-muted">
                              {meta.label} · {formatShortDate(tx.createdAt)}
                            </p>
                          </div>
                        </div>
                        <span className="text-xs font-bold text-theme-primary shrink-0">
                          {formatBRL(tx.amount)}
                        </span>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* FREE */}
        {bucket.id === 'free' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-2xl bg-theme-rose-light border border-theme-rose/20">
                <p className="text-[11px] font-bold text-theme-rose-text">
                  Disponível no mês
                </p>
                <p className="text-base font-bold text-theme-primary mt-0.5">
                  {formatBRL(panorama.whatYouHave.quotaFormula.freeRemainingMonth)}
                </p>
              </div>
              <div className="p-3 rounded-2xl bg-theme-surface-alt border border-theme-border">
                <p className="text-[11px] font-bold text-theme-muted">
                  Média por dia
                </p>
                <p className="text-base font-bold text-theme-primary mt-0.5">
                  {formatBRL(panorama.howYouSpent.averageDailyFreeSpend)}/dia
                </p>
              </div>
            </div>

            {freeSubcategories.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-bold text-theme-primary">
                  Como você usou o Pote Livre
                </h3>
                <div className="flex flex-wrap gap-2">
                  {freeSubcategories.map((sub) => (
                    <div
                      key={sub.label}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-theme-surface-alt border border-theme-border text-xs"
                    >
                      <span>{sub.emoji}</span>
                      <span className="font-semibold text-theme-primary">
                        {sub.label}
                      </span>
                      <span className="text-theme-muted font-bold">
                        {formatBRL(fromCents(sub.cents))}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <h3 className="text-sm font-bold text-theme-primary">
                Lançamentos do Pote Livre ({freeTxs.length})
              </h3>
              {freeTxs.length === 0 ? (
                <p className="text-xs text-theme-muted">
                  Nenhum gasto livre lançado neste mês ainda.
                </p>
              ) : (
                <div className="space-y-2">
                  {freeTxs.map((tx) => {
                    const subSlug = inferSpendingSubcategory({
                      description: tx.description,
                      category: tx.category,
                      type: tx.type,
                      explicitSubcategory: tx.subcategory,
                    })
                    const meta = SUBCATEGORY_META[subSlug]
                    return (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-theme-surface-alt border border-theme-border"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-base shrink-0">{meta.emoji}</span>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-theme-primary truncate">
                              {tx.description}
                            </p>
                            <p className="text-[11px] text-theme-muted">
                              {meta.label} · {formatShortDate(tx.createdAt)}
                            </p>
                          </div>
                        </div>
                        <span className="text-xs font-bold text-theme-primary shrink-0">
                          {formatBRL(tx.amount)}
                        </span>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TITHE / CUSTOM */}
        {bucket.id !== 'survival' && bucket.id !== 'free' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-theme-sage-light border border-theme-sage/30 space-y-2">
              <div className="flex items-center gap-2 text-theme-sage-text">
                <Sparkles size={16} />
                <h3 className="text-sm font-bold">Sobre este pote</h3>
              </div>
              <p className="text-xs text-theme-primary leading-relaxed">
                {bucket.id === 'tithe'
                  ? `Este pote separa automaticamente ${formatBRL(bucket.limit)} das entradas do mês antes de calcular a sua Cota Diária, protegendo sua contribuição.`
                  : `Este pote separa ${formatBRL(bucket.limit)} das suas entradas deste mês de acordo com a meta configurada por você.`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose()
                onOpenSettings()
              }}
              className="w-full py-3 rounded-2xl border border-theme-border bg-theme-surface-alt text-theme-primary font-bold text-sm flex items-center justify-center gap-2 hover:border-theme-sage/50 transition-colors"
            >
              <Settings size={16} />
              Ajustar percentuais nos Ajustes
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
