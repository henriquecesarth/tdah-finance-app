import {
  INITIAL_SILENCE_TIMEOUT_MS,
  POST_SPEECH_SILENCE_DEBOUNCE_MS,
  resolveVoiceCaptureEnd,
  type VoiceCaptureEndReason,
  type VoiceCaptureOutcome,
} from '../domain/voiceCapture.ts'
import {
  emitStructuredOperationLog,
  isVoiceDebugEnabled,
} from './structuredLogger.ts'

export const AUTO_STOP_WATCHDOG_MS = 800

export interface SpeechRecognitionAlternativeLike {
  readonly transcript: string
  readonly confidence: number
}

export interface SpeechRecognitionResultLike {
  readonly isFinal: boolean
  readonly length: number
  item(index: number): SpeechRecognitionAlternativeLike
  [index: number]: SpeechRecognitionAlternativeLike
}

export interface SpeechRecognitionResultListLike {
  readonly length: number
  item(index: number): SpeechRecognitionResultLike
  [index: number]: SpeechRecognitionResultLike
}

export interface SpeechRecognitionEventLike {
  readonly resultIndex: number
  readonly results: SpeechRecognitionResultListLike
}

export interface SpeechRecognitionErrorEventLike {
  readonly error: string
  readonly message: string
}

export interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  start(): void
  stop(): void
  abort(): void
  onstart: ((ev?: unknown) => void) | null
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null
  onend: ((ev?: unknown) => void) | null
}

export interface TimerScheduler {
  nowMs: () => number
  setTimer: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimer: (handle: ReturnType<typeof setTimeout>) => void
}

export interface VoiceRecorderSnapshot {
  isListening: boolean
  isPermissionDenied: boolean
  transcript: string
  interimTranscript: string
  error: string | null
}

export interface VoiceSessionControllerDeps {
  isSupported: () => boolean
  createRecognition: () => SpeechRecognitionLike | null
  scheduler?: TimerScheduler
  debugEnabled?: () => boolean
  onStateChange?: (snapshot: VoiceRecorderSnapshot) => void
  onCaptureEnd?: (outcome: VoiceCaptureOutcome) => void
}

export interface VoiceSessionController {
  start: () => void
  stop: () => VoiceCaptureOutcome | null
  reset: () => void
  dispose: () => void
  getSnapshot: () => VoiceRecorderSnapshot
}

type SessionStatus = 'idle' | 'active' | 'stopped'

const defaultScheduler: TimerScheduler = {
  nowMs: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  setTimer: (callback, ms) => setTimeout(callback, ms),
  clearTimer: (handle) => clearTimeout(handle),
}

function detachHandlers(recognition: SpeechRecognitionLike): void {
  recognition.onstart = null
  recognition.onresult = null
  recognition.onerror = null
  recognition.onend = null
}

function releaseNativeRecognition(recognition: SpeechRecognitionLike | null): void {
  if (!recognition) return
  detachHandlers(recognition)
  try {
    recognition.stop()
  } catch {
    // ignore stop failures while releasing native mic
  }
  try {
    recognition.abort()
  } catch {
    // ignore abort failures while releasing native mic
  }
}

/**
 * Imperative state & timer controller for Web Speech sessions.
 * Decouples session isolation and synchronous manual stop from React hooks
 * so Chrome/Safari/Android edge cases are deterministically unit-tested.
 */
