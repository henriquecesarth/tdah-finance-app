import {
  parseModelTransaction,
  TransactionInterpretationError,
  validateTransactionContext,
  type ConfirmationField,
  type InterpretationErrorCode,
} from '../domain/transactionInterpretation.ts'
import {
  formatConfirmationMessage,
  RATE_LIMITED_VOICE_MESSAGE,
} from '../domain/voiceConfirmation.ts'
import type { ParsedTransaction } from '../types/finance.ts'

export type AIServiceErrorCode =
  | 'edge_function_not_configured'
  | 'edge_function_unavailable'
  | 'provider_not_configured'
  | 'provider_unavailable'
  | 'rate_limited'
  | 'invalid_request'
  | 'invalid_edge_response'

export class AIServiceError extends Error {
  readonly code: AIServiceErrorCode

  constructor(
    message: string,
    code: AIServiceErrorCode,
  ) {
    super(message)
    this.name = 'AIServiceError'
    this.code = code
  }
}

export type EdgeFunctionResult = {
  data: unknown
  error: unknown
}

export type EdgeFunctionInvoker = (
  functionName: 'parse-transaction',
  options: { body: { text: string } },
) => Promise<EdgeFunctionResult>

type EdgeErrorDetail = {
  code?: unknown
  fields?: unknown
}

const validationMessages: Record<InterpretationErrorCode, string> = {
  confirmation_required: 'Preciso que você confirme os dados antes de continuar.',
  invalid_model_response: 'A IA retornou uma resposta inválida. Tente falar novamente.',
  invalid_domain_response: 'A interpretação não corresponde a uma operação permitida.',
}

function readErrorDetail(payload: unknown): EdgeErrorDetail | null {
  if (typeof payload !== 'object' || payload === null) return null
  const error = (payload as { error?: unknown }).error
  return typeof error === 'object' && error !== null
    ? error as EdgeErrorDetail
    : null
}

function confirmationFields(value: unknown): ConfirmationField[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (field): field is ConfirmationField =>
      field === 'amount' || field === 'intent' || field === 'context',
  )
}

function safeErrorFromPayload(payload: unknown): Error | null {
  const detail = readErrorDetail(payload)
  if (!detail || typeof detail.code !== 'string') return null

  if (
    detail.code === 'confirmation_required'
    || detail.code === 'invalid_model_response'
    || detail.code === 'invalid_domain_response'
  ) {
    const fields = confirmationFields(detail.fields)
    const message = detail.code === 'confirmation_required'
      ? formatConfirmationMessage(fields)
      : validationMessages[detail.code]

    return new TransactionInterpretationError(
      message,
      detail.code,
      fields,
    )
  }

  switch (detail.code) {
    case 'provider_not_configured':
      return new AIServiceError(
        'A interpretação por IA não está configurada. Tente novamente mais tarde.',
        'provider_not_configured',
      )
    case 'provider_unavailable':
      return new AIServiceError(
        'A interpretação por IA está indisponível agora. Tente novamente.',
        'provider_unavailable',
      )
    case 'rate_limited':
      return new AIServiceError(
        RATE_LIMITED_VOICE_MESSAGE,
        'rate_limited',
      )
    case 'invalid_request':
    case 'method_not_allowed':
      return new AIServiceError(
        'Não consegui enviar a frase para interpretação. Tente novamente.',
        'invalid_request',
      )
    case 'internal_error':
      return new AIServiceError(
        'A interpretação por IA encontrou um erro. Tente novamente.',
        'edge_function_unavailable',
      )
    default:
      return null
  }
}

async function readFunctionErrorPayload(error: unknown): Promise<unknown> {
  if (typeof error !== 'object' || error === null) return null
  const context = (error as { context?: unknown }).context
  if (
    typeof context !== 'object'
    || context === null
    || typeof (context as { json?: unknown }).json !== 'function'
  ) {
    return null
  }

  try {
    return await (context as { json: () => Promise<unknown> }).json()
  } catch {
    return null
  }
}

export async function parseTransactionViaEdgeFunction(
  text: string,
  invoke: EdgeFunctionInvoker | null,
): Promise<ParsedTransaction> {
  if (!invoke) {
    throw new AIServiceError(
      'A interpretação por IA precisa da conexão segura com o Supabase.',
      'edge_function_not_configured',
    )
  }

  let result: EdgeFunctionResult
  try {
    result = await invoke('parse-transaction', { body: { text } })
  } catch {
    throw new AIServiceError(
      'Não consegui acessar a interpretação por IA agora. Tente novamente.',
      'edge_function_unavailable',
    )
  }

  const dataError = safeErrorFromPayload(result.data)
  if (dataError) throw dataError

  if (result.error) {
    const edgeError = safeErrorFromPayload(
      await readFunctionErrorPayload(result.error),
    )
    if (edgeError) throw edgeError
    throw new AIServiceError(
      'Não consegui acessar a interpretação por IA agora. Tente novamente.',
      'edge_function_unavailable',
    )
  }

  if (result.data === null || result.data === undefined) {
    throw new AIServiceError(
      'A interpretação por IA retornou uma resposta inválida. Tente novamente.',
      'invalid_edge_response',
    )
  }

  try {
    return validateTransactionContext(
      text,
      parseModelTransaction(JSON.stringify(result.data)),
    )
  } catch (error) {
    if (error instanceof TransactionInterpretationError) {
      if (error.code === 'confirmation_required') {
        throw new TransactionInterpretationError(
          formatConfirmationMessage(error.confirmationFields),
          'confirmation_required',
          error.confirmationFields,
        )
      }
      throw error
    }
    throw new AIServiceError(
      'A interpretação por IA retornou uma resposta inválida. Tente novamente.',
      'invalid_edge_response',
    )
  }
}
