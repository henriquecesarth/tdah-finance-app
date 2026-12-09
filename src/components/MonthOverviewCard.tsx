import { useState } from 'react'
import { ChevronDown, ChevronUp, Wallet, Sprout, Eye } from 'lucide-react'
import type { MonthlyPanorama } from '../domain/financialPanorama'

interface MonthOverviewCardProps {
  panorama: MonthlyPanorama
  onOpenFuture?: () => void
  onOpenExtract?: () => void
}

function formatCurrency(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export function MonthOverviewCard({
  panorama,
  onOpenFuture,
  onOpenExtract,
}: MonthOverviewCardProps) {
  const [isFormulaOpen, setIsFormulaOpen] = useState(false)
  const { whatYouHave } = panorama
  const { quotaFormula } = whatYouHave

  return (
    <section
      aria-label="Panorama do mês — o que você tem"
      className="mx-5 mt-3 rounded-3xl border border-theme-border bg-theme-surface shadow-theme-card p-4 space-y-3 font-sans"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-theme-sage-light text-theme-sage-text flex items-center justify-center shrink-0">
            <Wallet size={16} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-theme-muted">
              O que você tem agora
            </p>
            <p className="text-xs font-semibold text-theme-secondary capitalize truncate">
              {panorama.monthLabel}
            </p>
          </div>
        </div>
        {onOpenExtract && (
          <button
            type="button"
            onClick={onOpenExtract}
            className="text-xs font-bold text-theme-sage-text hover:underline flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <Eye size={13} />
            <span>Ver extrato</span>
          </button>
        )}
      </div>

      {/* 3 métricas principais: Em mãos, Futuro, Total */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="p-3 rounded-2xl bg-theme-surface-alt border border-theme-border min-w-0">
          <p className="text-[11px] font-semibold text-theme-secondary">Em mãos no mês</p>
          <p
            className={`text-lg font-bold font-display mt-0.5 truncate ${
              whatYouHave.cashInHand < 0 ? 'text-theme-danger' : 'text-theme-primary'
            }`}
          >
            {formatCurrency(whatYouHave.cashInHand)}
          </p>
          <p className="text-[10px] text-theme-muted mt-0.5 truncate">
            Entrou {formatCurrency(whatYouHave.totalMonthIncome)} · Saiu{' '}
            {formatCurrency(whatYouHave.totalExecutedOutflow)}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenFuture}
          className="text-left p-3 rounded-2xl bg-theme-gold-light border border-theme-gold/40 min-w-0 hover:opacity-95 active:scale-[0.99] transition-all cursor-pointer"
        >
          <p className="text-[11px] font-semibold text-theme-gold-text flex items-center gap-1">
            <Sprout size={12} />
            <span>Reserva Futuro</span>
          </p>
          <p className="text-lg font-bold text-theme-primary font-display mt-0.5 truncate">
            {formatCurrency(whatYouHave.futureReserveTotal)}
          </p>
          <p className="text-[10px] text-theme-gold-text mt-0.5 truncate">
            Total acompanhado: {formatCurrency(whatYouHave.totalTrackedBalance)}
          </p>
        </button>
      </div>

      {whatYouHave.pendingFixedBills > 0 && (
        <p className="text-[11px] text-theme-secondary bg-theme-terra-light/70 border border-theme-terra/30 rounded-xl px-3 py-2 leading-relaxed">
          Deste saldo em mãos,{' '}
          <strong className="text-theme-terra-text">
            {formatCurrency(whatYouHave.pendingFixedBills)}
          </strong>{' '}
          já estão reservados para contas fixas que ainda vão vencer (sem afetar sua cota diária).
        </p>
      )}

      {/* Acordeão explicativo da Cota Diária */}
      <button
        type="button"
        onClick={() => setIsFormulaOpen((prev) => !prev)}
        aria-expanded={isFormulaOpen}
        className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-theme-surface-alt border border-theme-border text-xs font-bold text-theme-primary hover:opacity-90 transition-all cursor-pointer"
      >
        <span>Como chegamos na sua cota de hoje?</span>
        {isFormulaOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>

      {isFormulaOpen && (
        <div className="rounded-2xl bg-theme-bg border border-theme-border p-3.5 space-y-2 text-xs animate-modal-slide-up">
          <div className="flex justify-between text-theme-secondary">
            <span>Renda base do mês</span>
            <span className="font-bold text-theme-primary">
              {formatCurrency(quotaFormula.baseIncome)}
            </span>
          </div>
          {quotaFormula.extraIncome > 0 && (
            <div className="flex justify-between text-theme-sage-text">
              <span>+ Entradas extras deste mês</span>
              <span className="font-bold">+ {formatCurrency(quotaFormula.extraIncome)}</span>
            </div>
          )}
          {quotaFormula.titheAmount > 0 && (
            <div className="flex justify-between text-theme-secondary">
              <span>− Dízimo / Contribuição</span>
              <span className="font-bold">− {formatCurrency(quotaFormula.titheAmount)}</span>
            </div>
          )}
          <div className="flex justify-between text-theme-secondary">
            <span>− Contas fixas reservadas</span>
            <span className="font-bold">− {formatCurrency(quotaFormula.fixedBillsReserved)}</span>
          </div>
          <div className="flex justify-between text-theme-secondary">
            <span>− Meta mensal do Pote Futuro</span>
            <span className="font-bold">− {formatCurrency(quotaFormula.futureGoalAmount)}</span>
          </div>

          <div className="border-t border-theme-border pt-2 flex justify-between font-bold text-theme-primary">
            <span>= Orçamento Livre do mês</span>
            <span>{formatCurrency(quotaFormula.freeBudget)}</span>
          </div>

          <div className="flex justify-between text-theme-secondary">
            <span>− Já gasto no Pote Livre</span>
            <span className="font-bold">− {formatCurrency(quotaFormula.freeSpentMonth)}</span>
          </div>
          <div className="flex justify-between text-theme-primary font-bold">
            <span>= Livre restante ÷ {quotaFormula.daysRemaining}d</span>
            <span>{formatCurrency(quotaFormula.dailyQuotaTotal)} / dia</span>
          </div>
          {quotaFormula.freeSpentToday > 0 && (
            <div className="flex justify-between text-theme-secondary">
              <span>− Gasto livre de hoje</span>
              <span className="font-bold">− {formatCurrency(quotaFormula.freeSpentToday)}</span>
            </div>
          )}
          <div className="border-t border-theme-border pt-2 flex justify-between font-bold text-theme-sage-text">
            <span>= Disponível para gastar hoje</span>
            <span>{formatCurrency(quotaFormula.dailyQuotaAvailableToday)}</span>
          </div>
        </div>
      )}
    </section>
  )
}
