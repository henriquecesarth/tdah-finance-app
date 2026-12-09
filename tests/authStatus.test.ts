import assert from 'node:assert/strict'
import test from 'node:test'

import {
  classifyAuthError,
  DEFAULT_GOOGLE_AUTH_ERROR_MESSAGE,
  DEFAULT_MAGIC_LINK_ERROR_MESSAGE,
  getFriendlyAuthErrorMessage,
  SUPABASE_NOT_CONFIGURED_AUTH_MESSAGE,
  SUPABASE_RATE_LIMITED_AUTH_MESSAGE,
  SUPABASE_UNAVAILABLE_AUTH_MESSAGE,
} from '../src/domain/authStatus.ts'

test('classifica erros 5xx/526, AuthRetryableFetchError e falhas de rede como service_unavailable', () => {
  const cases: unknown[] = [
    { status: 526, message: 'Invalid SSL certificate' },
    { status: 502, message: 'Bad Gateway' },
    { status: 503, message: 'Service Unavailable' },
    { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' },
    new TypeError('Failed to fetch'),
    new Error('NetworkError when attempting to fetch resource.'),
    new Error('Load failed'),
    new Error('Request timed out'),
  ]

  for (const err of cases) {
    assert.equal(classifyAuthError(err), 'service_unavailable')
    assert.equal(
      getFriendlyAuthErrorMessage(err, 'magic_link'),
      SUPABASE_UNAVAILABLE_AUTH_MESSAGE,
    )
    assert.equal(
      getFriendlyAuthErrorMessage(err, 'google'),
      SUPABASE_UNAVAILABLE_AUTH_MESSAGE,
    )
  }
})

test('classifica erros 429 e over_email_send_rate_limit como rate_limited', () => {
  const cases: unknown[] = [
    { status: 429, message: 'Too many requests' },
    { status: 400, code: 'over_email_send_rate_limit', message: 'For security purposes...' },
    { message: 'Email rate limit exceeded' },
  ]

  for (const err of cases) {
    assert.equal(classifyAuthError(err), 'rate_limited')
    assert.equal(
      getFriendlyAuthErrorMessage(err, 'magic_link'),
      SUPABASE_RATE_LIMITED_AUTH_MESSAGE,
    )
    assert.equal(
      getFriendlyAuthErrorMessage(err, 'google'),
      SUPABASE_RATE_LIMITED_AUTH_MESSAGE,
    )
  }
})

test('retorna fallback controlado para erros genéricos sem vazar segredos ou texto remoto', () => {
  const rawMagicErr = {
    status: 400,
    message: 'Bearer sb_secret_leaked_token gsk_12345 user@example.com raw server error',
  }
  const rawGoogleErr = {
    status: 401,
    message: 'Unsupported provider: raw internal detail',
  }

  assert.equal(classifyAuthError(rawMagicErr), 'auth_rejected')
  assert.equal(classifyAuthError(rawGoogleErr), 'auth_rejected')

  const magicMsg = getFriendlyAuthErrorMessage(rawMagicErr, 'magic_link')
  const googleMsg = getFriendlyAuthErrorMessage(rawGoogleErr, 'google')

  assert.equal(magicMsg, DEFAULT_MAGIC_LINK_ERROR_MESSAGE)
  assert.equal(googleMsg, DEFAULT_GOOGLE_AUTH_ERROR_MESSAGE)
  assert.doesNotMatch(magicMsg, /sb_secret|gsk_|bearer|user@example\.com|raw server/i)
  assert.doesNotMatch(googleMsg, /raw internal detail|Unsupported provider/i)
})

test('expõe mensagem clara quando o Supabase não está configurado (.env ausente)', () => {
  assert.match(SUPABASE_NOT_CONFIGURED_AUTH_MESSAGE, /\.env/i)
  assert.match(SUPABASE_NOT_CONFIGURED_AUTH_MESSAGE, /demonstrativo/i)
})
