export type AuthProviderKind = 'magic_link' | 'google' | 'session'

export type AuthFailureReason =
  | 'not_configured'
  | 'service_unavailable'
  | 'rate_limited'
  | 'auth_rejected'

export const SUPABASE_NOT_CONFIGURED_AUTH_MESSAGE =
  'A conexão com a nuvem não está configurada neste ambiente (.env ausente). Use o modo demonstrativo abaixo para continuar localmente. 🌿'

export const SUPABASE_UNAVAILABLE_AUTH_MESSAGE =
  'O servidor de acesso está acordando ou temporariamente indisponível. Aguarde alguns instantes e tente novamente, ou use o modo demonstrativo. 🌿'

export const SUPABASE_RATE_LIMITED_AUTH_MESSAGE =
  'Muitas tentativas seguidas. Aguarde um minutinho antes de pedir um novo acesso. 🌿'

export const DEFAULT_MAGIC_LINK_ERROR_MESSAGE =
  'Não foi possível enviar o link de acesso agora. Confira o e-mail digitado ou tente novamente em instantes.'

export const DEFAULT_GOOGLE_AUTH_ERROR_MESSAGE =
  'Não foi possível conectar com o Google no momento. Tente novamente em instantes ou entre com seu e-mail. 🌿'

const RATE_LIMIT_PATTERN = /rate[_ -]?limit|over_email_send_rate_limit|too many requests/i
const SERVICE_UNAVAILABLE_PATTERN =
  /failed to fetch|networkerror|load failed|network request failed|fetch failed|timeout|timed out|526|ssl|bad gateway|service unavailable/i

function readStringField(error: unknown, key: 'name' | 'code' | 'message'): string {
  if (typeof error === 'string') {
    return key === 'message' ? error : ''
  }
  if (typeof error !== 'object' || error === null) {
    return ''
  }
  const value = (error as Record<string, unknown>)[key]
  return typeof value === 'string' ? value : ''
}

function readNumericStatus(error: unknown): number | null {
  if (typeof error !== 'object' || error === null) {
    return null
  }
  const status = (error as { status?: unknown }).status
  return typeof status === 'number' && Number.isFinite(status) ? status : null
}

export function classifyAuthError(error: unknown): AuthFailureReason {
  const status = readNumericStatus(error)
  const name = readStringField(error, 'name')
  const code = readStringField(error, 'code')
  const message = readStringField(error, 'message')

  if (
    status === 429
    || RATE_LIMIT_PATTERN.test(code)
    || RATE_LIMIT_PATTERN.test(message)
  ) {
    return 'rate_limited'
  }

  if (
    (status !== null && status >= 500)
    || name === 'AuthRetryableFetchError'
    || SERVICE_UNAVAILABLE_PATTERN.test(message)
  ) {
    return 'service_unavailable'
  }

  return 'auth_rejected'
}

export function getFriendlyAuthErrorMessage(
  error: unknown,
  provider: AuthProviderKind,
): string {
  const reason = classifyAuthError(error)

  if (reason === 'rate_limited') {
    return SUPABASE_RATE_LIMITED_AUTH_MESSAGE
  }

  if (reason === 'service_unavailable') {
    return SUPABASE_UNAVAILABLE_AUTH_MESSAGE
  }

  return provider === 'google'
    ? DEFAULT_GOOGLE_AUTH_ERROR_MESSAGE
    : DEFAULT_MAGIC_LINK_ERROR_MESSAGE
}
