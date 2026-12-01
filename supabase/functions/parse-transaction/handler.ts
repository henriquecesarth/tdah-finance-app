import {
  interpretModelResponse,
  TRANSACTION_SYSTEM_PROMPT,
  TransactionInterpretationError,
} from '../../../src/domain/transactionInterpretation.ts'

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions'
export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b'
export const GROQ_MODEL =
  (typeof Deno !== 'undefined' ? Deno.env.get('GROQ_MODEL') : undefined)?.trim()
  || DEFAULT_GROQ_MODEL
export const GROQ_REASONING_EFFORT = 'low'
export const GROQ_MAX_TOKENS = 1024
export const GROQ_TIMEOUT_MS = 12_000

const SAFE_PROVIDER_CODE_PATTERN = /^[a-z0-9_.:-]{1,64}$/i
const FORBIDDEN_SECRET_PATTERN = /gsk_|bearer|authorization/i
const RATE_LIMITED_MESSAGE =
  'Muitos registros seguidos. Espere um minuto ou complete os campos abaixo.'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const jsonHeaders = { ...corsHeaders, 'Content-Type': 'application/json' }

type HandlerDependencies = {
  fetchGroq?: typeof fetch
  getApiKey?: () => string | undefined
  getModel?: () => string | undefined
  timeoutMs?: number
}

type ErrorBody = {
  error: {
    code: string
    message: string
    confirmation_required: boolean
    fields: readonly string[]
  }
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders })
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  fields: readonly string[] = [],
): Response {
  const body: ErrorBody = {
    error: {
      code,
      message,
      confirmation_required: code === 'confirmation_required',
      fields,
    },
  }
  return jsonResponse(body, status)
}

function interpretationErrorResponse(error: TransactionInterpretationError): Response {
  const status = error.confirmationRequired ? 422 : 502
  return errorResponse(status, error.code, error.message, error.confirmationFields)
}

async function readSafeGroqErrorCode(response: Response): Promise<string | null> {
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    return null
  }
  if (typeof payload !== 'object' || payload === null) return null
  const errorObj = (payload as { error?: unknown }).error
  if (typeof errorObj !== 'object' || errorObj === null) return null
  const rawCode = (errorObj as { code?: unknown }).code
  if (typeof rawCode !== 'string') return null
  const trimmed = rawCode.trim()
  if (!SAFE_PROVIDER_CODE_PATTERN.test(trimmed) || FORBIDDEN_SECRET_PATTERN.test(trimmed)) {
    return null
  }
  return trimmed
}

export function createParseTransactionHandler(
  dependencies: HandlerDependencies = {},
): (request: Request) => Promise<Response> {
  const fetchGroq = dependencies.fetchGroq ?? fetch
  const getApiKey = dependencies.getApiKey ?? (() => Deno.env.get('GROQ_API_KEY'))
  const getModel = dependencies.getModel ?? (
    () => (typeof Deno !== 'undefined' ? Deno.env.get('GROQ_MODEL') : undefined)?.trim() || GROQ_MODEL
  )
  const timeoutMs = dependencies.timeoutMs ?? GROQ_TIMEOUT_MS

  return async (request: Request): Promise<Response> => {
    if (request.method === 'OPTIONS') {
      return new Response('ok', { headers: corsHeaders })
    }
    if (request.method !== 'POST') {
      return errorResponse(405, 'method_not_allowed', 'Use POST para interpretar uma frase.')
    }

    let payload: unknown
    try {
      payload = await request.json()
    } catch {
      return errorResponse(400, 'invalid_request', 'Envie um corpo JSON válido com o campo "text".')
    }

    const text = typeof payload === 'object' && payload !== null
      ? (payload as Record<string, unknown>).text
      : undefined
    if (typeof text !== 'string' || !text.trim()) {
      return errorResponse(400, 'invalid_request', 'O campo "text" é obrigatório.')
    }
    if (text.trim().length > 500) {
      return errorResponse(400, 'invalid_request', 'O campo "text" deve ter no máximo 500 caracteres.')
    }

    const apiKey = getApiKey()
    if (!apiKey) {
      return errorResponse(500, 'provider_not_configured', 'O serviço de interpretação não está configurado.')
    }

    const model = getModel()?.trim() || DEFAULT_GROQ_MODEL

    let groqResponse: Response
    try {
      groqResponse = await fetchGroq(GROQ_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
        },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          model,
          response_format: { type: 'json_object' },
          reasoning_effort: GROQ_REASONING_EFFORT,
          temperature: 0,
          max_tokens: GROQ_MAX_TOKENS,
          messages: [
            { role: 'system', content: TRANSACTION_SYSTEM_PROMPT },
            { role: 'user', content: text.trim() },
          ],
        }),
      })
    } catch {
      return errorResponse(
        502,
        'provider_unavailable',
        'Não consegui acessar a interpretação agora. Tente novamente.',
      )
    }

    if (!groqResponse.ok) {
      const errorCode = await readSafeGroqErrorCode(groqResponse)
      console.error(JSON.stringify({
        scope: 'parse-transaction',
        status: groqResponse.status,
        errorCode,
      }))

      if (groqResponse.status === 429) {
        return errorResponse(
          429,
          'rate_limited',
          RATE_LIMITED_MESSAGE,
        )
      }

      return errorResponse(
        502,
        'provider_unavailable',
        'O serviço de interpretação não respondeu corretamente. Tente novamente.',
      )
    }

    let providerPayload: unknown
    try {
      providerPayload = await groqResponse.json()
    } catch {
      return errorResponse(
        502,
        'invalid_model_response',
        'A IA retornou uma resposta inválida. Tente falar novamente.',
      )
    }

    const rawContent =
      typeof providerPayload === 'object'
      && providerPayload !== null
      && Array.isArray((providerPayload as { choices?: unknown }).choices)
      ? (
          providerPayload as {
            choices: Array<{ message?: { content?: unknown } }>
          }
        ).choices[0]?.message?.content
      : undefined

    if (typeof rawContent !== 'string') {
      return errorResponse(
        502,
        'invalid_model_response',
        'A IA não retornou o JSON esperado. Tente falar novamente.',
      )
    }

    try {
      const interpreted = interpretModelResponse(text.trim(), rawContent)
      return jsonResponse(interpreted, 200)
    } catch (error) {
      if (error instanceof TransactionInterpretationError) {
        return interpretationErrorResponse(error)
      }
      return errorResponse(500, 'internal_error', 'Erro interno ao validar a interpretação.')
    }
  }
}
