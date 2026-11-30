import type { Bucket, DailyBudget, FixedExpense, ImpulseItem, Transaction, UserProfile } from '../types/finance'

// ─────────────────────────────────────────────────────────────
// User & Profile
// ─────────────────────────────────────────────────────────────

export const MOCK_USER = {
  id: 'usr_mock_001',
  name: 'Alycia',
  avatarInitial: 'A',
}

export const MOCK_PROFILE: UserProfile = {
  id: '00000000-0000-0000-0000-000000000001',
  monthlyIncome: 3500.0,
  hourlyRate: 21.88, // 3500 / 160
  workHoursPerMonth: 160,
  savingsGoalPercent: 10.0, // R$ 350,00
  onboardingCompleted: true,
}

export const MOCK_FIXED_EXPENSES: FixedExpense[] = [
  {
    id: 'fix_001',
    userId: '00000000-0000-0000-0000-000000000001',
    title: 'Aluguel & Condomínio',
    amount: 1200.0,
    dueDay: 5,
  },
  {
    id: 'fix_002',
    userId: '00000000-0000-0000-0000-000000000001',
    title: 'Energia & Água',
    amount: 250.0,
    dueDay: 10,
  },
  {
    id: 'fix_003',
    userId: '00000000-0000-0000-0000-000000000001',
    title: 'Internet & Celular',
    amount: 150.0,
    dueDay: 15,
  },
]

// ─────────────────────────────────────────────────────────────
// Daily Budget (Termômetro)
// ─────────────────────────────────────────────────────────────

export const MOCK_DAILY_BUDGET: DailyBudget = {
  available: 85.0,
  total: 200.0,
  spent: 115.0,
}

// ─────────────────────────────────────────────────────────────
// Buckets (Os 3 Potes)
// ─────────────────────────────────────────────────────────────

export const MOCK_BUCKETS: Bucket[] = [
  {
    id: 'survival',
    label: 'Sobrevivência',
    emoji: '🧡',
    colorClass: 'terra',       // maps to CSS --color-terra-* variables
    progressColorClass: 'fill-terra',
    spent: 1_600.0,
    limit: 1_600.0,
    iconName: 'Home',
  },
  {
    id: 'future',
    label: 'Futuro',
    emoji: '💛',
    colorClass: 'gold',        // maps to CSS --color-gold-* variables
    progressColorClass: 'fill-gold',
    spent: 350.0,
    limit: 350.0,
    iconName: 'TrendingUp',
  },
  {
    id: 'free',
    label: 'Livre',
    emoji: '🌸',
    colorClass: 'rose',        // maps to CSS --color-rose-* variables
    progressColorClass: 'fill-rose',
    spent: 230.0,
    limit: 1_550.0,
    iconName: 'Sparkles',
  },
]

// ─────────────────────────────────────────────────────────────
// Quarantine Items
// ─────────────────────────────────────────────────────────────

// unlocksAt = 47h from now (simulating a near-unlock state)
const unlocksAt = new Date(Date.now() + 47 * 60 * 60 * 1000).toISOString()

export const MOCK_IMPULSE_ITEMS: ImpulseItem[] = [
  {
    id: 'imp_001',
    userId: 'usr_mock_001',
    title: 'Fone Sony WH-1000XM5',
    amount: 1_299.9,
    unlocksAt,
    status: 'pending',
  },
]

// ─────────────────────────────────────────────────────────────
// Recent Transactions
// ─────────────────────────────────────────────────────────────

export const MOCK_TRANSACTIONS: Transaction[] = [
  {
    id: 'txn_001',
    userId: 'usr_mock_001',
    amount: 45.5,
    description: 'Mercado Extra',
    category: 'survival',
    createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: 'txn_002',
    userId: 'usr_mock_001',
    amount: 15.9,
    description: 'iFood — Açaí',
    category: 'free',
    createdAt: new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: 'txn_003',
    userId: 'usr_mock_001',
    amount: 200.0,
    description: 'Poupança mensal',
    category: 'future',
    createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
  },
]
