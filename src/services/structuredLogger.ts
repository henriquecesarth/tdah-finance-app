export type StructuredOperationResult = 'success' | 'error' | 'queued'

export interface StructuredOperationLog {
  requestId: string
  operation: string
  result: StructuredOperationResult
  durationMs: number
  errorCode: string | null
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

export function emitStructuredOperationLog(entry: StructuredOperationLog): void {
  console.info(JSON.stringify({
    requestId: entry.requestId,
    operation: entry.operation,
    result: entry.result,
    durationMs: Math.max(0, Math.round(entry.durationMs)),
    errorCode: entry.errorCode,
  } satisfies StructuredOperationLog))
}

export function isVoiceDebugEnabled(options?: {
  isDev?: boolean
  search?: string
}): boolean {
  const isDev =
    options?.isDev
    ?? Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV)
  if (isDev) return true

  const search =
    options?.search
    ?? (typeof window !== 'undefined' ? window.location.search : '')
  return new URLSearchParams(search).get('debugVoice') === '1'
}

export async function withStructuredOperationLog<T>(
  requestId: string,
  operation: string,
  action: () => Promise<T>,
  classify: (value: T) => Pick<StructuredOperationLog, 'result' | 'errorCode'>,
): Promise<T> {
  const startedAt = now()
  try {
    const value = await action()
    const outcome = classify(value)
    emitStructuredOperationLog({
      requestId,
      operation,
      result: outcome.result,
      durationMs: now() - startedAt,
      errorCode: outcome.errorCode,
    })
    return value
  } catch (error) {
    const errorCode = typeof error === 'object'
      && error !== null
      && 'code' in error
      && typeof error.code === 'string'
      ? error.code
      : 'unhandled_error'
    emitStructuredOperationLog({
      requestId,
      operation,
      result: 'error',
      durationMs: now() - startedAt,
      errorCode,
    })
    throw error
  }
}
