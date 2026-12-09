import { useEffect, useMemo, useState } from 'react'
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Home,
  Loader2,
  ReceiptText,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import { fromCents, sumSignedMoney, toCents } from '../../domain/financialCore'
import {
  calculateMonthlyPanorama,
  describeFinancialEventPtBr,
  formatMonthKey,
  formatMonthLabelPtBr,
  shiftMonthKey,
  type FixedBillItem,
  type MonthlyPanorama,
} from '../../domain/financialPanorama'
import {
  inferSpendingSubcategory,
  SUBCATEGORY_META,
  type SpendingSubcategory,
} from '../../domain/spendingSubcategory'
import {
  fetchFinancialEvents,
  fetchFixedExpensePayments,
  fetchTransactionsByMonth,
} from '../../services/financeService'
import type {
  BucketCategory,
  FinancialEvent,
  FixedExpense,
  FixedExpensePayment,
  FutureContribution,
  ImpulseItem,
  Transaction,
  UserProfile,
} from '../../types/finance'
import { EditTransactionModal } from './EditTransactionModal'
import { TransactionCostBadge } from './TransactionCostBadge'

type ExtractSubTab = 'entries' | 'breakdown' | 'forecast'

interface TransactionHistoryProps {
  transactions: Transaction[]
  monthTransactions?: Transaction[]
  currentMonthKey?: string
  panorama?: MonthlyPanorama | null
  profile: UserProfile | null
  fixedExpenses?: FixedExpense[]
  fixedExpensePayments?: FixedExpensePayment[]
  futureContributions?: FutureContribution[]
  impulseItems?: ImpulseItem[]
  onTransactionUpdated: () => void
  onToggleBillPayment?: (
    expenseId: string,
    shouldPay: boolean,
    monthKey?: string,
  ) => Promise<{ success: boolean; error?: string }>
  onViewMonthlyReport?: (monthKey: string) => void
}

function formatCurrency(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function formatDateHeader(dateStr: string, isCurrentMonth: boolean): string {
  const date = new Date(dateStr)
  if (!isCurrentMonth) {
    return date.toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: 'long',
    })
  }

  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)

  const isToday =
    date.getDate() === today.getDate() &&
    date.getMonth() === today.getMonth() &&
    date.getFullYear() === today.getFullYear()

  if (isToday) return 'Hoje'

  const isYesterday =
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear()

  if (isYesterday) return 'Ontem'

  const diffDays = Math.floor((today.getTime() - date.getTime()) / (1000 * 60 * 60 * 24))
  if (diffDays >= 0 && diffDays < 7) return 'Esta Semana'

  return 'Anteriores'
}

function formatShortDateTime(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const BUCKET_META: Record<
  BucketCategory,
  { label: string; Icon: typeof Home; colorVar: string; bgVar: string }
> = {
  survival: {
    label: 'Sobrevivência',
    Icon: Home,
    colorVar: 'var(--color-terra-text)',
    bgVar: 'var(--color-terra-light)',
  },
  future: {
    label: 'Futuro',
    Icon: TrendingUp,
    colorVar: 'var(--color-gold-text)',
    bgVar: 'var(--color-gold-light)',
  },
  free: {
    label: 'Livre',
    Icon: Sparkles,
    colorVar: 'var(--color-rose-text)',
    bgVar: 'var(--color-rose-light)',
  },
  extra_income: {
    label: 'Renda Extra',
    Icon: TrendingUp,
    colorVar: 'var(--color-sage-text)',
    bgVar: 'var(--color-sage-light)',
  },
}

function getBillBadge(bill: FixedBillItem): { label: string; className: string } {
  if (bill.isPaid) {
    return { label: 'Pago', className: 'bg-theme-sage-light text-theme-sage-text' }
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
        label: 'Sem dia fixo',
        className: 'bg-theme-surface-alt text-theme-muted',
      }
  }
}

