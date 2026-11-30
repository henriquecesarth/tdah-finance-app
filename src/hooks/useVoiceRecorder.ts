import { useState, useRef, useCallback, useEffect } from 'react'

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

export function useVoiceRecorder(): UseVoiceRecorderResult {
  const [isListening, setIsListening] = useState(false)
  const [isPermissionDenied, setIsPermissionDenied] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [interimTranscript, setInterimTranscript] = useState('')
  const [error, setError] = useState<string | null>(null)

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null)
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const isSupported =
    typeof window !== 'undefined' &&
    ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current)
      silenceTimerRef.current = null
    }
  }, [])

  const stopListening = useCallback(() => {
    clearSilenceTimer()
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop()
      } catch {
        // ignore if already stopped
      }
    }
  }, [clearSilenceTimer])

  const resetTranscript = useCallback(() => {
    clearSilenceTimer()
    setTranscript('')
    setInterimTranscript('')
    setError(null)
  }, [clearSilenceTimer])

  const startListening = useCallback(() => {
    clearSilenceTimer()

    if (!isSupported) {
      setError(
        'Reconhecimento de voz não é suportado neste navegador. Use o Chrome no Android.'
      )
      return
    }

    // Abort any existing session before starting a new one
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort()
      } catch {
        // ignore abort error
      }
    }

    setError(null)
    setTranscript('')
    setInterimTranscript('')

    const SpeechRecognitionAPI =
      window.SpeechRecognition ?? window.webkitSpeechRecognition
    if (!SpeechRecognitionAPI) return

    const recognition = new SpeechRecognitionAPI()

    recognition.lang = 'pt-BR'
    recognition.continuous = false
    recognition.interimResults = true
    recognition.maxAlternatives = 1

    recognition.onstart = () => {
      setIsListening(true)
      // ── Silence Detection (5 seconds) ─────────────────────────────
      // If user starts recording and stays silent for 5s, auto-stop with soft notification
      silenceTimerRef.current = setTimeout(() => {
        if (recognitionRef.current) {
          try {
            recognitionRef.current.stop()
          } catch {
            // ignore
          }
        }
        setIsListening(false)
        setError('Nenhum som detectado. Que tal tentar de novo?')
      }, 5000)
    }

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      // Speech detected — clear silence timer
      clearSilenceTimer()

      let finalChunk = ''
      let interimChunk = ''

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        if (result.isFinal) {
          finalChunk += result[0].transcript
        } else {
          interimChunk += result[0].transcript
        }
      }

      if (finalChunk) {
        setTranscript((prev) => (prev ? `${prev} ${finalChunk}` : finalChunk).trim())
      }
      setInterimTranscript(interimChunk)
    }

    recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      clearSilenceTimer()

      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setIsPermissionDenied(true)
        setError('Permissão de microfone negada.')
      } else {
        const messages: Record<string, string> = {
          'no-speech': 'Nenhum som detectado. Que tal tentar de novo?',
          'audio-capture': 'Microfone não encontrado ou em uso por outro app.',
          'network': 'Erro de rede durante o reconhecimento.',
          'aborted': '',
          'language-not-supported': 'Idioma não suportado.',
        }
        const msg = messages[event.error] ?? `Erro inesperado: ${event.error}`
        if (msg) setError(msg)
      }
      setIsListening(false)
    }

    recognition.onend = () => {
      clearSilenceTimer()
      setIsListening(false)
      setInterimTranscript('')
    }

    recognitionRef.current = recognition

    try {
      recognition.start()
    } catch {
      setError('Não foi possível iniciar o microfone. Tente novamente.')
      setIsListening(false)
    }
  }, [isSupported, clearSilenceTimer])

  // Cleanup: abort recognition and clear timers on unmount
  useEffect(() => {
    return () => {
      clearSilenceTimer()
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort()
        } catch {
          // ignore
        }
      }
    }
  }, [clearSilenceTimer])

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
