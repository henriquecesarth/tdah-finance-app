import { fromCents, toCents } from './financialCore.ts'
import { extractSpokenAmountSpans, type SpokenAmountSpan } from './spokenAmount.ts'
import type {
  BucketCategory,
  ParsedTransaction,
  TransactionIntent,
  TransactionType,
} from '../types/finance.ts'

export interface InterpretedTransaction extends ParsedTransaction {
  intent: TransactionIntent
  type: TransactionType
}

export type ConfirmationField = 'amount' | 'intent' | 'context'

export type InterpretationErrorCode =
  | 'invalid_model_response'
  | 'invalid_domain_response'
  | 'confirmation_required'

export class TransactionInterpretationError extends Error {
  readonly code: InterpretationErrorCode
  readonly confirmationFields: readonly ConfirmationField[]

  constructor(
    message: string,
    code: InterpretationErrorCode,
    confirmationFields: readonly ConfirmationField[] = [],
  ) {
    super(message)
    this.name = 'TransactionInterpretationError'
    this.code = code
    this.confirmationFields = confirmationFields
  }

  get confirmationRequired(): boolean {
    return this.code === 'confirmation_required'
  }
}

export const TRANSACTION_SYSTEM_PROMPT = `Você interpreta frases financeiras em português.
Retorne SOMENTE um objeto JSON, sem markdown, comentários ou texto antes/depois.
O objeto deve conter EXATAMENTE estas seis propriedades:
{
  "intent": "log_transaction" | "impulse_quarantine" | "ask_purchase_decision",
  "type": "expense" | "income",
  "amount": number,
  "description": string,
  "category": "survival" | "free" | "future" | "extra_income",
  "is_impulse": boolean
}

Regras:
- Gasto já realizado: intent "log_transaction", type "expense".
- Renda recebida: intent "log_transaction", type "income", category "extra_income", is_impulse false.
- Desejo ou compra ainda sendo considerada: intent "impulse_quarantine", type "expense", is_impulse true.
- Pergunta se uma compra cabe no orçamento: intent "ask_purchase_decision", type "expense", is_impulse false.
- Mercado, necessidades básicas e deslocamento para trabalho: category "survival".
- Lazer, viagem e compras de estilo de vida: category "free".
- Dinheiro guardado ou enviado para reserva: category "future", type "expense", intent "log_transaction".
- Nunca invente um valor. Quando não houver valor, use amount 0; a aplicação pedirá confirmação.
- Nunca calcule saldo, orçamento ou Cota Diária.`

const EXPECTED_KEYS = [
  'amount',
  'category',
  'description',
  'intent',
  'is_impulse',
  'type',
] as const
const INTENTS = new Set<TransactionIntent>([
  'log_transaction',
  'impulse_quarantine',
  'ask_purchase_decision',
])
const TYPES = new Set<TransactionType>(['expense', 'income'])
const CATEGORIES = new Set<BucketCategory>([
  'survival',
  'free',
  'future',
  'extra_income',
])

function modelResponseError(message: string): TransactionInterpretationError {
  return new TransactionInterpretationError(
    `A resposta da IA não pôde ser validada: ${message}`,
    'invalid_model_response',
  )
}

function domainResponseError(message: string): TransactionInterpretationError {
  return new TransactionInterpretationError(
    `A interpretação da IA conflita com as regras financeiras: ${message}`,
    'invalid_domain_response',
  )
}

function normalizeMoney(amount: number): number {
  if (!Number.isFinite(amount)) {
    throw modelResponseError('o valor precisa ser um número finito.')
  }
  if (amount <= 0) {
    confirmationError(
      ['amount'],
      'O valor precisa ser informado como um número maior que zero.',
    )
  }

  const cents = toCents(amount)
  if (cents <= 0n) {
    confirmationError(
      ['amount'],
      'O valor precisa resultar em pelo menos um centavo.',
    )
  }

  try {
    return fromCents(cents)
  } catch {
    throw modelResponseError('o valor excede o intervalo monetário aceito.')
  }
}

