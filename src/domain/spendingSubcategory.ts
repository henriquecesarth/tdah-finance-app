export const SPENDING_SUBCATEGORY_IDS = [
  'groceries',
  'food_delivery',
  'transport',
  'housing_bills',
  'health',
  'leisure',
  'shopping',
  'education_work',
  'subscriptions',
  'extra_income',
  'savings',
  'other',
] as const

export type SpendingSubcategory = (typeof SPENDING_SUBCATEGORY_IDS)[number]

export interface SubcategoryMeta {
  id: SpendingSubcategory
  label: string
  emoji: string
}

export const SUBCATEGORY_META: Record<SpendingSubcategory, SubcategoryMeta> = {
  groceries: { id: 'groceries', label: 'Mercado', emoji: '🛒' },
  food_delivery: { id: 'food_delivery', label: 'Alimentação & Delivery', emoji: '🍔' },
  transport: { id: 'transport', label: 'Transporte', emoji: '🚗' },
  housing_bills: { id: 'housing_bills', label: 'Casa & Contas', emoji: '🏠' },
  health: { id: 'health', label: 'Saúde & Farmácia', emoji: '💊' },
  leisure: { id: 'leisure', label: 'Lazer & Saídas', emoji: '🎉' },
  shopping: { id: 'shopping', label: 'Compras', emoji: '🛍️' },
  education_work: { id: 'education_work', label: 'Educação & Trabalho', emoji: '📚' },
  subscriptions: { id: 'subscriptions', label: 'Assinaturas', emoji: '📺' },
  extra_income: { id: 'extra_income', label: 'Renda Extra', emoji: '💼' },
  savings: { id: 'savings', label: 'Reserva Futuro', emoji: '🌱' },
  other: { id: 'other', label: 'Outros', emoji: '📦' },
}

export const EXPENSE_SUBCATEGORY_OPTIONS: readonly SpendingSubcategory[] = [
  'groceries',
  'food_delivery',
  'transport',
  'housing_bills',
  'health',
  'leisure',
  'shopping',
  'education_work',
  'subscriptions',
  'savings',
  'other',
]

const SUBCATEGORY_KEYWORDS: ReadonlyArray<{
  subcategory: SpendingSubcategory
  keywords: readonly string[]
}> = [
  {
    subcategory: 'groceries',
    keywords: [
      'supermercado',
      'mercado',
      'hortifruti',
      'sacolao',
      'feira',
      'padaria',
      'acougue',
      'atacadao',
      'assai',
      'carrefour',
      'pao de acucar',
      'compras do mes',
    ],
  },
  {
    subcategory: 'food_delivery',
    keywords: [
      'ifood',
      'delivery',
      'rappi',
      'ze delivery',
      'restaurante',
      'lanche',
      'almoco',
      'jantar',
      'cafe',
      'cafeteria',
      'pizza',
      'hamburguer',
      'burger',
      'acai',
      'sorvete',
      'doce',
      'salgado',
      'marmita',
    ],
  },
  {
    subcategory: 'transport',
    keywords: [
      'uber',
      '99',
      'taxi',
      'gasolina',
      'combustivel',
      'etanol',
      'alcool',
      'diesel',
      'posto',
      'onibus',
      'metro',
      'trem',
      'passagem',
      'bilhete unico',
      'estacionamento',
      'pedagio',
      'oficina',
      'mecanico',
    ],
  },
  {
    subcategory: 'health',
    keywords: [
      'farmacia',
      'drogaria',
      'remedio',
      'medicamento',
      'medico',
      'consulta',
      'exame',
      'terapia',
      'psicologo',
      'psiquiatra',
      'dentista',
      'hospital',
      'clinica',
      'plano de saude',
    ],
  },
  {
    subcategory: 'subscriptions',
    keywords: [
      'netflix',
      'spotify',
      'amazon prime',
      'prime video',
      'disney',
      'hbo',
      'max',
      'youtube',
      'icloud',
      'google one',
      'assinatura',
      'streaming',
      'mensalidade',
      'academia',
    ],
  },
  {
    subcategory: 'housing_bills',
    keywords: [
      'aluguel',
      'condominio',
      'luz',
      'energia',
      'enel',
      'cemig',
      'agua',
      'sabesp',
      'internet',
      'wifi',
      'wi-fi',
      'gas',
      'iptu',
      'celular',
      'telefone',
      'vivo',
      'claro',
      'tim',
      'boleto',
      'conta de',
    ],
  },
  {
    subcategory: 'education_work',
    keywords: [
      'curso',
      'livro',
      'ebook',
      'faculdade',
      'escola',
      'aula',
      'mentoria',
      'ferramenta',
      'trabalho',
      'papelaria',
      'caderno',
    ],
  },
  {
    subcategory: 'shopping',
    keywords: [
      'roupa',
      'camisa',
      'calca',
      'vestido',
      'tenis',
      'sapato',
      'presente',
      'shopee',
      'shein',
      'mercado livre',
      'mercadolivre',
      'amazon',
      'fone',
      'eletronico',
      'maquiagem',
      'perfume',
    ],
  },
  {
    subcategory: 'leisure',
    keywords: [
      'cinema',
      'ingresso',
      'show',
      'teatro',
      'viagem',
      'hotel',
      'passeio',
      'jogo',
      'game',
      'steam',
      'festa',
      'lazer',
      'bar',
      'cerveja',
      'chopp',
    ],
  },
]

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

export function isSpendingSubcategory(value: unknown): value is SpendingSubcategory {
  return (
    typeof value === 'string'
    && (SPENDING_SUBCATEGORY_IDS as readonly string[]).includes(value)
  )
}

export interface InferSubcategoryInput {
  description: string
  category: 'survival' | 'future' | 'free' | 'extra_income'
  type?: 'expense' | 'income'
  explicitSubcategory?: string | null
}

/**
 * Classifies a financial item deterministically into a user-facing subcategory.
 * Explicit user overrides always win when valid.
 */
export function inferSpendingSubcategory(input: InferSubcategoryInput): SpendingSubcategory {
  if (isSpendingSubcategory(input.explicitSubcategory)) {
    return input.explicitSubcategory
  }

  if (input.type === 'income' || input.category === 'extra_income') {
    return 'extra_income'
  }

  if (input.category === 'future') {
    return 'savings'
  }

  const normalized = normalizeSearchText(input.description)
  if (!normalized) {
    return input.category === 'survival' ? 'housing_bills' : 'other'
  }

  for (const entry of SUBCATEGORY_KEYWORDS) {
    if (entry.keywords.some((keyword) => normalized.includes(keyword))) {
      return entry.subcategory
    }
  }

  return input.category === 'survival' ? 'housing_bills' : 'other'
}
