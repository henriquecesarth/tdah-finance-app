import { fromCents, toCents } from './financialCore.ts'
import {
  inferTranscriptSignals,
  parseModelTransaction,
  resolveTranscriptAmount,
  TransactionInterpretationError,
  type ConfirmationField,
} from './transactionInterpretation.ts'
import type { BucketCategory, ParsedTransaction } from '../types/finance.ts'

export type VoiceOperationKind = 'expense' | 'income' | 'quarantine' | 'decision'
export type ExpenseBucketCategory = 'survival' | 'free' | 'future'

export type VoiceCompletionFailureReason =
  | 'confirmation_required'
  | 'service_unavailable'
  | 'invalid_input'

export interface VoiceCompletionPlan {
  transcript: string
  reason: VoiceCompletionFailureReason
  message: string
  missingFields: ConfirmationField[]
  inferredAmount: number | null
  inferredOperation: VoiceOperationKind | null
  inferredCategory: BucketCategory | null
}

export interface VisibleCompletionFields {
  showAmount: boolean
  showOperation: boolean
  showCategory: boolean
}

export interface VoiceConfirmationCopy {
  heading: string
  confirmLabel: string
  snackbarText: string
  quarantineCallout: string | null
}

export type BuildCompletionTransactionResult =
  | { ok: true; transaction: ParsedTransaction }
  | { ok: false; message: string }

const FIELD_PROMPTS: Record<ConfirmationField, string> = {
  amount: 'Não entendi o valor. Quanto foi?',
  intent: 'Foi um gasto, uma entrada ou você quer saber se pode comprar?',
  context: 'Em qual pote isso entra?',
}

const CANONICAL_FIELD_ORDER: readonly ConfirmationField[] = ['amount', 'intent', 'context']

const DEFAULT_CONFIRMATION_MESSAGE = 'Preciso que você confirme os dados antes de continuar.'
const DEFAULT_SAVE_ERROR_MESSAGE = 'Não foi possível salvar este registro agora. Tente novamente.'
export const RATE_LIMITED_VOICE_MESSAGE =
  'Muitos registros seguidos. Espere um minuto ou complete os campos abaixo.'

/**
 * Generates safe, user-facing confirmation prompts strictly from known field keys,
 * never echoing raw server messages.
 */
export function formatConfirmationMessage(fields: readonly ConfirmationField[]): string {
  const unique = new Set(fields)
  const ordered = CANONICAL_FIELD_ORDER.filter((field) => unique.has(field))
  if (ordered.length === 0) return DEFAULT_CONFIRMATION_MESSAGE
  return ordered.map((field) => FIELD_PROMPTS[field]).join(' ')
}

function getFailureCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' ? code : null
}

export function classifyVoiceFailure(error: unknown): {
  reason: VoiceCompletionFailureReason
  message: string
  fields: ConfirmationField[]
} {
  if (error instanceof TransactionInterpretationError && error.code === 'confirmation_required') {
    return {
      reason: 'confirmation_required',
      message: formatConfirmationMessage(error.confirmationFields),
      fields: [...error.confirmationFields],
    }
  }

  const code = getFailureCode(error)
  if (code === 'rate_limited') {
    return {
      reason: 'service_unavailable',
      message: RATE_LIMITED_VOICE_MESSAGE,
      fields: [],
    }
  }
  if (code === 'edge_function_not_configured') {
    return {
      reason: 'service_unavailable',
      message: 'Modo offline/demo sem IA configurada. Confira ou complete os dados abaixo para salvar.',
      fields: [],
    }
  }

  if (error instanceof Error && error.message.trim()) {
    return {
      reason: 'service_unavailable',
      message: `${error.message.trim()} Você pode ajustar os campos abaixo sem precisar regravar.`,
      fields: [],
    }
  }

  return {
    reason: 'invalid_input',
    message: 'Não consegui interpretar automaticamente. Confira os dados abaixo para salvar.',
    fields: [],
  }
}

function mapSignalsToOperation(
  intent: ReturnType<typeof inferTranscriptSignals>['intent'],
  type: ReturnType<typeof inferTranscriptSignals>['type'],
): VoiceOperationKind | null {
  if (intent === 'ask_purchase_decision') return 'decision'
  if (intent === 'impulse_quarantine') return 'quarantine'
  if (type === 'income' || intent === 'log_transaction') {
    return type === 'income' ? 'income' : 'expense'
  }
  return null
}

/**
 * Preserves what was spoken and pre-fills everything deterministic domain rules already
 * understood so the user only supplies what is missing or ambiguous.
 */
export function buildVoiceCompletionPlan(
  transcript: string,
  error: unknown,
): VoiceCompletionPlan {
  const trimmed = transcript.trim()
  const signals = inferTranscriptSignals(trimmed)
  const failure = classifyVoiceFailure(error)

  const inferredAmount =
    signals.amountCents !== undefined && signals.amountCents > 0n
      ? fromCents(signals.amountCents)
      : null

  const inferredOperation = mapSignalsToOperation(signals.intent, signals.type)
  const inferredCategory: BucketCategory | null =
    inferredOperation === 'income'
      ? 'extra_income'
      : signals.category ?? null

  const missingSet = new Set<ConfirmationField>(failure.fields)
  if (inferredAmount === null) missingSet.add('amount')
  if (inferredOperation === null) missingSet.add('intent')
  if (
    inferredOperation !== null
    && inferredOperation !== 'income'
    && inferredCategory === null
  ) {
    missingSet.add('context')
  }

  const missingFields = CANONICAL_FIELD_ORDER.filter((field) => missingSet.has(field))

  return {
    transcript: trimmed,
    reason: failure.reason,
    message: failure.reason === 'confirmation_required'
      ? formatConfirmationMessage(missingFields)
      : failure.message,
    missingFields,
    inferredAmount,
    inferredOperation,
    inferredCategory,
  }
}