function assertExactKeys(value: Record<string, unknown>): void {
  const keys = Object.keys(value).sort()
  if (
    keys.length !== EXPECTED_KEYS.length
    || keys.some((key, index) => key !== EXPECTED_KEYS[index])
  ) {
    throw modelResponseError('o objeto deve conter exatamente as seis propriedades esperadas.')
  }
}

function assertDomainRules(parsed: InterpretedTransaction): void {
  if (parsed.type === 'income') {
    if (
      parsed.intent !== 'log_transaction'
      || parsed.category !== 'extra_income'
      || parsed.is_impulse
    ) {
      throw domainResponseError(
        'renda deve ser um registro em extra_income e nunca uma compra por impulso.',
      )
    }
    return
  }

  if (parsed.category === 'extra_income') {
    throw domainResponseError('uma despesa não pode usar a categoria extra_income.')
  }
  if (parsed.intent === 'impulse_quarantine' && !parsed.is_impulse) {
    throw domainResponseError('uma intenção de quarentena deve marcar is_impulse como true.')
  }
  if (parsed.intent !== 'impulse_quarantine' && parsed.is_impulse) {
    throw domainResponseError('is_impulse só pode ser true para impulse_quarantine.')
  }
}

/**
 * Parses one complete JSON document and validates both its exact structure and
 * the financial invariants. It never repairs unknown or missing model fields.
 */
export function parseModelTransaction(rawContent: string): InterpretedTransaction {
  if (typeof rawContent !== 'string' || !rawContent.trim()) {
    throw modelResponseError('a resposta está vazia.')
  }

  let value: unknown
  try {
    value = JSON.parse(rawContent)
  } catch {
    throw modelResponseError('era esperado um único objeto JSON, sem texto adicional.')
  }

  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw modelResponseError('a raiz deve ser um objeto JSON.')
  }

  const record = value as Record<string, unknown>
  assertExactKeys(record)

  if (typeof record.intent !== 'string' || !INTENTS.has(record.intent as TransactionIntent)) {
    throw modelResponseError('intent contém um valor desconhecido.')
  }
  if (typeof record.type !== 'string' || !TYPES.has(record.type as TransactionType)) {
    throw modelResponseError('type contém um valor desconhecido.')
  }
  if (typeof record.category !== 'string' || !CATEGORIES.has(record.category as BucketCategory)) {
    throw modelResponseError('category contém um valor desconhecido.')
  }
  if (typeof record.amount !== 'number') {
    throw modelResponseError('amount deve ser um número.')
  }
  if (typeof record.description !== 'string' || !record.description.trim()) {
    throw modelResponseError('description deve ser um texto não vazio.')
  }
  if (record.description.trim().length > 120) {
    throw modelResponseError('description excede 120 caracteres.')
  }
  if (typeof record.is_impulse !== 'boolean') {
    throw modelResponseError('is_impulse deve ser boolean.')
  }

  const parsed: InterpretedTransaction = {
    intent: record.intent as TransactionIntent,
    type: record.type as TransactionType,
    amount: normalizeMoney(record.amount),
    description: record.description.trim(),
    category: record.category as BucketCategory,
    is_impulse: record.is_impulse,
  }
  assertDomainRules(parsed)
  return parsed
}

const BRAZILIAN_INTEGER_AMOUNT = /^\d+$/
const BRAZILIAN_COMMA_DECIMAL_AMOUNT = /^\d+,\d+$/
const BRAZILIAN_DOT_THOUSANDS_AMOUNT = /^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/
const BRAZILIAN_SPACE_THOUSANDS_AMOUNT = /^[1-9]\d{0,2}(?:[\t \u00A0\u202F]\d{3})+(?:,\d+)?$/
const SOURCE_NUMERIC_TOKEN_REGEX =
  /(?:-\s*(?:r\$\s*)?|r\$\s*-\s*|r\$\s*)?(?:\d{1,3}(?:[\t \u00A0\u202F]\d{3})+(?!\d)(?:[.,]\d+)*|\d+(?:[.,]\d+)*)/gi

