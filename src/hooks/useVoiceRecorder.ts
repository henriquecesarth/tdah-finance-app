import { useState, useRef, useCallback, useEffect } from 'react'
import {
  INITIAL_SILENCE_TIMEOUT_MS,
  POST_SPEECH_SILENCE_DEBOUNCE_MS,
  resolveVoiceCaptureEnd,
  type VoiceCaptureEndReason,
  type VoiceCaptureOutcome,
} from '../domain/voiceCapture'

// ── Type augmentation for cross-browser Web Speech API ────────
interface SpeechRecognitionResultList {
  readonly length: number
  item(index: number): SpeechRecognitionResult
  [index: number]: SpeechRecognitionResult
}

interface SpeechRecognitionResult {
  readonly isFinal: boolean
  readonly length: number
  item(index: number): SpeechRecognitionAlternative
  [index: number]: SpeechRecognitionAlternative
}

interface SpeechRecognitionAlternative {
  readonly transcript: string
  readonly confidence: number
}

interface SpeechRecognitionEvent extends Event {
  readonly resultIndex: number
  readonly results: SpeechRecognitionResultList
}

interface SpeechRecognitionErrorEvent extends Event {
  readonly error: string
  readonly message: string
}

interface SpeechRecognitionInstance extends EventTarget {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  start(): void
  stop(): void
  abort(): void
  onstart: ((this: SpeechRecognitionInstance, ev: Event) => void) | null
  onresult: ((this: SpeechRecognitionInstance, ev: SpeechRecognitionEvent) => void) | null
  onerror: ((this: SpeechRecognitionInstance, ev: SpeechRecognitionErrorEvent) => void) | null
  onend: ((this: SpeechRecognitionInstance, ev: Event) => void) | null
}

interface SpeechRecognitionConstructor {
  new (): SpeechRecognitionInstance
}

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor
    webkitSpeechRecognition?: SpeechRecognitionConstructor
  }
}

// ─────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────

export interface UseVoiceRecorderOptions {
  /** Called once when the active capture session reaches a terminal state */
  onCaptureEnd?: (outcome: VoiceCaptureOutcome) => void
}

export interface UseVoiceRecorderResult {
  /** Whether the browser supports the Web Speech API */
  isSupported: boolean
  /** True while the microphone is actively capturing audio */
  isListening: boolean
  /** Whether microphone permission was denied by the user */
  isPermissionDenied: boolean
  /** Committed (final) transcript text accumulated so far */
  transcript: string
  /** Live partial text not yet committed */
  interimTranscript: string
  /** Human-readable error message, or null if no error */
  error: string | null
  /** Start the microphone and recognition */
  startListening: () => void
  /** Gracefully stop recognition (fires onend → isListening = false) */
  stopListening: () => void
  /** Clear transcript and error state */
  resetTranscript: () => void
}

// ─────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────

