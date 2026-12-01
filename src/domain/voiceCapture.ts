export const INITIAL_SILENCE_TIMEOUT_MS = 5_000
export const POST_SPEECH_SILENCE_DEBOUNCE_MS = 2_000

export type VoiceCaptureEndReason =
  | 'initial_silence'
  | 'silence_after_speech'
  | 'manual_stop'
  | 'engine_end'
  | 'error'

export interface VoiceCaptureEndInput {
  finalTranscript: string
  interimTranscript: string
  reason: VoiceCaptureEndReason
  errorCode?: string | null
}

export type VoiceCaptureOutcome =
  | { action: 'process_transcript'; transcript: string }
  | { action: 'show_error'; message: string }
  | { action: 'offer_manual_input'; message: string }

export interface AutoStartVoiceInput {
  isOnline: boolean
  isSupported: boolean
  allowAutoStart?: boolean
}

export interface VoiceShortcutResult {
  shouldOpenVoice: boolean
  cleanUrl: string
}

const NO_SPEECH_MESSAGE = 'Nenhum som detectado. Que tal tentar de novo?'

const MANUAL_FALLBACK_MESSAGES: Record<string, string> = {
  'not-allowed':
    'O microfone está bloqueado nas permissões. Libere o acesso ou digite seu gasto abaixo.',
  'service-not-allowed':
    'O reconhecimento de voz não foi liberado neste modo de uso. Você pode digitar seu gasto abaixo.',
  'audio-capture':
    'Microfone não encontrado ou em uso por outro app. Você pode digitar seu gasto abaixo.',
  'language-not-supported':
    'O idioma pt-BR não está disponível para voz neste navegador. Digite seu gasto abaixo.',
  'not-supported':
    'Reconhecimento de voz não é suportado neste navegador. Digite seu gasto abaixo rapidinho!',
  network:
    'Falha de conexão no serviço de voz. Você pode tentar de novo ou digitar seu gasto abaixo.',
}

/** Determines whether voice capture may auto-start on modal open. */
export function shouldAutoStartVoice({
  isOnline,
  isSupported,
  allowAutoStart = true,
}: AutoStartVoiceInput): boolean {
  return isOnline && isSupported && allowAutoStart
}

/**
 * Inspects URL query parameters for the PWA shortcut `/?action=voice` and returns
 * a cleaned URL without `action=voice` while preserving other parameters/hash.
 */
export function consumeVoiceShortcutUrl(
  search: string,
  pathname = '/',
  hash = '',
): VoiceShortcutResult {
  const params = new URLSearchParams(search)
  if (params.get('action') !== 'voice') {
    return {
      shouldOpenVoice: false,
      cleanUrl: `${pathname}${search}${hash}`,
    }
  }

  params.delete('action')
  const nextQuery = params.toString()
  return {
    shouldOpenVoice: true,
    cleanUrl: `${pathname}${nextQuery ? `?${nextQuery}` : ''}${hash}`,
  }
}

/**
 * Merges committed final speech with any trailing interim chunk while avoiding
 * prefix/suffix duplication seen in WebKit/Safari continuous recognition.
 */
export function mergeVoiceTranscripts(
  finalTranscript: string,
  interimTranscript: string,
): string {
  const finalClean = finalTranscript.trim()
  const interimClean = interimTranscript.trim()

  if (!finalClean) return interimClean
  if (!interimClean) return finalClean

  const finalLower = finalClean.toLocaleLowerCase('pt-BR')
  const interimLower = interimClean.toLocaleLowerCase('pt-BR')

  if (interimLower === finalLower || finalLower.endsWith(interimLower)) {
    return finalClean
  }
  if (interimLower.startsWith(finalLower)) {
    return interimClean
  }

  return `${finalClean} ${interimClean}`
}

/**
 * Pure state-transition decision for when a voice recognition session ends.
 * Every end path resolves explicitly so the UI never remains stuck listening.
 */
export function resolveVoiceCaptureEnd({
  finalTranscript,
  interimTranscript,
  reason,
  errorCode,
}: VoiceCaptureEndInput): VoiceCaptureOutcome {
  const transcript = mergeVoiceTranscripts(finalTranscript, interimTranscript)

  if (reason === 'initial_silence') {
    return { action: 'show_error', message: NO_SPEECH_MESSAGE }
  }

  if (reason === 'error') {
    if (errorCode === 'no-speech') {
      return transcript
        ? { action: 'process_transcript', transcript }
        : { action: 'show_error', message: NO_SPEECH_MESSAGE }
    }

    const manualMessage = errorCode ? MANUAL_FALLBACK_MESSAGES[errorCode] : undefined
    if (manualMessage) {
      return { action: 'offer_manual_input', message: manualMessage }
    }

    if (errorCode === 'start-failed') {
      return {
        action: 'show_error',
        message: 'Não foi possível iniciar o microfone. Tente novamente ou digite o gasto.',
      }
    }

    return {
      action: 'show_error',
      message: 'Não foi possível concluir a gravação. Tente novamente ou digite o gasto.',
    }
  }

  if (transcript) {
    return { action: 'process_transcript', transcript }
  }

  return {
    action: 'show_error',
    message: 'Não consegui ouvir nada. Tente falar novamente ou digite o gasto.',
  }
}