function parseBrazilianNumber(raw: string): bigint | null {
  const trimmed = raw.trim()
  const prefixMatch = /^(?:([+-])\s*(?:r\$\s*)?|(?:r\$\s*)?([+-])?\s*)(.+)$/i.exec(trimmed)
  if (!prefixMatch) return null

  const sign = prefixMatch[1] ?? prefixMatch[2] ?? ''
  const unsigned = prefixMatch[3].trim()
  let normalizedUnsigned: string

  if (BRAZILIAN_INTEGER_AMOUNT.test(unsigned)) {
    normalizedUnsigned = unsigned
  } else if (BRAZILIAN_COMMA_DECIMAL_AMOUNT.test(unsigned)) {
    normalizedUnsigned = unsigned.replace(',', '.')
  } else if (BRAZILIAN_DOT_THOUSANDS_AMOUNT.test(unsigned)) {
    normalizedUnsigned = unsigned.replace(/\./g, '').replace(',', '.')
  } else if (BRAZILIAN_SPACE_THOUSANDS_AMOUNT.test(unsigned)) {
    normalizedUnsigned = unsigned.replace(/[\t \u00A0\u202F]+/g, '').replace(',', '.')
  } else {
    return null
  }

  const normalized = `${sign}${normalizedUnsigned}`
  const cents = toCents(normalized)
  return sign === '-' || cents !== 0n ? cents : null
}

const NON_MONETARY_SPAN_PATTERNS: readonly RegExp[] = [
  /(?<![\p{L}\p{N}])(?:às|as|pelas)\s+\d{1,2}(?:[:.h]\d{2})?(?:\s*(?:h|hs|horas?|min))?(?!\s*(?:reais|real|centavos?|mil(?![\p{L}\p{N}])))(?![\p{L}\p{N}])/giu,
  /(?<![\p{L}\p{N}])\d{1,2}:\d{2}(?![\p{L}\p{N}])/gu,
  /(?<![\p{L}\p{N}])\d{1,2}\s*h(?:\s*\d{2})?(?![\p{L}\p{N}])/giu,
  /(?<![\p{L}\p{N}])(?:\d{1,2}|uma|duas|três|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze)\s+horas?(?![\p{L}\p{N}])/giu,
  /(?<![\p{L}\p{N}])(?:no\s+)?dia\s+\d{1,2}(?:[/.]\d{1,2}(?:[/.]\d{2,4})?)?(?!\s*(?:reais|real|centavos?))(?![\p{L}\p{N}])/giu,
  /(?<![\p{L}\p{N}])\d{1,2}\/\d{1,2}(?:\/\d{2,4})?(?![\p{L}\p{N}])/gu,
  /(?<![\p{L}\p{N}])\d{1,2}\s+de\s+(?:janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)(?![\p{L}\p{N}])/giu,
  /(?<![\p{L}\p{N}])\d+(?:[.,]\d+)?\s*(?:kg|quilos?|gramas?|mg|ml|litros?|km|metros?|cm|mm|%|por\s+cento|minutos?|segundos?)(?![\p{L}\p{N}])/giu,
]

const SPLIT_OR_INSTALLMENT_PATTERN =
  /(?<![\p{L}\p{N}])(?:dividi|dividido|dividida|dividimos|dividir|rachei|rachamos|rachar|parcelei|parcelado|parcelada|parcelamos|parcelar|em\s+\d+\s*(?:x|vezes|parcelas?)|\d+\s*(?:x|vezes|parcelas?)\s+de)(?![\p{L}\p{N}])/iu

const LARGE_SCALE_WORD_PATTERN =
  /(?<![\p{L}\p{N}])(?:milh(?:ão|ao|ões|oes)|bilh(?:ão|ao|ões|oes)|trilh(?:ão|ao|ões|oes))(?![\p{L}\p{N}])/iu