export function TransactionHistory({
  transactions,
  monthTransactions,
  currentMonthKey,
  panorama,
  profile,
  fixedExpenses = [],
  fixedExpensePayments = [],
  futureContributions = [],
  impulseItems = [],
  onTransactionUpdated,
  onToggleBillPayment,
  onViewMonthlyReport,
}: TransactionHistoryProps) {
  const activeCurrentMonthKey = currentMonthKey ?? formatMonthKey()
  const [selectedMonthKey, setSelectedMonthKey] = useState(activeCurrentMonthKey)
  const [subTab, setSubTab] = useState<ExtractSubTab>('entries')
  const [selectedFilter, setSelectedFilter] = useState<BucketCategory | 'all'>('all')
  const [selectedSubcategory, setSelectedSubcategory] = useState<SpendingSubcategory | 'all'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null)

  const [pastTransactions, setPastTransactions] = useState<Transaction[]>([])
  const [pastPayments, setPastPayments] = useState<FixedExpensePayment[]>([])
  const [isLoadingMonth, setIsLoadingMonth] = useState(false)
  const [monthReloadTick, setMonthReloadTick] = useState(0)

  const [financialEvents, setFinancialEvents] = useState<FinancialEvent[] | null>(null)
  const [isLoadingEvents, setIsLoadingEvents] = useState(false)
  const [pendingBillId, setPendingBillId] = useState<string | null>(null)

  const isViewingCurrentMonth = selectedMonthKey === activeCurrentMonthKey

  useEffect(() => {
    if (isViewingCurrentMonth) return

    let cancelled = false
    async function loadMonth() {
      setIsLoadingMonth(true)
      const [txs, payments] = await Promise.all([
        fetchTransactionsByMonth(selectedMonthKey),
        fetchFixedExpensePayments(selectedMonthKey),
      ])
      if (cancelled) return
      setPastTransactions(txs)
      setPastPayments(payments)
      setIsLoadingMonth(false)
    }

    void loadMonth()
    return () => {
      cancelled = true
    }
  }, [isViewingCurrentMonth, selectedMonthKey, monthReloadTick])

  useEffect(() => {
    if (subTab !== 'forecast' || financialEvents !== null) return

    let cancelled = false
    async function loadEvents() {
      setIsLoadingEvents(true)
      const list = await fetchFinancialEvents()
      if (cancelled) return
      setFinancialEvents(list)
      setIsLoadingEvents(false)
    }

    void loadEvents()
    return () => {
      cancelled = true
    }
  }, [subTab, financialEvents])

  const activeTransactions = useMemo(
    () =>
      isViewingCurrentMonth
        ? (monthTransactions ?? transactions)
        : pastTransactions,
    [isViewingCurrentMonth, monthTransactions, transactions, pastTransactions],
  )

  const activePayments = useMemo(
    () => (isViewingCurrentMonth ? fixedExpensePayments : pastPayments),
    [isViewingCurrentMonth, fixedExpensePayments, pastPayments],
  )

  const activePanorama = useMemo<MonthlyPanorama | null>(() => {
    if (isViewingCurrentMonth && panorama) {
      return panorama
    }
    if (!profile) return null
    return calculateMonthlyPanorama({
      profile,
      fixedExpenses,
      fixedExpensePayments: activePayments,
      monthTransactions: activeTransactions,
      allFutureContributions: futureContributions,
      pendingImpulseItems: isViewingCurrentMonth
        ? impulseItems.filter((item) => item.status === 'pending')
        : [],
      monthKey: selectedMonthKey,
    })
  }, [
    isViewingCurrentMonth,
    panorama,
    profile,
    fixedExpenses,
    activePayments,
    activeTransactions,
    futureContributions,
    impulseItems,
    selectedMonthKey,
  ])

  const availableSubcategories = useMemo(() => {
    const slugs = new Set<SpendingSubcategory>()
    for (const tx of activeTransactions) {
      if (tx.voidedAt) continue
      slugs.add(
        inferSpendingSubcategory({
          description: tx.description,
          category: tx.category,
          type: tx.type,
          explicitSubcategory: tx.subcategory,
        }),
      )
    }
    return Array.from(slugs)
  }, [activeTransactions])

  const filtered = useMemo(() => {
    return activeTransactions.filter((t) => {
      if (t.voidedAt) return false
      const matchCategory = selectedFilter === 'all' || t.category === selectedFilter
      const resolvedSub = inferSpendingSubcategory({
        description: t.description,
        category: t.category,
        type: t.type,
        explicitSubcategory: t.subcategory,
      })
      const matchSubcategory =
        selectedSubcategory === 'all' || resolvedSub === selectedSubcategory
      const matchSearch =
        !searchQuery.trim() ||
        t.description.toLowerCase().includes(searchQuery.toLowerCase())
      return matchCategory && matchSubcategory && matchSearch
    })
  }, [activeTransactions, selectedFilter, selectedSubcategory, searchQuery])

  const grouped = useMemo(() => {
    const map = new Map<string, Transaction[]>()
    if (isViewingCurrentMonth) {
      const periodOrder = ['Hoje', 'Ontem', 'Esta Semana', 'Anteriores']
      periodOrder.forEach((p) => map.set(p, []))
    }

    filtered.forEach((txn) => {
      const groupName = formatDateHeader(txn.createdAt, isViewingCurrentMonth)
      const list = map.get(groupName) ?? []
      list.push(txn)
      map.set(groupName, list)
    })

    return Array.from(map.entries())
      .filter(([, list]) => list.length > 0)
      .map(([period, items]) => {
        const netCents = sumSignedMoney(
          items.map((txn) =>
            txn.type === 'income' || txn.category === 'extra_income'
              ? toCents(txn.amount)
              : -toCents(txn.amount),
          ),
        )
        return {
          period,
          items,
          netAmount: fromCents(netCents),
        }
      })
  }, [filtered, isViewingCurrentMonth])

  async function handleToggleBill(bill: FixedBillItem) {
    if (!onToggleBillPayment) return
    setPendingBillId(bill.id)
    const res = await onToggleBillPayment(bill.id, !bill.isPaid, selectedMonthKey)
    setPendingBillId(null)
    if (res.success) {
      if (!isViewingCurrentMonth) {
        setMonthReloadTick((n) => n + 1)
      }
      setFinancialEvents(null)
      onTransactionUpdated()
    }
  }

  function handleEditedOrDeleted() {
    if (!isViewingCurrentMonth) {
      setMonthReloadTick((n) => n + 1)
    }
    setFinancialEvents(null)
    onTransactionUpdated()
  }

  function handleSelectMonth(delta: number) {
    const nextKey = shiftMonthKey(selectedMonthKey, delta)
    if (nextKey > activeCurrentMonthKey) return
    setSelectedMonthKey(nextKey)
    setSelectedSubcategory('all')
  }

  return (
    <div className="px-5 mt-4 pb-6 space-y-4 font-sans animate-modal-slide-up">
      {/* Header + Month Selector */}
      <div className="space-y-3">
        <div>
          <h2 className="text-xl font-bold text-theme-primary">Extrato & Previsão</h2>
          <p className="text-xs text-theme-secondary">
            Veja o que entrou, como você gastou e o que vem pela frente sem culpa. 🌿
          </p>
        </div>

        <div className="flex items-center justify-between gap-2 p-2 rounded-2xl bg-theme-surface border border-theme-border shadow-theme-card">
          <button
            type="button"
            onClick={() => handleSelectMonth(-1)}
            aria-label="Mês anterior"
            className="p-2 rounded-xl text-theme-secondary hover:bg-theme-surface-alt active:scale-95"
          >
            <ChevronLeft size={18} />
          </button>
          <span className="text-sm font-bold text-theme-primary capitalize">
            {formatMonthLabelPtBr(selectedMonthKey)}
          </span>
          <button
            type="button"
            disabled={selectedMonthKey >= activeCurrentMonthKey}
            onClick={() => handleSelectMonth(1)}
            aria-label="Próximo mês"
            className="p-2 rounded-xl text-theme-secondary hover:bg-theme-surface-alt disabled:opacity-30 active:scale-95"
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      {/* Month Summary Strip */}
      {activePanorama && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="p-2.5 rounded-2xl bg-theme-surface border border-theme-border">
            <p className="text-[10px] font-bold uppercase text-theme-muted">Entrou</p>
            <p className="text-xs sm:text-sm font-bold text-theme-sage-text mt-0.5">
              {formatCurrency(activePanorama.whatYouHave.totalMonthIncome)}
            </p>
          </div>
          <div className="p-2.5 rounded-2xl bg-theme-surface border border-theme-border">
            <p className="text-[10px] font-bold uppercase text-theme-muted">Saiu</p>
            <p className="text-xs sm:text-sm font-bold text-theme-primary mt-0.5">
              {formatCurrency(activePanorama.whatYouHave.totalExecutedOutflow)}
            </p>
          </div>
          <div className="p-2.5 rounded-2xl bg-theme-surface border border-theme-border">
            <p className="text-[10px] font-bold uppercase text-theme-muted">Guardado</p>
            <p className="text-xs sm:text-sm font-bold text-theme-gold-text mt-0.5">
              {formatCurrency(activePanorama.whatYouHave.futureSavedThisMonth)}
            </p>
          </div>
          <div className="p-2.5 rounded-2xl bg-theme-sage-light border border-theme-sage/30">
            <p className="text-[10px] font-bold uppercase text-theme-sage-text">Em mãos</p>
            <p className="text-xs sm:text-sm font-bold text-theme-primary mt-0.5">
              {formatCurrency(activePanorama.whatYouHave.cashInHand)}
            </p>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => onViewMonthlyReport?.(selectedMonthKey)}
        className="w-full py-3 rounded-2xl border border-theme-sage/30 bg-theme-sage-light text-theme-sage-text text-xs sm:text-sm font-bold hover:opacity-90 transition-opacity"
      >
        ✨ Ver Resumo & Reflexão IA deste Mês
      </button>

      {/* Internal View Switcher */}
      <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-theme-surface border border-theme-border">
        <button
          type="button"
          onClick={() => setSubTab('entries')}
          className={`py-2 px-2 rounded-xl text-xs font-bold transition-all ${
            subTab === 'entries'
              ? 'bg-theme-sage text-white shadow-sm'
              : 'text-theme-secondary hover:text-theme-primary'
          }`}
        >
          Lançamentos
        </button>
        <button
          type="button"
          onClick={() => setSubTab('breakdown')}
          className={`py-2 px-2 rounded-xl text-xs font-bold transition-all ${
            subTab === 'breakdown'
              ? 'bg-theme-sage text-white shadow-sm'
              : 'text-theme-secondary hover:text-theme-primary'
          }`}
        >
          Como Gastei
        </button>
        <button
          type="button"
          onClick={() => setSubTab('forecast')}
          className={`py-2 px-2 rounded-xl text-xs font-bold transition-all ${
            subTab === 'forecast'
              ? 'bg-theme-sage text-white shadow-sm'
              : 'text-theme-secondary hover:text-theme-primary'
          }`}
        >
          Previsão & Trilha
        </button>
      </div>

      {isLoadingMonth && (
        <div className="py-10 flex items-center justify-center gap-2 text-xs text-theme-secondary">
          <Loader2 size={16} className="animate-spin text-theme-sage" />
          <span>Carregando dados do mês...</span>
        </div>
      )}

      {/* TAB 1: LANÇAMENTOS */}
      {!isLoadingMonth && subTab === 'entries' && (
        <div className="space-y-3">
          {/* Bucket Filter Chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            <button
              type="button"
              onClick={() => setSelectedFilter('all')}
              className="px-3 py-1.5 rounded-full text-xs font-bold border transition-all shrink-0"
              style={{
                background: selectedFilter === 'all' ? 'var(--color-sage)' : 'var(--color-surface)',
                color: selectedFilter === 'all' ? '#fff' : 'var(--color-text-secondary)',
                borderColor: selectedFilter === 'all' ? 'var(--color-sage)' : 'var(--color-border)',
              }}
            >
              Todos ({activeTransactions.filter((t) => !t.voidedAt).length})
            </button>
            <button
              type="button"
              onClick={() => setSelectedFilter('survival')}
              className="px-3 py-1.5 rounded-full text-xs font-bold border transition-all shrink-0"
              style={{
                background:
                  selectedFilter === 'survival' ? 'var(--color-terra-light)' : 'var(--color-surface)',
                color:
                  selectedFilter === 'survival'
                    ? 'var(--color-terra-text)'
                    : 'var(--color-text-secondary)',
                borderColor:
                  selectedFilter === 'survival' ? 'var(--color-terra)' : 'var(--color-border)',
              }}
            >
              🧡 Sobrevivência
            </button>
            <button
              type="button"
              onClick={() => setSelectedFilter('free')}
              className="px-3 py-1.5 rounded-full text-xs font-bold border transition-all shrink-0"
              style={{
                background:
                  selectedFilter === 'free' ? 'var(--color-rose-light)' : 'var(--color-surface)',
                color:
                  selectedFilter === 'free'
                    ? 'var(--color-rose-text)'
                    : 'var(--color-text-secondary)',
                borderColor:
                  selectedFilter === 'free' ? 'var(--color-rose)' : 'var(--color-border)',
              }}
            >
              🌸 Livre
            </button>
            <button
              type="button"
              onClick={() => setSelectedFilter('future')}
              className="px-3 py-1.5 rounded-full text-xs font-bold border transition-all shrink-0"
              style={{
                background:
                  selectedFilter === 'future' ? 'var(--color-gold-light)' : 'var(--color-surface)',
                color:
                  selectedFilter === 'future'
                    ? 'var(--color-gold-text)'
                    : 'var(--color-text-secondary)',
                borderColor:
                  selectedFilter === 'future' ? 'var(--color-gold)' : 'var(--color-border)',
              }}
            >
              💛 Futuro
            </button>
            <button
              type="button"
              onClick={() => setSelectedFilter('extra_income')}
              className="px-3 py-1.5 rounded-full text-xs font-bold border transition-all shrink-0"
              style={{
                background:
                  selectedFilter === 'extra_income'
                    ? 'var(--color-sage-light)'
                    : 'var(--color-surface)',
                color:
                  selectedFilter === 'extra_income'
                    ? 'var(--color-sage-text)'
                    : 'var(--color-text-secondary)',
                borderColor:
                  selectedFilter === 'extra_income'
                    ? 'var(--color-sage)'
                    : 'var(--color-border)',
              }}
            >
              💼 Entradas
            </button>
          </div>

          {/* Subcategory Filter Chips (when present) */}
          {availableSubcategories.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              <button
                type="button"
                onClick={() => setSelectedSubcategory('all')}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border shrink-0 ${
                  selectedSubcategory === 'all'
                    ? 'bg-theme-surface-alt border-theme-sage text-theme-primary'
                    : 'bg-theme-surface border-theme-border text-theme-muted'
                }`}
              >
                Todas subcategorias
              </button>
              {availableSubcategories.map((slug) => {
                const meta = SUBCATEGORY_META[slug]
                const active = selectedSubcategory === slug
                return (
                  <button
                    key={slug}
                    type="button"
                    onClick={() => setSelectedSubcategory(active ? 'all' : slug)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border shrink-0 ${
                      active
                        ? 'bg-theme-sage-light border-theme-sage text-theme-sage-text'
                        : 'bg-theme-surface border-theme-border text-theme-secondary'
                    }`}
                  >
                    {meta.emoji} {meta.label}
                  </button>
                )
              })}
            </div>
          )}

          {/* Search Input */}
          <div className="relative">
            <Search
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-theme-muted"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar lançamento..."
              className="w-full pl-9 pr-4 py-2.5 rounded-2xl text-xs font-semibold border focus:outline-none text-theme-primary"
              style={{
                background: 'var(--color-surface)',
                borderColor: 'var(--color-border)',
              }}
            />
          </div>

          {/* Grouped Timeline */}
          {grouped.length === 0 ? (
            <div className="text-center py-12 space-y-3">
              <div className="w-16 h-16 rounded-full mx-auto flex items-center justify-center bg-theme-sage-light">
                <ReceiptText size={32} style={{ color: 'var(--color-sage)' }} />
              </div>
              <p className="text-sm font-bold text-theme-primary">
                Nenhum lançamento encontrado
              </p>
              <p className="text-xs text-theme-secondary">
                Nenhum registro corresponde ao filtro ou busca selecionada neste mês.
              </p>
            </div>
          ) : (
            grouped.map((group) => (
              <section key={group.period} className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <h3 className="text-xs font-bold text-theme-muted uppercase tracking-wider">
                    {group.period}
                  </h3>
                  <span
                    className={`text-xs font-bold ${
                      group.netAmount >= 0
                        ? 'text-theme-sage-text'
                        : 'text-theme-secondary'
                    }`}
                  >
                    {group.netAmount > 0 ? '+' : ''}
                    {formatCurrency(group.netAmount)}
                  </span>
                </div>

                <div className="space-y-2">
                  {group.items.map((txn) => {
                    const meta = BUCKET_META[txn.category]
                    const Icon = meta.Icon
                    const subSlug = inferSpendingSubcategory({
                      description: txn.description,
                      category: txn.category,
                      type: txn.type,
                      explicitSubcategory: txn.subcategory,
                    })
                    const subMeta = SUBCATEGORY_META[subSlug]
                    const isIncome =
                      txn.type === 'income' || txn.category === 'extra_income'

                    return (
                      <button
                        key={txn.id}
                        type="button"
                        onClick={() => setEditingTransaction(txn)}
                        className="w-full text-left p-4 rounded-2xl border flex items-center justify-between shadow-theme-card active:scale-[0.98] transition-all"
                        style={{
                          background: 'var(--color-surface)',
                          borderColor: 'var(--color-border)',
                        }}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div
                            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                            style={{ background: meta.bgVar }}
                          >
                            <Icon size={18} style={{ color: meta.colorVar }} />
                          </div>

                          <div className="min-w-0 flex-1">
                            <p className="font-bold text-theme-primary text-sm truncate">
                              {txn.description}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              <span
                                className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full"
                                style={{ background: meta.bgVar, color: meta.colorVar }}
                              >
                                {meta.label}
                              </span>
                              <span className="inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full bg-theme-surface-alt text-theme-secondary">
                                {subMeta.emoji} {subMeta.label}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 ml-3">
                          <div className="flex flex-col items-end gap-0.5">
                            <span
                              className={`text-base font-bold font-display ${
                                isIncome ? 'text-theme-sage-text' : 'text-theme-primary'
                              }`}
                            >
                              {isIncome ? '+' : ''}
                              {formatCurrency(txn.amount)}
                            </span>
                            {!isIncome && (
                              <TransactionCostBadge
                                amount={txn.amount}
                                profile={profile}
                              />
                            )}
                          </div>
                          <ChevronRight size={16} className="text-theme-muted" />
                        </div>
                      </button>
                    )
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      )}

      {/* TAB 2: COMO GASTEI */}
      {!isLoadingMonth && subTab === 'breakdown' && activePanorama && (
        <div className="space-y-4">
          <section className="p-4 rounded-card bg-theme-surface border border-theme-border space-y-3">
            <h3 className="text-sm font-bold text-theme-primary">
              Distribuição por Pote e Contas
            </h3>
            {activePanorama.howYouSpent.byBucket.every((item) => item.amount <= 0) ? (
              <p className="text-xs text-theme-muted">
                Nenhuma saída registrada neste mês ainda.
              </p>
            ) : (
              <div className="space-y-2.5">
                {activePanorama.howYouSpent.byBucket
                  .filter((item) => item.amount > 0)
                  .map((item) => (
                    <div key={item.id} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-theme-primary">
                          {item.label}
                        </span>
                        <span className="font-bold text-theme-secondary">
                          {formatCurrency(item.amount)} ({item.sharePercent}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-theme-surface-alt overflow-hidden">
                        <div
                          className="h-full rounded-full bg-theme-sage"
                          style={{ width: `${Math.min(item.sharePercent, 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </section>

          <section className="p-4 rounded-card bg-theme-surface border border-theme-border space-y-3">
            <h3 className="text-sm font-bold text-theme-primary">
              Onde foi o dinheiro (Subcategorias)
            </h3>
            {activePanorama.howYouSpent.bySubcategory.length === 0 ? (
              <p className="text-xs text-theme-muted">
                Sem gastos variáveis categorizados neste mês.
              </p>
            ) : (
              <div className="space-y-2.5">
                {activePanorama.howYouSpent.bySubcategory.map((sub) => (
                  <div key={sub.subcategory} className="space-y-1">
                    <div className="flex justify-between text-xs gap-2">
                      <span className="font-semibold text-theme-primary truncate">
                        {sub.emoji} {sub.label} ({sub.count})
                      </span>
                      <span className="font-bold text-theme-secondary shrink-0">
                        {formatCurrency(sub.amount)} · {sub.sharePercent}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-theme-surface-alt overflow-hidden">
                      <div
                        className="h-full rounded-full bg-theme-terra"
                        style={{ width: `${Math.min(sub.sharePercent, 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3.5 rounded-2xl bg-theme-surface border border-theme-border">
              <p className="text-[11px] font-bold text-theme-muted">
                Média diária no Pote Livre
              </p>
              <p className="text-base font-bold text-theme-primary mt-1">
                {formatCurrency(activePanorama.howYouSpent.averageDailyFreeSpend)}/dia
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-theme-surface border border-theme-border">
              <p className="text-[11px] font-bold text-theme-muted">
                Saldo líquido do mês
              </p>
              <p
                className={`text-base font-bold mt-1 ${
                  activePanorama.howYouSpent.netMonthBalance >= 0
                    ? 'text-theme-sage-text'
                    : 'text-theme-rose-text'
                }`}
              >
                {formatCurrency(activePanorama.howYouSpent.netMonthBalance)}
              </p>
            </div>
          </div>

          {activePanorama.howYouSpent.topExpenses.length > 0 && (
            <section className="p-4 rounded-card bg-theme-surface border border-theme-border space-y-2.5">
              <h3 className="text-sm font-bold text-theme-primary">
                Maiores gastos do mês
              </h3>
              <div className="space-y-2">
                {activePanorama.howYouSpent.topExpenses.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-theme-surface-alt border border-theme-border"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-base shrink-0">
                        {item.subcategoryEmoji}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-theme-primary truncate">
                          {item.description}
                        </p>
                        <p className="text-[10px] text-theme-muted">
                          {item.subcategoryLabel}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-bold text-theme-primary shrink-0">
                      {formatCurrency(item.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 3: O QUE VOU TER & TRILHA */}
      {!isLoadingMonth && subTab === 'forecast' && activePanorama && (
        <div className="space-y-4">
          <section className="p-4 rounded-card bg-theme-surface border border-theme-border space-y-3">
            <h3 className="text-sm font-bold text-theme-primary">
              Previsão de Fim de Mês (Pote Livre)
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-theme-surface-alt border border-theme-border">
                <p className="text-[11px] font-bold text-theme-muted">
                  Saldo restante hoje
                </p>
                <p className="text-sm font-bold text-theme-primary mt-0.5">
                  {formatCurrency(activePanorama.whatYouWillHave.plannedEndOfMonthFree)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-theme-surface-alt border border-theme-border">
                <p className="text-[11px] font-bold text-theme-muted">
                  Mantendo o ritmo atual
                </p>
                <p
                  className={`text-sm font-bold mt-0.5 ${
                    activePanorama.whatYouWillHave.projectedEndOfMonthFree >= 0
                      ? 'text-theme-sage-text'
                      : 'text-theme-rose-text'
                  }`}
                >
                  {formatCurrency(activePanorama.whatYouWillHave.projectedEndOfMonthFree)}
                </p>
              </div>
            </div>

            {activePanorama.whatYouWillHave.projectedDepletionDay !== null && (
              <p className="p-2.5 rounded-xl bg-theme-gold-light text-theme-gold-text text-xs font-semibold">
                No ritmo atual, o saldo livre pode acabar por volta do dia{' '}
                {activePanorama.whatYouWillHave.projectedDepletionDay}.
              </p>
            )}

            {activePanorama.whatYouWillHave.pendingQuarantineTotal > 0 && (
              <div className="p-3 rounded-xl bg-theme-rose-light text-theme-rose-text text-xs space-y-0.5">
                <p className="font-bold">
                  Itens na Quarentena somam{' '}
                  {formatCurrency(activePanorama.whatYouWillHave.pendingQuarantineTotal)}
                </p>
                <p>
                  Se comprar tudo, o Pote Livre fica em{' '}
                  {formatCurrency(
                    activePanorama.whatYouWillHave.freeBalanceAfterQuarantine,
                  )}
                  .
                </p>
              </div>
            )}
          </section>

          <section className="p-4 rounded-card bg-theme-surface border border-theme-border space-y-3">
            <h3 className="text-sm font-bold text-theme-primary">
              Projeção da Reserva Futuro
            </h3>
            <p className="text-xs text-theme-secondary">
              Saldo atual {formatCurrency(activePanorama.whatYouWillHave.futureProjections.currentReserve)} + meta de{' '}
              {formatCurrency(activePanorama.whatYouWillHave.futureProjections.monthlyGoal)}/mês:
            </p>
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2.5 rounded-xl bg-theme-surface-alt border border-theme-border text-center">
                <p className="text-[10px] font-bold text-theme-muted">3 meses</p>
                <p className="text-xs font-bold text-theme-primary mt-0.5">
                  {formatCurrency(activePanorama.whatYouWillHave.futureProjections.months3)}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-theme-surface-alt border border-theme-border text-center">
                <p className="text-[10px] font-bold text-theme-muted">6 meses</p>
                <p className="text-xs font-bold text-theme-primary mt-0.5">
                  {formatCurrency(activePanorama.whatYouWillHave.futureProjections.months6)}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-theme-sage-light border border-theme-sage/30 text-center">
                <p className="text-[10px] font-bold text-theme-sage-text">12 meses</p>
                <p className="text-xs font-bold text-theme-primary mt-0.5">
                  {formatCurrency(activePanorama.whatYouWillHave.futureProjections.months12)}
                </p>
              </div>
            </div>
          </section>

          <section className="p-4 rounded-card bg-theme-surface border border-theme-border space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-theme-primary">
                Contas Fixas ({activePanorama.whatYouWillHave.paidBillsCount}/
                {activePanorama.whatYouWillHave.totalBillsCount})
              </h3>
              <span className="text-xs font-bold text-theme-secondary">
                Faltam {formatCurrency(activePanorama.whatYouWillHave.pendingFixedBills)}
              </span>
            </div>

            {activePanorama.whatYouWillHave.bills.length === 0 ? (
              <p className="text-xs text-theme-muted">
                Nenhuma conta fixa cadastrada.
              </p>
            ) : (
              <div className="space-y-2">
                {activePanorama.whatYouWillHave.bills.map((bill) => {
                  const badge = getBillBadge(bill)
                  const isBusy = pendingBillId === bill.id
                  return (
                    <button
                      key={bill.id}
                      type="button"
                      disabled={isBusy || !onToggleBillPayment}
                      onClick={() => void handleToggleBill(bill)}
                      className={`w-full text-left p-3 rounded-xl border flex items-center justify-between gap-2 transition-all ${
                        bill.isPaid
                          ? 'bg-theme-sage-light/50 border-theme-sage/30'
                          : 'bg-theme-surface-alt border-theme-border'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {isBusy ? (
                          <Loader2 size={16} className="animate-spin text-theme-sage shrink-0" />
                        ) : bill.isPaid ? (
                          <CheckCircle2 size={16} className="text-theme-sage shrink-0" />
                        ) : (
                          <Circle size={16} className="text-theme-muted shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p
                            className={`text-xs font-bold truncate ${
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
                            {!bill.isPaid && bill.dueDay !== null && <Clock size={10} />}
                            {badge.label}
                          </span>
                        </div>
                      </div>
                      <span className="text-xs font-bold text-theme-primary shrink-0">
                        {formatCurrency(bill.amount)}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </section>

          <section className="p-4 rounded-card bg-theme-surface border border-theme-border space-y-3">
            <div className="flex items-center gap-2 text-theme-sage-text">
              <ShieldCheck size={16} />
              <h3 className="text-sm font-bold text-theme-primary">
                Trilha de Auditoria (Histórico Imutável)
              </h3>
            </div>
            {isLoadingEvents ? (
              <div className="py-4 flex items-center gap-2 text-xs text-theme-secondary">
                <Loader2 size={14} className="animate-spin text-theme-sage" />
                <span>Carregando trilha...</span>
              </div>
            ) : !financialEvents || financialEvents.length === 0 ? (
              <p className="text-xs text-theme-muted">
                Nenhuma movimentação auditada registrada ainda.
              </p>
            ) : (
              <div className="space-y-2">
                {financialEvents.slice(0, 20).map((ev) => {
                  const described = describeFinancialEventPtBr({
                    eventType: ev.eventType,
                    metadata: ev.metadata,
                  })
                  return (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-theme-surface-alt border border-theme-border"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-theme-sage-light text-theme-sage-text">
                            {described.badge}
                          </span>
                          <span className="text-[10px] text-theme-muted">
                            {formatShortDateTime(ev.occurredAt)}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-theme-primary truncate mt-1">
                          {described.title}
                        </p>
                      </div>
                      <span className="text-xs font-bold text-theme-primary shrink-0">
                        {formatCurrency(ev.amount)}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Edit / Delete Modal */}
      <EditTransactionModal
        isOpen={Boolean(editingTransaction)}
        transaction={editingTransaction}
        onClose={() => setEditingTransaction(null)}
        onSaved={handleEditedOrDeleted}
      />
    </div>
  )
}
