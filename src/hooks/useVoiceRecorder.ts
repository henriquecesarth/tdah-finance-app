import { useState, useRef, useCallback, useEffect } from 'react'
import { type VoiceCaptureOutcome } from '../domain/voiceCapture'
import {
  createVoiceSessionController,
  type SpeechRecognitionLike,
  type VoiceRecorderSnapshot,
} from '../services/voiceSessionController'

interface SpeechRecognitionConstructor {
  new (): SpeechRecognitionLike
}

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor
    webkitSpeechRecognition?: SpeechRecognitionConstructor
  }
}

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
  /** Unconditionally stop recognition and resolve with the current transcript */
  stopListening: () => VoiceCaptureOutcome | null
  /** Clear transcript and error state */
  resetTranscript: () => void
}

export function useVoiceRecorder(
  options: UseVoiceRecorderOptions = {},
): UseVoiceRecorderResult {
  const [snapshot, setSnapshot] = useState<VoiceRecorderSnapshot>({
    isListening: false,
    isPermissionDenied: false,
    transcript: '',
    interimTranscript: '',
    error: null,
  })

  const onCaptureEndRef = useRef(options.onCaptureEnd)
  useEffect(() => {
    onCaptureEndRef.current = options.onCaptureEnd
  }, [options.onCaptureEnd])

  const isSupported =
    typeof window !== 'undefined'
    && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)

  const isSupportedRef = useRef(isSupported)
  useEffect(() => {
    isSupportedRef.current = isSupported
  }, [isSupported])

  const controllerRef = useRef<ReturnType<typeof createVoiceSessionController> | null>(null)
  if (!controllerRef.current) {
    controllerRef.current = createVoiceSessionController({
      isSupported: () => isSupportedRef.current,
      createRecognition: () => {
        if (typeof window === 'undefined') return null
        const SpeechRecognitionAPI = window.SpeechRecognition ?? window.webkitSpeechRecognition
        return SpeechRecognitionAPI ? new SpeechRecognitionAPI() : null
      },
      onStateChange: (next) => {
        setSnapshot(next)
      },
      onCaptureEnd: (outcome) => {
        onCaptureEndRef.current?.(outcome)
      },
    })
  }

  const startListening = useCallback(() => {
    controllerRef.current?.start()
  }, [])

  const stopListening = useCallback((): VoiceCaptureOutcome | null => {
    return controllerRef.current?.stop() ?? null
  }, [])

  const resetTranscript = useCallback(() => {
    controllerRef.current?.reset()
  }, [])

  useEffect(() => {
    const controller = controllerRef.current
    return () => {
      controller?.dispose()
    }
  }, [])

  return {
    isSupported,
    isListening: snapshot.isListening,
    isPermissionDenied: snapshot.isPermissionDenied,
    transcript: snapshot.transcript,
    interimTranscript: snapshot.interimTranscript,
    error: snapshot.error,
    startListening,
    stopListening,
    resetTranscript,
  }
}