const FINANCIAL_AMOUNT_CONTEXT_PATTERN =
  /(?<![\p{L}\p{N}])(?:gastei|gastar|gasto|paguei|pagar|pago|comprei|comprar|compra|abasteci|abastecer|guardei|guardar|reservei|reservar|mandei|mandar|coloquei|colocar|custou|custa|deu|foi|saiu|ficou|passei|pedi|almocei|jantei|tomei|recebi|receber|ganhei|ganhar|vendi|vender|entrou|caiu|depositei|transferi|pensando\s+em\s+comprar|quero\s+comprar|vontade\s+de\s+comprar|quarentena|de\s+olho\s+em|posso|devo|pode|d[áa]\s+para|d[áa]\s+pra|cabe|r\$|reais|real|centavos?|pix|boleto|conta|fatura|cart[ãa]o|d[ée]bito|cr[ée]dito|gorjeta|troco|desconto|taxa|tarifa|multa|juros|aluguel|condom[íi]nio|luz|[áa]gua|energia|internet|g[áa]s|telefone|celular|almo[çc]o|jantar|janta|caf[ée]|lanche|p[ãa]o|padaria|mercado|supermercado|feira|a[çc]ougue|hortifruti|restaurante|bar|pizza|hamb[úu]rguer|a[çc]a[íi]|sorvete|doce|refrigerante|cerveja|ifood|delivery|comida|farm[áa]cia|rem[ée]dio|consulta|exame|dentista|uber|99|t[áa]xi|[ôo]nibus|metr[ôo]|trem|passagem|gasolina|etanol|[áa]lcool|combust[íi]vel|estacionamento|ped[áa]gio|freela|bico|trabalho|sal[áa]rio|renda|extra|reembolso|reserva|poupan[çc]a|futuro|pote|livre|sobreviv[êe]ncia|assinatura|streaming|academia|curso|livro|cinema|ingresso|show|viagem|praia|passeio|lazer|presente|roupa|camisa|cal[çc]a|t[êe]nis|sapato|fone|jogo)(?![\p{L}\p{N}])/iu

const ALLOWED_POST_IMPLICIT_AMOUNT_WORDS = new Set([
  'no',
  'na',
  'nos',
  'nas',
  'em',
  'de',
  'do',
  'da',
  'dos',
  'das',
  'com',
  'por',
  'para',
  'pra',
  'pro',
  'pros',
  'pras',
  'pelo',
  'pela',
  'pelos',
  'pelas',
  'num',
  'numa',
  'ao',
  'aos',
  'à',
  'às',
  'as',
  'e',
  'ou',
  'mas',
  'que',
  'hoje',
  'ontem',
  'anteontem',
  'amanhã',
  'amanha',
  'agora',
  'já',
  'ja',
  'lá',
  'la',
  'aqui',
  'ali',
])

function isAllowedImplicitColloquialSpan(
  masked: string,
  normalized: string,
  span: SpokenAmountSpan,
): boolean {
  const afterSpan = masked.slice(span.end)
  const adjacentWordMatch = /^\s+([\p{L}\p{N}]+)/u.exec(afterSpan)
  if (adjacentWordMatch && !ALLOWED_POST_IMPLICIT_AMOUNT_WORDS.has(adjacentWordMatch[1])) {
    return false
  }

  const outside = `${masked.slice(0, span.start)} ${masked.slice(span.end)}`.trim()
  if (!/[\p{L}\p{N}]/u.test(outside)) {
    return true
  }

  return FINANCIAL_AMOUNT_CONTEXT_PATTERN.test(normalized)
}

type AmountCandidate = {
  start: number
  end: number
  cents: bigint | null
  hasCurrencyMarker: boolean
}

function maskNonMonetarySpans(text: string): string {
  let masked = text
  for (const pattern of NON_MONETARY_SPAN_PATTERNS) {
    masked = masked.replace(pattern, (match) => ' '.repeat(match.length))
  }
  return masked
}

function overlapsExistingCandidate(
  start: number,
  end: number,
  candidates: readonly AmountCandidate[],
): boolean {
  return candidates.some((candidate) => start < candidate.end && end > candidate.start)
}

