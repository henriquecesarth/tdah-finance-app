import type { Transaction, ImpulseItem, FixedExpense, UserProfile } from '../types/finance'

interface ExportDataPayload {
  exportedAt: string
  app: string
  version: string
  profile: UserProfile | null
  fixedExpenses: FixedExpense[]
  transactions: Transaction[]
  impulseQuarantine: ImpulseItem[]
}

export function exportUserDataAsJSON({
  profile,
  fixedExpenses,
  transactions,
  impulseItems,
}: {
  profile: UserProfile | null
  fixedExpenses: FixedExpense[]
  transactions: Transaction[]
  impulseItems: ImpulseItem[]
}): void {
  const dateStr = new Date().toISOString().split('T')[0]

  const payload: ExportDataPayload = {
    exportedAt: new Date().toISOString(),
    app: 'Minhas Finanças (TDAH Finance PWA)',
    version: '1.0.0',
    profile,
    fixedExpenses,
    transactions,
    impulseQuarantine: impulseItems,
  }

  const jsonString = JSON.stringify(payload, null, 2)
  const blob = new Blob([jsonString], { type: 'application/json' })
  const url = URL.createObjectURL(blob)

  const link = document.createElement('a')
  link.href = url
  link.download = `tdah_finance_dados_${dateStr}.json`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