export function useVoiceRecorder(
  options: UseVoiceRecorderOptions = {},
): UseVoiceRecorderResult {
  const [isListening, setIsListening] = useState(false)
  const [isPermissionDenied, setIsPermissionDenied] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [interimTranscript, setInterimTranscript] = useState('')
  const [error, setError] = useState<string | null>(null)

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null)
  const initialSilenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const speechDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const stopWatchdogTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const finalTranscriptRef = useRef('')
  const interimTranscriptRef = useRef('')
  const endReasonRef = useRef<VoiceCaptureEndReason>('engine_end')
  const errorCodeRef = useRef<string | null>(null)
  const hasFinalizedRef = useRef(false)
  const abortedIntentionallyRef = useRef(false)
  const stopCurrentSessionRef = useRef<((reason: VoiceCaptureEndReason) => void) | null>(null)
  const onCaptureEndRef = useRef(options.onCaptureEnd)

  useEffect(() => {
    onCaptureEndRef.current = options.onCaptureEnd
  }, [options.onCaptureEnd])

  const isSupported =
    typeof window !== 'undefined' &&
    ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)

  const clearAllTimers = useCallback(() => {
    if (initialSilenceTimerRef.current) {
      clearTimeout(initialSilenceTimerRef.current)
      initialSilenceTimerRef.current = null
    }
    if (speechDebounceTimerRef.current) {
      clearTimeout(speechDebounceTimerRef.current)
      speechDebounceTimerRef.current = null
    }
    if (stopWatchdogTimerRef.current) {
      clearTimeout(stopWatchdogTimerRef.current)
      stopWatchdogTimerRef.current = null
    }
  }, [])

  const abortActiveSession = useCallback(() => {
    clearAllTimers()
    stopCurrentSessionRef.current = null
    abortedIntentionallyRef.current = true
    hasFinalizedRef.current = true

    const active = recognitionRef.current
    recognitionRef.current = null
    if (active) {
      try {
        active.abort()
      } catch {
        // ignore abort error
      }
    }
    setIsListening(false)
  }, [clearAllTimers])

  const stopListening = useCallback(() => {
    stopCurrentSessionRef.current?.('manual_stop')
  }, [])

  const resetTranscript = useCallback(() => {
    abortActiveSession()
    finalTranscriptRef.current = ''
    interimTranscriptRef.current = ''
    setTranscript('')
    setInterimTranscript('')
    setError(null)
  }, [abortActiveSession])

  const startListening = useCallback(() => {
    abortActiveSession()

    // Allow users who previously denied permission to retry cleanly
    setIsPermissionDenied(false)
    setError(null)
    setTranscript('')
    setInterimTranscript('')
    finalTranscriptRef.current = ''
    interimTranscriptRef.current = ''
    endReasonRef.current = 'engine_end'
    errorCodeRef.current = null
    hasFinalizedRef.current = false
    abortedIntentionallyRef.current = false

    const SpeechRecognitionAPI =
      typeof window !== 'undefined'
        ? (window.SpeechRecognition ?? window.webkitSpeechRecognition)
        : undefined

    if (!isSupported || !SpeechRecognitionAPI) {
      const outcome = resolveVoiceCaptureEnd({
        finalTranscript: '',
        interimTranscript: '',
        reason: 'error',
        errorCode: 'not-supported',
      })
      if (outcome.action !== 'process_transcript') {
        setError(outcome.message)
      }
      onCaptureEndRef.current?.(outcome)
      return
    }

    const recognition = new SpeechRecognitionAPI()
    recognition.lang = 'pt-BR'
    recognition.continuous = true
    recognition.interimResults = true
    recognition.maxAlternatives = 1
    recognitionRef.current = recognition

    const finalizeSession = () => {
      if (hasFinalizedRef.current) return
      hasFinalizedRef.current = true
      clearAllTimers()
      stopCurrentSessionRef.current = null
      if (recognitionRef.current === recognition) {
        recognitionRef.current = null
      }

      const outcome = resolveVoiceCaptureEnd({
        finalTranscript: finalTranscriptRef.current,
        interimTranscript: interimTranscriptRef.current,
        reason: endReasonRef.current,
        errorCode: errorCodeRef.current,
      })

      if (outcome.action === 'process_transcript') {
        finalTranscriptRef.current = outcome.transcript
        setTranscript(outcome.transcript)
        setError(null)
      } else {
        setError(outcome.message)
      }

      interimTranscriptRef.current = ''
      setInterimTranscript('')
      setIsListening(false)

      if (!abortedIntentionallyRef.current) {
        onCaptureEndRef.current?.(outcome)
      }
    }

    const requestGracefulStop = (reason: VoiceCaptureEndReason) => {
      if (hasFinalizedRef.current || recognitionRef.current !== recognition) return
      clearAllTimers()
      endReasonRef.current = reason
      try {
        recognition.stop()
      } catch {
        finalizeSession()
        return
      }
      // Watchdog prevents getting stuck if a mobile engine drops onend after stop()
      stopWatchdogTimerRef.current = setTimeout(() => {
        if (recognitionRef.current === recognition) {
          finalizeSession()
        }
      }, 800)
    }

    stopCurrentSessionRef.current = requestGracefulStop

    recognition.onstart = () => {
      if (recognitionRef.current !== recognition || hasFinalizedRef.current) return
      setIsListening(true)
      initialSilenceTimerRef.current = setTimeout(() => {
        requestGracefulStop('initial_silence')
      }, INITIAL_SILENCE_TIMEOUT_MS)
    }

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      if (recognitionRef.current !== recognition || hasFinalizedRef.current) return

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

      finalTranscriptRef.current = nextFinal
      interimTranscriptRef.current = nextInterim
      setTranscript(nextFinal)
      setInterimTranscript(nextInterim)

      if (nextFinal || nextInterim) {
        if (initialSilenceTimerRef.current) {
          clearTimeout(initialSilenceTimerRef.current)
          initialSilenceTimerRef.current = null
        }
        if (speechDebounceTimerRef.current) {
          clearTimeout(speechDebounceTimerRef.current)
        }
        speechDebounceTimerRef.current = setTimeout(() => {
          requestGracefulStop('silence_after_speech')
        }, POST_SPEECH_SILENCE_DEBOUNCE_MS)
      }
    }

    recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      if (recognitionRef.current !== recognition || hasFinalizedRef.current) return
      if (event.error === 'aborted' && abortedIntentionallyRef.current) return

      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setIsPermissionDenied(true)
      }

      errorCodeRef.current = event.error
      endReasonRef.current = 'error'
      finalizeSession()
    }

    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return
      finalizeSession()
    }

    try {
      recognition.start()
    } catch {
      errorCodeRef.current = 'start-failed'
      endReasonRef.current = 'error'
      finalizeSession()
    }
  }, [abortActiveSession, clearAllTimers, isSupported])

  useEffect(() => {
    return () => {
      abortActiveSession()
    }
  }, [abortActiveSession])

  return {
    isSupported,
    isListening,
    isPermissionDenied,
    transcript,
    interimTranscript,
    error,
    startListening,
    stopListening,
    resetTranscript,
  }
}