function hasPrecedingPreposition(
  text: string,
  start: number,
  preposition: 'por' | 'de',
): boolean {
  const before = text.slice(0, start)
  const regex = preposition === 'por'
    ? /(?<![\p{L}\p{N}])por\s*$/u
    : /(?<![\p{L}\p{N}])de\s*$/u
  return regex.test(before)
}

/**
 * Extracts and disambiguates the monetary value in cents from a Portuguese
 * transcript, ignoring times, dates, physical quantities and bare articles.
 */
export function resolveTranscriptAmount(text: string): bigint | null {
  const normalized = text.toLocaleLowerCase('pt-BR')
  if (SPLIT_OR_INSTALLMENT_PATTERN.test(normalized)) return null
  if (LARGE_SCALE_WORD_PATTERN.test(normalized)) return null

  const masked = maskNonMonetarySpans(normalized)
  const candidates: AmountCandidate[] = extractSpokenAmountSpans(masked)
    .filter(
      (span) => !span.isImplicitColloquialCents || isAllowedImplicitColloquialSpan(masked, normalized, span),
    )
    .map((span) => ({
      start: span.start,
      end: span.end,
      cents: span.cents,
      hasCurrencyMarker: span.hasCurrencyMarker,
    }))

  for (const match of masked.matchAll(SOURCE_NUMERIC_TOKEN_REGEX)) {
    if (match.index === undefined) continue
    const start = match.index
    const end = start + match[0].length
    if (overlapsExistingCandidate(start, end, candidates)) continue

    const after = masked.slice(end)
    const currencySuffix = /^\s+(?:reais|real|centavos|centavo)(?![\p{L}\p{N}])/u.exec(after)
    const hasCurrencyMarker = /^r\$/i.test(match[0].trim()) || Boolean(currencySuffix)
    const cents = parseBrazilianNumber(match[0])

    candidates.push({
      start,
      end: currencySuffix ? end + currencySuffix[0].length : end,
      cents,
      hasCurrencyMarker,
    })
  }

  candidates.sort((left, right) => left.start - right.start)

  if (candidates.length === 0) return null
  if (candidates.some((candidate) => candidate.cents === null || candidate.cents <= 0n)) {
    return null
  }

  if (candidates.length === 1) {
    return candidates[0].cents
  }

  if (/(?<![\p{L}\p{N}])cada(?![\p{L}\p{N}])/u.test(masked)) {
    return null
  }

  for (let i = 0; i < candidates.length - 1; i++) {
    const gap = masked.slice(candidates[i].end, candidates[i + 1].start)
    if (/(?<![\p{L}\p{N}])ou(?![\p{L}\p{N}])/u.test(gap)) {
      return null
    }
  }

  const withCurrency = candidates.filter((candidate) => candidate.hasCurrencyMarker)
  if (withCurrency.length === 1) return withCurrency[0].cents
  if (withCurrency.length > 1) return null

  const withPor = candidates.filter((candidate) =>
    hasPrecedingPreposition(masked, candidate.start, 'por'),
  )
  if (withPor.length === 1) return withPor[0].cents
  if (withPor.length > 1) return null

  const withDe = candidates.filter((candidate) =>
    hasPrecedingPreposition(masked, candidate.start, 'de'),
  )
  if (withDe.length === 1) return withDe[0].cents

  return null
}

type TranscriptSignals = {
  intent?: TransactionIntent
  type?: TransactionType
  category?: BucketCategory
  ambiguous: ConfirmationField[]
  amountCents?: bigint
}

