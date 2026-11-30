const FALLBACK_RANDOM_RADIX = 36

/** Creates one key per user intent. Reuse the same key for every retry. */
export function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  return [
    'cmd',
    Date.now().toString(FALLBACK_RANDOM_RADIX),
    Math.random().toString(FALLBACK_RANDOM_RADIX).slice(2),
  ].join('_')
}
