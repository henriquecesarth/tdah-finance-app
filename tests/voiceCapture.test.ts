import assert from 'node:assert/strict'
import test from 'node:test'

import {
  consumeVoiceShortcutUrl,
  INITIAL_SILENCE_TIMEOUT_MS,
  mergeVoiceTranscripts,
  POST_SPEECH_SILENCE_DEBOUNCE_MS,
  resolveVoiceCaptureEnd,
  shouldAutoStartVoice,
} from '../src/domain/voiceCapture.ts'

test('define constantes determinísticas de silêncio inicial e debounce pós-fala', () => {
  assert.equal(INITIAL_SILENCE_TIMEOUT_MS, 5_000)
  assert.equal(POST_SPEECH_SILENCE_DEBOUNCE_MS, 2_000)
})

test('processa transcript final preenchido em silence_after_speech, manual_stop e engine_end', () => {
  for (const reason of ['silence_after_speech', 'manual_stop', 'engine_end'] as const) {
    assert.deepEqual(
      resolveVoiceCaptureEnd({
        finalTranscript: 'Gastei 50 reais no mercado',
        interimTranscript: '',
        reason,
      }),
      {
        action: 'process_transcript',
        transcript: 'Gastei 50 reais no mercado',
      },
    )
  }
})

test('usa interimTranscript como fallback quando o transcript final vier vazio', () => {
  for (const reason of ['manual_stop', 'silence_after_speech', 'engine_end'] as const) {
    assert.deepEqual(
      resolveVoiceCaptureEnd({
        finalTranscript: '   ',
        interimTranscript: 'Café 12 reais',
        reason,
      }),
      {
        action: 'process_transcript',
        transcript: 'Café 12 reais',
      },
    )
  }
})

test('mergeVoiceTranscripts preserva cauda parcial e evita duplicação do Safari', () => {
  assert.equal(
    mergeVoiceTranscripts('Gastei 50 reais', 'no mercado'),
    'Gastei 50 reais no mercado',
  )
  assert.equal(
    mergeVoiceTranscripts('Gastei 50', 'Gastei 50 no mercado'),
    'Gastei 50 no mercado',
  )
  assert.equal(
    mergeVoiceTranscripts('Gastei 50', '50'),
    'Gastei 50',
  )
  assert.equal(
    mergeVoiceTranscripts('  Gastei 50  ', '   '),
    'Gastei 50',
  )
})

test('silêncio inicial de 5s ou no-speech sem texto retorna erro amigável', () => {
  assert.deepEqual(
    resolveVoiceCaptureEnd({
      finalTranscript: '',
      interimTranscript: '',
      reason: 'initial_silence',
    }),
    {
      action: 'show_error',
      message: 'Nenhum som detectado. Que tal tentar de novo?',
    },
  )

  assert.deepEqual(
    resolveVoiceCaptureEnd({
      finalTranscript: '',
      interimTranscript: '',
      reason: 'error',
      errorCode: 'no-speech',
    }),
    {
      action: 'show_error',
      message: 'Nenhum som detectado. Que tal tentar de novo?',
    },
  )
})

test('no-speech após fala já capturada em modo contínuo preserva e processa o texto', () => {
  assert.deepEqual(
    resolveVoiceCaptureEnd({
      finalTranscript: 'Almoço 35 reais',
      interimTranscript: '',
      reason: 'error',
      errorCode: 'no-speech',
    }),
    {
      action: 'process_transcript',
      transcript: 'Almoço 35 reais',
    },
  )

  assert.deepEqual(
    resolveVoiceCaptureEnd({
      finalTranscript: '',
      interimTranscript: 'Almoço 35 reais',
      reason: 'error',
      errorCode: 'no-speech',
    }),
    {
      action: 'process_transcript',
      transcript: 'Almoço 35 reais',
    },
  )
})

test('parada manual ou engine_end sem texto retorna show_error e nunca deixa preso em ouvindo', () => {
  for (const reason of ['manual_stop', 'engine_end'] as const) {
    const result = resolveVoiceCaptureEnd({
      finalTranscript: '',
      interimTranscript: '   ',
      reason,
    })
    assert.equal(result.action, 'show_error')
    assert.ok(result.message.length > 0)
  }
})

test('erros de permissão, hardware, idioma, suporte e rede oferecem digitação manual', () => {
  const errorCodes = [
    'not-allowed',
    'service-not-allowed',
    'audio-capture',
    'language-not-supported',
    'not-supported',
    'network',
  ] as const

  for (const errorCode of errorCodes) {
    const result = resolveVoiceCaptureEnd({
      finalTranscript: '',
      interimTranscript: '',
      reason: 'error',
      errorCode,
    })
    assert.equal(result.action, 'offer_manual_input', errorCode)
    assert.ok(result.message.length > 0, errorCode)
  }
})

test('start-failed e erro desconhecido retornam show_error amigável sem vazar código técnico', () => {
  const startFailed = resolveVoiceCaptureEnd({
    finalTranscript: '',
    interimTranscript: '',
    reason: 'error',
    errorCode: 'start-failed',
  })
  assert.equal(startFailed.action, 'show_error')
  assert.equal(startFailed.message.includes('start-failed'), false)

  const unknown = resolveVoiceCaptureEnd({
    finalTranscript: '',
    interimTranscript: '',
    reason: 'error',
    errorCode: 'internal-webkit-42',
  })
  assert.equal(unknown.action, 'show_error')
  assert.equal(unknown.message.includes('internal-webkit-42'), false)
})

test('shouldAutoStartVoice só autoriza quando online e com suporte à Web Speech API', () => {
  assert.equal(shouldAutoStartVoice({ isOnline: true, isSupported: true }), true)
  assert.equal(shouldAutoStartVoice({ isOnline: true, isSupported: true, allowAutoStart: true }), true)
  assert.equal(shouldAutoStartVoice({ isOnline: true, isSupported: true, allowAutoStart: false }), false)
  assert.equal(shouldAutoStartVoice({ isOnline: false, isSupported: true }), false)
  assert.equal(shouldAutoStartVoice({ isOnline: true, isSupported: false }), false)
  assert.equal(shouldAutoStartVoice({ isOnline: false, isSupported: false }), false)
})

test('consumeVoiceShortcutUrl identifica ?action=voice e preserva outros parâmetros', () => {
  assert.deepEqual(consumeVoiceShortcutUrl('?action=voice', '/', ''), {
    shouldOpenVoice: true,
    cleanUrl: '/',
  })
  assert.deepEqual(consumeVoiceShortcutUrl('?action=voice&utm_source=pwa', '/', '#home'), {
    shouldOpenVoice: true,
    cleanUrl: '/?utm_source=pwa#home',
  })
  assert.deepEqual(consumeVoiceShortcutUrl('?action=other', '/', ''), {
    shouldOpenVoice: false,
    cleanUrl: '/?action=other',
  })
  assert.deepEqual(consumeVoiceShortcutUrl('', '/', ''), {
    shouldOpenVoice: false,
    cleanUrl: '/',
  })
})
