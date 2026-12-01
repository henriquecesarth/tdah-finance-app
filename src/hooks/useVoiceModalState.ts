import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useOnlineStatus } from './useOnlineStatus'
import { useVoiceRecorder } from './useVoiceRecorder'
import {
  resolveVoiceCaptureEnd,
  shouldAutoStartVoice,
  type VoiceCaptureOutcome,
} from '../domain/voiceCapture'
import {
  buildParsedTransactionFromCompletion,
  buildVoiceCompletionPlan,
  canDismissVoiceModalOnEscape,
  parseCompletionAmount,
  type ExpenseBucketCategory,
  type VoiceCompletionPlan,
  type VoiceOperationKind,
} from '../domain/voiceConfirmation'
import { parseTransactionWithAI } from '../services/aiService'
import { createIdempotencyKey } from '../services/idempotency'
import { playSuccessChime, playUndoSound, triggerHaptic } from '../utils/feedback'
import { UNDO_SECONDS, UNSUPPORTED_VOICE_MESSAGE } from '../components/voice/voiceMeta'
import type { BucketCategory, ParsedTransaction } from '../types/finance'

export type ModalPhase =
  | { tag: 'idle' }
  | { tag: 'listening' }
  | { tag: 'processing'; transcript: string }
  | { tag: 'completing'; plan: VoiceCompletionPlan; idempotencyKey: string }
  | { tag: 'confirming'; transcript: string; parsed: ParsedTransaction }
  | { tag: 'success'; parsed: ParsedTransaction }
  | { tag: 'manual_input'; message: string }
  | { tag: 'error'; message: string }

interface UseVoiceModalStateOptions {
  isOpen: boolean
  autoStartOnOpen?: boolean
  onClose: () => void
  onTransactionSaved: (transaction: ParsedTransaction) => void
  onPurchaseDecision: (transaction: ParsedTransaction) => void
}