export function createVoiceSessionController(
  deps: VoiceSessionControllerDeps,
): VoiceSessionController {
  const scheduler = deps.scheduler ?? defaultScheduler
  const debugEnabled = deps.debugEnabled ?? (() => isVoiceDebugEnabled())

  let status: SessionStatus = 'idle'
  let sessionSeq = 0
  let currentSessionId = 'voice-idle'
  let sessionStartedAt = 0
  let recognition: SpeechRecognitionLike | null = null

  let initialSilenceTimer: ReturnType<typeof setTimeout> | null = null
  let speechDebounceTimer: ReturnType<typeof setTimeout> | null = null
  let stopWatchdogTimer: ReturnType<typeof setTimeout> | null = null

  let endReason: VoiceCaptureEndReason = 'engine_end'
  let errorCode: string | null = null
  let snapshot: VoiceRecorderSnapshot = {
    isListening: false,
    isPermissionDenied: false,
    transcript: '',
    interimTranscript: '',
    error: null,
  }

  function emitSnapshot(next: Partial<VoiceRecorderSnapshot>): void {
    snapshot = { ...snapshot, ...next }
    deps.onStateChange?.(snapshot)
  }

  function debugLog(
    requestId: string,
    operation: string,
    result: 'success' | 'error' | 'queued',
    code: string | null = null,
  ): void {
    if (!debugEnabled()) return
    emitStructuredOperationLog({
      requestId,
      operation,
      result,
      durationMs: sessionStartedAt > 0 ? scheduler.nowMs() - sessionStartedAt : 0,
      errorCode: code,
    })
  }

  function clearTimers(): void {
    if (initialSilenceTimer !== null) {
      scheduler.clearTimer(initialSilenceTimer)
      initialSilenceTimer = null
    }
    if (speechDebounceTimer !== null) {
      scheduler.clearTimer(speechDebounceTimer)
      speechDebounceTimer = null
    }
    if (stopWatchdogTimer !== null) {
      scheduler.clearTimer(stopWatchdogTimer)
      stopWatchdogTimer = null
    }
  }

  function isSessionCurrent(sessionId: string): boolean {
    return status === 'active' && currentSessionId === sessionId
  }

  function completeSession(
    reasonOverride?: VoiceCaptureEndReason,
    codeOverride?: string | null,
  ): VoiceCaptureOutcome {
    const finalReason = reasonOverride ?? endReason
    const finalCode = codeOverride !== undefined ? codeOverride : errorCode
    const activeRecognition = recognition
    const finishedSessionId = currentSessionId

    status = 'stopped'
    recognition = null
    clearTimers()
    releaseNativeRecognition(activeRecognition)

    const outcome = resolveVoiceCaptureEnd({
      finalTranscript: snapshot.transcript,
      interimTranscript: snapshot.interimTranscript,
      reason: finalReason,
      errorCode: finalCode,
    })

    if (outcome.action === 'process_transcript') {
      emitSnapshot({
        isListening: false,
        transcript: outcome.transcript,
        interimTranscript: '',
        error: null,
      })
    } else {
      emitSnapshot({
        isListening: false,
        interimTranscript: '',
        error: outcome.message,
      })
    }

    debugLog(
      finishedSessionId,
      reasonOverride === 'manual_stop' ? 'voice.stop' : 'voice.finalize',
      outcome.action === 'process_transcript' ? 'success' : 'error',
      finalCode,
    )

    deps.onCaptureEnd?.(outcome)
    return outcome
  }

  function abortSilently(): void {
    clearTimers()
    const activeRecognition = recognition
    recognition = null
    status = 'idle'
    currentSessionId = 'voice-idle'
    releaseNativeRecognition(activeRecognition)
  }

  function armInitialSilenceTimer(sessionId: string): void {
    if (initialSilenceTimer !== null) {
      scheduler.clearTimer(initialSilenceTimer)
    }
    initialSilenceTimer = scheduler.setTimer(() => {
      if (!isSessionCurrent(sessionId)) return
      requestGracefulAutoStop(sessionId, 'initial_silence')
    }, INITIAL_SILENCE_TIMEOUT_MS)
  }

  function requestGracefulAutoStop(
    sessionId: string,
    reason: 'initial_silence' | 'silence_after_speech',
  ): void {
    if (!isSessionCurrent(sessionId)) return
    clearTimers()
    endReason = reason

    const activeRecognition = recognition
    if (!activeRecognition) {
      completeSession(reason, null)
      return
    }

    try {
      activeRecognition.stop()
    } catch {
      completeSession(reason, null)
      return
    }

    stopWatchdogTimer = scheduler.setTimer(() => {
      if (!isSessionCurrent(sessionId)) return
      completeSession(reason, null)
    }, AUTO_STOP_WATCHDOG_MS)
  }

  function start(): void {
    abortSilently()

    sessionSeq += 1
    const sessionId = `voice-session-${sessionSeq}`
    currentSessionId = sessionId
    sessionStartedAt = scheduler.nowMs()
    endReason = 'engine_end'
    errorCode = null

    emitSnapshot({
      isListening: false,
      isPermissionDenied: false,
      transcript: '',
      interimTranscript: '',
      error: null,
    })

    const nextRecognition = deps.isSupported() ? deps.createRecognition() : null
    if (!nextRecognition) {
      status = 'stopped'
      const outcome = resolveVoiceCaptureEnd({
        finalTranscript: '',
        interimTranscript: '',
        reason: 'error',
        errorCode: 'not-supported',
      })
      if (outcome.action !== 'process_transcript') {
        emitSnapshot({ error: outcome.message })
      }
      debugLog(sessionId, 'voice.start', 'error', 'not-supported')
      deps.onCaptureEnd?.(outcome)
      return
    }

    nextRecognition.lang = 'pt-BR'
    nextRecognition.continuous = true
    nextRecognition.interimResults = true
    nextRecognition.maxAlternatives = 1

    recognition = nextRecognition
    status = 'active'
    emitSnapshot({ isListening: true })

    // Arm the 5s silence timeout on start so engines that never emit onstart do not hang
    armInitialSilenceTimer(sessionId)

    nextRecognition.onstart = () => {
      if (!isSessionCurrent(sessionId)) return
      debugLog(sessionId, 'voice.onstart', 'success')
      armInitialSilenceTimer(sessionId)
    }

    nextRecognition.onresult = (event) => {
      if (!isSessionCurrent(sessionId)) return

      const finalParts: string[] = []
      const interimParts: string[] = []
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i]
        const chunk = result[0]?.transcript?.trim()
        if (!chunk) continue
        if (result.isFinal) {
          finalParts.push(chunk)
        } else {
          interimParts.push(chunk)
        }
      }

      const nextFinal = finalParts.join(' ').trim()
      const nextInterim = interimParts.join(' ').trim()
      emitSnapshot({ transcript: nextFinal, interimTranscript: nextInterim })

      if (nextFinal || nextInterim) {
        debugLog(sessionId, 'voice.onresult', 'success')
        if (initialSilenceTimer !== null) {
          scheduler.clearTimer(initialSilenceTimer)
          initialSilenceTimer = null
        }
        if (speechDebounceTimer !== null) {
          scheduler.clearTimer(speechDebounceTimer)
        }
        speechDebounceTimer = scheduler.setTimer(() => {
          if (!isSessionCurrent(sessionId)) return
          requestGracefulAutoStop(sessionId, 'silence_after_speech')
        }, POST_SPEECH_SILENCE_DEBOUNCE_MS)
      }
    }

    nextRecognition.onerror = (event) => {
      if (!isSessionCurrent(sessionId)) return
      debugLog(sessionId, 'voice.onerror', 'error', event.error)

      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        emitSnapshot({ isPermissionDenied: true })
      }
      completeSession('error', event.error)
    }

    nextRecognition.onend = () => {
      if (!isSessionCurrent(sessionId)) return
      debugLog(sessionId, 'voice.onend', 'success')
      completeSession()
    }

    try {
      nextRecognition.start()
    } catch {
      if (!isSessionCurrent(sessionId)) return
      debugLog(sessionId, 'voice.start', 'error', 'start-failed')
      completeSession('error', 'start-failed')
    }
  }

  function stop(): VoiceCaptureOutcome | null {
    // Repeated taps after the session has already stopped are strict no-ops
    if (status === 'stopped') {
      return null
    }

    // Active (even before onstart) or idle: resolve synchronously & unconditionally
    if (status === 'idle') {
      sessionSeq += 1
      currentSessionId = `voice-idle-stop-${sessionSeq}`
      sessionStartedAt = scheduler.nowMs()
    }
    return completeSession('manual_stop', null)
  }

  function reset(): void {
    abortSilently()
    emitSnapshot({
      isListening: false,
      transcript: '',
      interimTranscript: '',
      error: null,
    })
  }

  function dispose(): void {
    abortSilently()
  }

  return {
    start,
    stop,
    reset,
    dispose,
    getSnapshot: () => snapshot,
  }
}