function inferTranscriptSignals(text: string): TranscriptSignals {
  const normalized = text.toLocaleLowerCase('pt-BR')
  const amountCents = resolveTranscriptAmount(normalized)
  const ambiguous = new Set<ConfirmationField>()

  if (amountCents === null) ambiguous.add('amount')

  const decision = /\b(posso|devo|pode|dá\s+para|da\s+para|dá\s+pra|da\s+pra|cabe)\b/.test(normalized)
  const quarantine = /\b(pensando em comprar|quero comprar|vontade de comprar|quarentena|de olho em)\b/.test(normalized)
  const income = /\b(recebi|ganhei|vendi|entrou|trabalho extra|bico)\b/.test(normalized)
  const loggedExpense = /\b(gastei|paguei|comprei|abasteci|guardei|reservei|mandei|coloquei)\b/.test(normalized)

  const intentSignals: TransactionIntent[] = [
    ...(decision ? ['ask_purchase_decision' as const] : []),
    ...(quarantine ? ['impulse_quarantine' as const] : []),
    ...(income || loggedExpense ? ['log_transaction' as const] : []),
  ]
  const uniqueIntents = [...new Set(intentSignals)]

  const future = /\b(futuro|reserva|poupança|poupanca|investimento)\b/.test(normalized)
  const survival = /\b(mercado|supermercado|aluguel|remédio|remedio|conta|trabalho|trabalhar|necessidade)\b/.test(normalized)
  const free = /\b(viagem|viajar|fim de semana|praia|passeio|restaurante|fone|tênis|tenis|lazer)\b/.test(normalized)
  const categorySignals: BucketCategory[] = income
    ? ['extra_income']
    : [
        ...(future ? ['future' as const] : []),
        ...(survival ? ['survival' as const] : []),
        ...(free ? ['free' as const] : []),
      ]
  const uniqueCategories = [...new Set(categorySignals)]

  const hasRecognizableExpenseContext =
    /\b(gasolina|combustível|combustivel|mercado|supermercado|fone|tênis|tenis)\b/.test(normalized)
  if (uniqueIntents.length > 1) ambiguous.add('intent')
  if (uniqueIntents.length === 0 && !hasRecognizableExpenseContext) ambiguous.add('intent')
  if (uniqueCategories.length > 1) ambiguous.add('context')

  const contextSensitive = /\b(gasolina|combustível|combustivel|comida|transporte)\b/.test(normalized)
  if (contextSensitive && uniqueCategories.length === 0) ambiguous.add('context')

  return {
    intent: uniqueIntents.length === 1
      ? uniqueIntents[0]
      : uniqueIntents.length === 0 && hasRecognizableExpenseContext
        ? 'log_transaction'
        : undefined,
    type: income ? 'income' : 'expense',
    category: uniqueCategories.length === 1 ? uniqueCategories[0] : undefined,
    ambiguous: [...ambiguous],
    amountCents: amountCents ?? undefined,
  }
}

function confirmationError(fields: readonly ConfirmationField[], detail: string): never {
  const labels: Record<ConfirmationField, string> = {
    amount: 'o valor',
    intent: 'a intenção',
    context: 'o contexto/categoria',
  }
  const readable = fields.map((field) => labels[field]).join(', ')
  throw new TransactionInterpretationError(
    `Preciso que você confirme ${readable}. ${detail}`,
    'confirmation_required',
    fields,
  )
}

/**
 * Checks the validated model output against deterministic evidence in the
 * original transcript. Mismatches are surfaced for user confirmation.
 */
export function validateTransactionContext(
  text: string,
  parsed: InterpretedTransaction,
): InterpretedTransaction {
  const signals = inferTranscriptSignals(text)
  if (signals.ambiguous.length > 0) {
    confirmationError(
      signals.ambiguous,
      'Diga de forma direta o valor e se foi um gasto, uma renda, um desejo ou uma pergunta de compra.',
    )
  }

  const mismatches = new Set<ConfirmationField>()
  if (signals.amountCents !== toCents(parsed.amount)) mismatches.add('amount')
  if (signals.intent && signals.intent !== parsed.intent) mismatches.add('intent')
  if (signals.type && signals.type !== parsed.type) mismatches.add('intent')
  if (signals.category && signals.category !== parsed.category) mismatches.add('context')

  if (mismatches.size > 0) {
    confirmationError(
      [...mismatches],
      'A interpretação não corresponde claramente ao que foi dito.',
    )
  }
  return parsed
}

export function interpretModelResponse(
  text: string,
  rawContent: string,
): InterpretedTransaction {
  return validateTransactionContext(text, parseModelTransaction(rawContent))
}
