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
    console.info(JSON.stringify({
      requestId,
      operation,
      result: outcome.result,
      durationMs: Math.max(0, Math.round(now() - startedAt)),
      errorCode: outcome.errorCode,
    } satisfies StructuredOperationLog))
    return value
  } catch (error) {
    const errorCode = typeof error === 'object'
      && error !== null
      && 'code' in error
      && typeof error.code === 'string'
      ? error.code
      : 'unhandled_error'
    console.info(JSON.stringify({
      requestId,
      operation,
      result: 'error',
      durationMs: Math.max(0, Math.round(now() - startedAt)),
      errorCode,
    } satisfies StructuredOperationLog))
    throw error
  }
}