export function useVoiceModalState({
  isOpen,
  autoStartOnOpen = true,
  onClose,
  onTransactionSaved,
  onPurchaseDecision,
}: UseVoiceModalStateOptions) {
  const [phase, setPhase] = useState<ModalPhase>({ tag: 'idle' })
  const phaseRef = useRef<ModalPhase>({ tag: 'idle' })

  const updatePhase = useCallback((nextPhase: ModalPhase) => {
    phaseRef.current = nextPhase
    setPhase(nextPhase)
  }, [])

  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingTransactionRef = useRef<ParsedTransaction | null>(null)
  const gestureHandledOpenRef = useRef(false)
  const wasOpenRef = useRef(false)

  const isOnline = useOnlineStatus()

  // Offline quick form state
  const [offlineAmount, setOfflineAmount] = useState('')
  const [offlineDesc, setOfflineDesc] = useState('')
  const [offlineCategory, setOfflineCategory] = useState<BucketCategory>('free')
  const [offlineIsImpulse, setOfflineIsImpulse] = useState(false)
  const [manualText, setManualText] = useState('')

  // Inline completion state (confirmation_required, network failure, demo mode)
  const [editTranscript, setEditTranscript] = useState('')
  const [editAmount, setEditAmount] = useState('')
  const [editOperation, setEditOperation] = useState<VoiceOperationKind | null>(null)
  const [editCategory, setEditCategory] = useState<ExpenseBucketCategory | null>(null)
  const [editValidationError, setEditValidationError] = useState<string | null>(null)

  const processTranscript = useCallback(async (text: string) => {
    const trimmed = text.trim()
    if (!trimmed) {
      updatePhase({ tag: 'error', message: 'Não consegui ouvir. Tente falar novamente.' })
      return
    }
    updatePhase({ tag: 'processing', transcript: trimmed })
    try {
      const parsed = {
        ...await parseTransactionWithAI(trimmed),
        idempotencyKey: createIdempotencyKey(),
      }
      if (parsed.intent === 'ask_purchase_decision') {
        onPurchaseDecision(parsed)
        onClose()
        return
      }
      updatePhase({ tag: 'confirming', transcript: trimmed, parsed })
    } catch (err) {
      const plan = buildVoiceCompletionPlan(trimmed, err)
      setEditTranscript(plan.transcript)
      setEditAmount(
        plan.inferredAmount !== null
          ? plan.inferredAmount.toFixed(2).replace(/\.00$/, '').replace('.', ',')
          : '',
      )
      setEditOperation(plan.inferredOperation)
      setEditCategory(
        plan.inferredCategory && plan.inferredCategory !== 'extra_income'
          ? plan.inferredCategory
          : null,
      )
      setEditValidationError(null)
      updatePhase({ tag: 'completing', plan, idempotencyKey: createIdempotencyKey() })
    }
  }, [onClose, onPurchaseDecision, updatePhase])

  const handleCaptureEnd = useCallback((outcome: VoiceCaptureOutcome) => {
    if (outcome.action === 'process_transcript') {
      void processTranscript(outcome.transcript)
      return
    }
    if (outcome.action === 'offer_manual_input') {
      updatePhase({ tag: 'manual_input', message: outcome.message })
      return
    }
    updatePhase({ tag: 'error', message: outcome.message })
  }, [processTranscript, updatePhase])

  const {
    isSupported,
    isListening,
    isPermissionDenied,
    transcript,
    interimTranscript,
    startListening,
    stopListening,
    resetTranscript,
  } = useVoiceRecorder({ onCaptureEnd: handleCaptureEnd })

  const handleStartListening = useCallback(() => {
    resetTranscript()
    updatePhase({ tag: 'listening' })
    startListening()
  }, [resetTranscript, startListening, updatePhase])

  const startFromUserGesture = useCallback(() => {
    gestureHandledOpenRef.current = true
    if (shouldAutoStartVoice({ isOnline, isSupported })) {
      handleStartListening()
      return
    }
    resetTranscript()
    if (!isSupported) {
      updatePhase({ tag: 'manual_input', message: UNSUPPORTED_VOICE_MESSAGE })
      return
    }
    updatePhase({ tag: 'idle' })
  }, [handleStartListening, isOnline, isSupported, resetTranscript, updatePhase])

  // ── Reset state when modal opens/closes ──────────────────────
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true
      if (!gestureHandledOpenRef.current) {
        if (shouldAutoStartVoice({ isOnline, isSupported, allowAutoStart: autoStartOnOpen })) {
          handleStartListening()
        } else if (!isSupported) {
          resetTranscript()
          updatePhase({ tag: 'manual_input', message: UNSUPPORTED_VOICE_MESSAGE })
        } else {
          resetTranscript()
          updatePhase({ tag: 'idle' })
        }
      }
      return
    }

    if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false
      gestureHandledOpenRef.current = false
      resetTranscript()
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current)
    }
  }, [
    isOpen,
    autoStartOnOpen,
    isOnline,
    isSupported,
    handleStartListening,
    resetTranscript,
    updatePhase,
  ])

  // ── Stop microphone immediately if device goes offline ────────
  useEffect(() => {
    if (!isOnline && isListening) {
      resetTranscript()
      updatePhase({ tag: 'idle' })
    }
  }, [isOnline, isListening, resetTranscript, updatePhase])

  const forceCloseModal = useCallback(() => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current)
    pendingTransactionRef.current = null
    onClose()
  }, [onClose])

  const handleClose = useCallback(() => {
    if (!canDismissVoiceModalOnEscape(phase.tag)) return
    forceCloseModal()
  }, [phase.tag, forceCloseModal])

  // Lock Escape during the 3-second undo window so only Undo or timer expiry closes
  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (!canDismissVoiceModalOnEscape(phase.tag)) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      handleClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, phase.tag, handleClose])

  const handleStopListening = useCallback(() => {
    if (phaseRef.current.tag !== 'listening') return
    const outcome = stopListening()
    if (phaseRef.current.tag === 'listening') {
      handleCaptureEnd(
        outcome
        ?? resolveVoiceCaptureEnd({
          finalTranscript: transcript,
          interimTranscript,
          reason: 'manual_stop',
        }),
      )
    }
  }, [handleCaptureEnd, interimTranscript, stopListening, transcript])

  function handleConfirm(parsed: ParsedTransaction) {
    pendingTransactionRef.current = parsed
    updatePhase({ tag: 'success', parsed })

    triggerHaptic([80, 30, 80])
    playSuccessChime()

    undoTimerRef.current = setTimeout(() => {
      if (pendingTransactionRef.current) {
        onTransactionSaved(pendingTransactionRef.current)
        pendingTransactionRef.current = null
      }
      onClose()
    }, UNDO_SECONDS * 1000)
  }

  function handleUndo() {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current)
    pendingTransactionRef.current = null
    playUndoSound()
    triggerHaptic(40)
    handleStartListening()
  }

  function handleCompleteSubmit(
    e: FormEvent,
    plan: VoiceCompletionPlan,
    idempotencyKey: string,
  ) {
    e.preventDefault()
    const built = buildParsedTransactionFromCompletion({
      transcript: editTranscript,
      amountInput: editAmount,
      plan,
      selectedOperation: editOperation,
      selectedCategory: editCategory,
      idempotencyKey,
    })
    if (!built.ok) {
      setEditValidationError(built.message)
      return
    }
    setEditValidationError(null)
    if (built.transaction.intent === 'ask_purchase_decision') {
      onPurchaseDecision(built.transaction)
      forceCloseModal()
      return
    }
    handleConfirm(built.transaction)
  }

  function handleOfflineSubmit(e: FormEvent) {
    e.preventDefault()
    const amt = parseCompletionAmount(offlineAmount) ?? 0
    if (amt <= 0 || !offlineDesc.trim()) return

    const parsed: ParsedTransaction = {
      amount: amt,
      description: offlineDesc.trim(),
      category: offlineCategory,
      is_impulse: offlineIsImpulse,
      idempotencyKey: createIdempotencyKey(),
    }

    playSuccessChime()
    triggerHaptic(50)
    onTransactionSaved(parsed)
    setOfflineAmount('')
    setOfflineDesc('')
    forceCloseModal()
  }

  function openManualInput(message: string) {
    updatePhase({ tag: 'manual_input', message })
  }

  function submitManualText() {
    if (!manualText.trim()) return
    void processTranscript(manualText.trim())
    setManualText('')
  }

  function updateEditTranscript(value: string) {
    setEditTranscript(value)
    if (editValidationError) setEditValidationError(null)
  }

  function updateEditAmount(value: string) {
    setEditAmount(value)
    if (editValidationError) setEditValidationError(null)
  }

  function updateEditOperation(op: VoiceOperationKind) {
    setEditOperation(op)
    if (editValidationError) setEditValidationError(null)
  }

  function updateEditCategory(cat: ExpenseBucketCategory) {
    setEditCategory(cat)
    if (editValidationError) setEditValidationError(null)
  }

  return {
    phase,
    isOnline,
    isSupported,
    isListening,
    isPermissionDenied,
    transcript,
    interimTranscript,
    offlineAmount,
    setOfflineAmount,
    offlineDesc,
    setOfflineDesc,
    offlineCategory,
    setOfflineCategory,
    offlineIsImpulse,
    setOfflineIsImpulse,
    manualText,
    setManualText,
    editTranscript,
    editAmount,
    editOperation,
    editCategory,
    editValidationError,
    updateEditTranscript,
    updateEditAmount,
    updateEditOperation,
    updateEditCategory,
    startFromUserGesture,
    handleStartListening,
    handleStopListening,
    handleConfirm,
    handleUndo,
    handleCompleteSubmit,
    handleOfflineSubmit,
    handleClose,
    openManualInput,
    submitManualText,
  }
}