export function resolveVisibleCompletionFields(
  plan: VoiceCompletionPlan,
  selectedOperation: VoiceOperationKind | null,
): VisibleCompletionFields {
  const missing = new Set(plan.missingFields)
  const effectiveOperation = selectedOperation ?? plan.inferredOperation

  const showAmount = missing.has('amount') || plan.inferredAmount === null
  const showOperation = missing.has('intent') || plan.inferredOperation === null

  const needsCategoryForExpense =
    effectiveOperation !== null
    && effectiveOperation !== 'income'
    && (missing.has('context') || plan.inferredCategory === null || plan.inferredCategory === 'extra_income')

  return {
    showAmount,
    showOperation,
    showCategory: needsCategoryForExpense,
  }
}

/**
 * Normalizes the amount input strictly using integer cents (`toCents` / `fromCents`).
 */
export function parseCompletionAmount(amountInput: string): number | null {
  const trimmed = amountInput.trim()
  if (!trimmed) return null

  const resolvedCents = resolveTranscriptAmount(trimmed)
  if (resolvedCents !== null && resolvedCents > 0n) {
    return fromCents(resolvedCents)
  }

  const normalized = trimmed.replace(/^r\$\s*/i, '').replace(/\s+/g, '')
  if (/^\d+(?:[.,]\d{1,2})?$/.test(normalized)) {
    const cents = toCents(normalized.replace(',', '.'))
    return cents > 0n ? fromCents(cents) : null
  }

  return null
}

export function buildParsedTransactionFromCompletion(input: {
  transcript: string
  amountInput: string
  plan: VoiceCompletionPlan
  selectedOperation: VoiceOperationKind | null
  selectedCategory: ExpenseBucketCategory | null
  idempotencyKey: string
}): BuildCompletionTransactionResult {
  const description = input.transcript.trim()
  if (!description || description.length > 120) {
    return {
      ok: false,
      message: 'Informe uma descrição entre 1 e 120 caracteres para continuar.',
    }
  }

  const normalizedInput = input.amountInput.trim()
  const amount = normalizedInput
    ? parseCompletionAmount(normalizedInput)
    : input.plan.inferredAmount

  if (amount === null || amount <= 0) {
    return {
      ok: false,
      message: FIELD_PROMPTS.amount,
    }
  }

  const operation = input.selectedOperation ?? input.plan.inferredOperation
  if (!operation) {
    return {
      ok: false,
      message: FIELD_PROMPTS.intent,
    }
  }

  const category: BucketCategory | null =
    operation === 'income'
      ? 'extra_income'
      : input.selectedCategory
        ?? (input.plan.inferredCategory && input.plan.inferredCategory !== 'extra_income'
          ? input.plan.inferredCategory
          : null)

  if (!category) {
    return {
      ok: false,
      message: FIELD_PROMPTS.context,
    }
  }

  const candidate = {
    intent:
      operation === 'quarantine'
        ? 'impulse_quarantine'
        : operation === 'decision'
          ? 'ask_purchase_decision'
          : 'log_transaction',
    type: operation === 'income' ? 'income' : 'expense',
    amount,
    description,
    category,
    is_impulse: operation === 'quarantine',
  } as const

  try {
    const validated = parseModelTransaction(JSON.stringify(candidate))
    return {
      ok: true,
      transaction: {
        ...validated,
        idempotencyKey: input.idempotencyKey,
      },
    }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error
        ? error.message
        : DEFAULT_CONFIRMATION_MESSAGE,
    }
  }
}

export function getVoiceConfirmationCopy(
  parsed: Pick<ParsedTransaction, 'intent' | 'type' | 'category' | 'is_impulse'>,
): VoiceConfirmationCopy {
  if (parsed.type === 'income' || parsed.category === 'extra_income') {
    return {
      heading: 'Confirmar entrada',
      confirmLabel: 'Salvar entrada',
      snackbarText: '✅ Entrada registrada!',
      quarantineCallout: null,
    }
  }

  if (parsed.intent === 'impulse_quarantine' || parsed.is_impulse) {
    return {
      heading: 'Confirmar quarentena',
      confirmLabel: 'Quarentena 48h',
      snackbarText: '🧺 Guardado na quarentena (48h)!',
      quarantineCallout:
        '🧺 Vai direto para a quarentena de 48h para você decidir com calma depois.',
    }
  }

  return {
    heading: 'Confirmar registro',
    confirmLabel: 'Salvar gasto',
    snackbarText: '✅ Gasto registrado!',
    quarantineCallout: null,
  }
}

export function canDismissVoiceModalOnBackdrop(phaseTag: string): boolean {
  return phaseTag !== 'listening' && phaseTag !== 'success'
}

export function canDismissVoiceModalOnEscape(phaseTag: string): boolean {
  return phaseTag !== 'success'
}

export function getTransactionSaveErrorMessage(result: {
  success: boolean
  error?: string
}): string | null {
  if (result.success) return null
  return result.error?.trim() || DEFAULT_SAVE_ERROR_MESSAGE
}
