/**
 * TransactionHistory.tsx — Linha do Tempo de Transações (Foco Antiansiedade)
 *
 * Agrupa transações em períodos amigáveis:
 * "Hoje", "Ontem", "Esta Semana", "Anteriores"
 */

import { useState, useMemo } from 'react'
import {
  Home,
  TrendingUp,
  Sparkles,
  Search,
  ChevronRight,
  ReceiptText,
} from 'lucide-react'
import type { Transaction, BucketCategory, UserProfile } from '../../types/finance'
import { EditTransactionModal } from './EditTransactionModal'
import { TransactionCostBadge } from './TransactionCostBadge'

interface TransactionHistoryProps {
  transactions: Transaction[]
  profile: UserProfile | null
  onTransactionUpdated: () => void
  onViewMonthlyReport?: () => void
}

function formatCurrency(value: number) {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function formatDateHeader(dateStr: string): string {
  const date = new Date(dateStr)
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

  // Rest of week
  const diffDays = Math.floor((today.getTime() - date.getTime()) / (1000 * 60 * 60 * 24))
  if (diffDays < 7) return 'Esta Semana'

  return 'Anteriores'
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

export function TransactionHistory({
  transactions,
  profile,
  onTransactionUpdated,
  onViewMonthlyReport,
}: TransactionHistoryProps) {
  const [selectedFilter, setSelectedFilter] = useState<BucketCategory | 'all'>('all')
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null)
  const [searchQuery, setSearchQuery] = useState('')

  // Filtered transactions
  const filtered = useMemo(() => {
    return transactions.filter((t) => {
      const matchCategory = selectedFilter === 'all' || t.category === selectedFilter
      const matchSearch =
        !searchQuery.trim() ||
        t.description.toLowerCase().includes(searchQuery.toLowerCase())
      return matchCategory && matchSearch
    })
  }, [transactions, selectedFilter, searchQuery])

  // Grouped by period
  const grouped = useMemo(() => {
    const map = new Map<string, Transaction[]>()
    const periodOrder = ['Hoje', 'Ontem', 'Esta Semana', 'Anteriores']

    periodOrder.forEach((p) => map.set(p, []))

    filtered.forEach((txn) => {
      const groupName = formatDateHeader(txn.createdAt)
      const list = map.get(groupName) ?? []
      list.push(txn)
      map.set(groupName, list)
    })

    return Array.from(map.entries()).filter(([_, list]) => list.length > 0)
  }, [filtered])

  return (
    <div className="px-5 mt-4 pb-40 space-y-4 font-sans animate-modal-slide-up">
      {/* Title */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-theme-primary">Histórico de Gastos</h2>
          <p className="text-xs text-theme-secondary">
            Sem estresse: você pode editar ou corrigir qualquer valor a qualquer momento! 🌿
          </p>
        </div>
      </div>

      <button type="button" onClick={onViewMonthlyReport} className="w-full py-3 rounded-2xl border border-theme-sage/30 bg-theme-sage-light text-theme-sage-text text-sm font-bold hover:opacity-90">
        ✨ Ver Resumo do Mês Passado
      </button>

      {/* Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
        <button
          onClick={() => setSelectedFilter('all')}
          className="px-3 py-1.5 rounded-full text-xs font-bold border transition-all shrink-0 active:scale-95"
          style={{
            background: selectedFilter === 'all' ? 'var(--color-sage)' : 'var(--color-surface)',
            color: selectedFilter === 'all' ? '#fff' : 'var(--color-text-secondary)',
            borderColor: selectedFilter === 'all' ? 'var(--color-sage)' : 'var(--color-border)',
          }}
        >
          Todos ({transactions.length})
        </button>

        <button
          onClick={() => setSelectedFilter('survival')}
          className="px-3 py-1.5 rounded-full text-xs font-bold border transition-all shrink-0 active:scale-95"
          style={{
            background: selectedFilter === 'survival' ? 'var(--color-terra-light)' : 'var(--color-surface)',
            color: selectedFilter === 'survival' ? 'var(--color-terra-text)' : 'var(--color-text-secondary)',
            borderColor: selectedFilter === 'survival' ? 'var(--color-terra)' : 'var(--color-border)',
          }}
        >
          🧡 Sobrevivência
        </button>

        <button
          onClick={() => setSelectedFilter('future')}
          className="px-3 py-1.5 rounded-full text-xs font-bold border transition-all shrink-0 active:scale-95"
          style={{
            background: selectedFilter === 'future' ? 'var(--color-gold-light)' : 'var(--color-surface)',
            color: selectedFilter === 'future' ? 'var(--color-gold-text)' : 'var(--color-text-secondary)',
            borderColor: selectedFilter === 'future' ? 'var(--color-gold)' : 'var(--color-border)',
          }}
        >
          💛 Futuro
        </button>

        <button
          onClick={() => setSelectedFilter('free')}
          className="px-3 py-1.5 rounded-full text-xs font-bold border transition-all shrink-0 active:scale-95"
          style={{
            background: selectedFilter === 'free' ? 'var(--color-rose-light)' : 'var(--color-surface)',
            color: selectedFilter === 'free' ? 'var(--color-rose-text)' : 'var(--color-text-secondary)',
            borderColor: selectedFilter === 'free' ? 'var(--color-rose)' : 'var(--color-border)',
          }}
        >
          🌸 Livre
        </button>
      </div>

      {/* Search Input */}
      <div className="relative">
        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-theme-muted" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Buscar gasto..."
          className="w-full pl-9 pr-4 py-2.5 rounded-2xl text-xs font-semibold border focus:outline-none"
          style={{
            background: 'var(--color-surface)',
            borderColor: 'var(--color-border)',
          }}
        />
      </div>

      {/* Timeline Groups */}
      {grouped.length === 0 ? (
        <div className="text-center py-12 space-y-3">
          <div className="w-16 h-16 rounded-full mx-auto flex items-center justify-center bg-theme-sage-light">
            <ReceiptText size={32} style={{ color: 'var(--color-sage)' }} />
          </div>
          <p className="text-sm font-bold text-theme-primary">Nenhum gasto encontrado</p>
          <p className="text-xs text-theme-secondary">
            Nenhum registro corresponde ao filtro ou busca selecionada.
          </p>
        </div>
      ) : (
        grouped.map(([period, items]) => (
          <section key={period} className="space-y-2">
            <h3 className="text-xs font-bold text-theme-muted uppercase tracking-wider px-1">
              {period}
            </h3>

            <div className="space-y-2">
              {items.map((txn) => {
                const meta = BUCKET_META[txn.category]
                const Icon = meta.Icon

                return (
                  <button
                    key={txn.id}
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
                        <span
                          className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full mt-0.5 font-sans"
                          style={{ background: meta.bgVar, color: meta.colorVar }}
                        >
                          {meta.label}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 ml-3">
                      <div className="flex flex-col items-end gap-0.5">
                        <span className="text-base font-bold text-theme-primary font-display">
                          {formatCurrency(txn.amount)}
                        </span>
                        {txn.type !== 'income' && txn.category !== 'extra_income' && (
                          <TransactionCostBadge amount={txn.amount} profile={profile} />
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

      {/* Edit / Delete Modal */}
      <EditTransactionModal
        isOpen={Boolean(editingTransaction)}
        transaction={editingTransaction}
        onClose={() => setEditingTransaction(null)}
        onSaved={onTransactionUpdated}
      />
    </div>
  )
}
