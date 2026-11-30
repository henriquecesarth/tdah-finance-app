import {
  useEffect,
  useImperativeHandle,
  useRef,
  useCallback,
  useState,
  type Ref,
} from 'react'
import {
  Mic,
  MicOff,
  X,
  Check,
  RotateCcw,
  Home,
  TrendingUp,
  Sparkles,
  ShoppingBag,
  Loader2,
  AlertCircle,
  Square,
} from 'lucide-react'
import { useVoiceRecorder } from '../hooks/useVoiceRecorder'
import { shouldAutoStartVoice, type VoiceCaptureOutcome } from '../domain/voiceCapture'
import {
  buildParsedTransactionFromCompletion,
  buildVoiceCompletionPlan,
  canDismissVoiceModalOnBackdrop,
  canDismissVoiceModalOnEscape,
  getVoiceConfirmationCopy,
  parseCompletionAmount,
  resolveVisibleCompletionFields,
  type ExpenseBucketCategory,
  type VoiceCompletionPlan,
  type VoiceOperationKind,
} from '../domain/voiceConfirmation'
import { parseTransactionWithAI } from '../services/aiService'
import { createIdempotencyKey } from '../services/idempotency'
import { useOnlineStatus } from '../hooks/useOnlineStatus'
import { triggerHaptic, playSuccessChime, playUndoSound } from '../utils/feedback'
import type { ParsedTransaction, BucketCategory } from '../types/finance'

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

type ModalPhase =
  | { tag: 'idle' }
  | { tag: 'listening' }
  | { tag: 'processing'; transcript: string }
  | { tag: 'completing'; plan: VoiceCompletionPlan; idempotencyKey: string }
  | { tag: 'confirming'; transcript: string; parsed: ParsedTransaction }
  | { tag: 'success';    parsed: ParsedTransaction }
  | { tag: 'manual_input'; message: string }
  | { tag: 'error';      message: string }

// ─────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────

/** 5-bar animated sound wave — sage green, cottagecore style */
function SoundWave({ active }: { active: boolean }) {
  const delays = [0, 0.12, 0.24, 0.12, 0]
  return (
    <div
      className="flex items-center justify-center gap-1.5"
      style={{ height: '52px' }}
      aria-hidden="true"
    >
      {delays.map((delay, i) => (
        <div
          key={i}
          className="w-2 rounded-full"
          style={{
            height: '100%',
            background: 'var(--color-sage)',
            transformOrigin: 'center',
            transform:  active ? undefined : 'scaleY(0.15)',
            animation:  active
              ? `wave-bar 0.75s ease-in-out infinite`
              : 'none',
            animationDelay: `${delay}s`,
            transition: 'transform 0.3s ease',
          }}
        />
      ))}
    </div>
  )
}

/** Inline text with a blinking cursor to indicate live transcription */
function LiveTranscript({
  finalText,
  interimText,
}: {
  finalText: string
  interimText: string
}) {
  return (
    <p
      className="text-base text-theme-primary font-sans text-center leading-relaxed min-h-[3rem]"
      aria-live="polite"
      aria-label="Transcrição em tempo real"
    >
      {finalText && <span className="font-semibold">{finalText} </span>}
      {interimText && (
        <span className="text-theme-secondary">{interimText}</span>
      )}
      {/* Blinking cursor */}
      <span
        className="inline-block w-0.5 h-4 ml-0.5 align-middle rounded-full bg-theme-sage"
        style={{
          animation: 'cursor-blink 1s step-end infinite',
          background: 'var(--color-sage)',
        }}
        aria-hidden="true"
      />
    </p>
  )
}

/** Maps BucketCategory to display data */
const CATEGORY_META: Record<
  BucketCategory,
  { label: string; Icon: typeof Home; colorVar: string; bgVar: string }
> = {
  survival: {
    label:    'Sobrevivência',
    Icon:     Home,
    colorVar: 'var(--color-terra-text)',
    bgVar:    'var(--color-terra-light)',
  },
  future: {
    label:    'Futuro',
    Icon:     TrendingUp,
    colorVar: 'var(--color-gold-text)',
    bgVar:    'var(--color-gold-light)',
  },
  free: {
    label:    'Livre',
    Icon:     Sparkles,
    colorVar: 'var(--color-rose-text)',
    bgVar:    'var(--color-rose-light)',
  },
  extra_income: {
    label:    'Renda Extra',
    Icon:     TrendingUp,
    colorVar: 'var(--color-sage-text)',
    bgVar:    'var(--color-sage-light)',
  },
}

function formatCurrency(value: number) {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

// ─────────────────────────────────────────────────────────────
// Undo snackbar with draining progress bar
// ─────────────────────────────────────────────────────────────

const UNDO_SECONDS = 3

function UndoSnackbar({ message, onUndo }: { message: string; onUndo: () => void }) {
  return (
    <div
      className="rounded-2xl overflow-hidden shadow-theme-card"
      style={{ background: 'var(--color-surface-alt)', border: '1px solid var(--color-border)' }}
    >
      {/* Draining progress bar */}
      <div
        className="h-1"
        style={{
          background:        'var(--color-sage)',
          animation:         `drain ${UNDO_SECONDS}s linear forwards`,
          transformOrigin:   'left',
        }}
      />
      <div className="flex items-center justify-between px-4 py-3">
        <p className="text-sm font-semibold text-theme-primary font-sans">
          {message}
        </p>
        <button
          onClick={onUndo}
          className="flex items-center gap-1.5 text-sm font-bold px-3 py-1.5 rounded-xl active:scale-95 transition-all"
          style={{
            color:       'var(--color-terra-text)',
            background:  'var(--color-terra-light)',
            border:      '1px solid var(--color-terra)',
          }}
        >
          <RotateCcw size={13} />
          Desfazer
        </button>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// Modal props
// ─────────────────────────────────────────────────────────────

const UNSUPPORTED_VOICE_MESSAGE =
  'Reconhecimento de voz não é suportado neste navegador. Digite seu gasto abaixo rapidinho!'
const PERMISSION_DENIED_MESSAGE =
  'O microfone está bloqueado nas configurações do navegador. Libere a permissão ou digite a transação abaixo.'

export interface VoiceInputModalHandle {
  startFromUserGesture: () => void
}

interface VoiceInputModalProps {
  ref?: Ref<VoiceInputModalHandle>
  isOpen: boolean
  onClose: () => void
  /** Called only after the 3-second undo window closes without cancellation */
  onTransactionSaved: (transaction: ParsedTransaction) => void
  onPurchaseDecision: (transaction: ParsedTransaction) => void
}

// ─────────────────────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────────────────────

const OPERATION_OPTIONS: Array<{ value: VoiceOperationKind; label: string }> = [
  { value: 'expense', label: 'Gasto' },
  { value: 'income', label: 'Entrada' },
  { value: 'quarantine', label: 'Quarentena 48h' },
  { value: 'decision', label: 'Posso comprar?' },
]

const OPERATION_LABELS: Record<VoiceOperationKind, string> = {
  expense: 'Gasto',
  income: 'Entrada',
  quarantine: 'Quarentena 48h',
  decision: 'Posso comprar?',
}

export function VoiceInputModal({
  ref,
  isOpen,
  onClose,
  onTransactionSaved,
  onPurchaseDecision,
}: VoiceInputModalProps) {
  const [phase, setPhase] = useState<ModalPhase>({ tag: 'idle' })

  const undoTimerRef          = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingTransactionRef = useRef<ParsedTransaction | null>(null)
  const gestureHandledOpenRef = useRef(false)
  const wasOpenRef            = useRef(false)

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
      setPhase({ tag: 'error', message: 'Não consegui ouvir. Tente falar novamente.' })
      return
    }
    setPhase({ tag: 'processing', transcript: trimmed })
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
      setPhase({ tag: 'confirming', transcript: trimmed, parsed })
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
      setPhase({ tag: 'completing', plan, idempotencyKey: createIdempotencyKey() })
    }
  }, [onClose, onPurchaseDecision])

  const handleCaptureEnd = useCallback((outcome: VoiceCaptureOutcome) => {
    if (outcome.action === 'process_transcript') {
      void processTranscript(outcome.transcript)
      return
    }
    if (outcome.action === 'offer_manual_input') {
      setPhase({ tag: 'manual_input', message: outcome.message })
      return
    }
    setPhase({ tag: 'error', message: outcome.message })
  }, [processTranscript])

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
    setPhase({ tag: 'listening' })
    startListening()
  }, [resetTranscript, startListening])

  const startFromUserGesture = useCallback(() => {
    gestureHandledOpenRef.current = true
    if (shouldAutoStartVoice({ isOnline, isSupported })) {
      handleStartListening()
      return
    }
    resetTranscript()
    if (!isSupported) {
      setPhase({ tag: 'manual_input', message: UNSUPPORTED_VOICE_MESSAGE })
      return
    }
    setPhase({ tag: 'idle' })
  }, [handleStartListening, isOnline, isSupported, resetTranscript])

  useImperativeHandle(ref, () => ({
    startFromUserGesture,
  }), [startFromUserGesture])

  // ── Reset state when modal opens/closes ──────────────────────
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true
      if (!gestureHandledOpenRef.current) {
        if (shouldAutoStartVoice({ isOnline, isSupported })) {
          handleStartListening()
        } else if (!isSupported) {
          resetTranscript()
          setPhase({ tag: 'manual_input', message: UNSUPPORTED_VOICE_MESSAGE })
        } else {
          resetTranscript()
          setPhase({ tag: 'idle' })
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
  }, [isOpen, isOnline, isSupported, handleStartListening, resetTranscript])

  // ── Stop microphone immediately if device goes offline ────────
  useEffect(() => {
    if (!isOnline && isListening) {
      resetTranscript()
      setPhase({ tag: 'idle' })
    }
  }, [isOnline, isListening, resetTranscript])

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

  // ── Handlers ─────────────────────────────────────────────────

  const handleStopListening = useCallback(() => {
    stopListening()
  }, [stopListening])

  function handleConfirm(parsed: ParsedTransaction) {
    pendingTransactionRef.current = parsed
    setPhase({ tag: 'success', parsed })

    // Dopamine feedback
    triggerHaptic([80, 30, 80])
    playSuccessChime()

    // Deferred commit — user can undo within UNDO_SECONDS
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
    // Reset and start a new attempt
    handleStartListening()
  }

  function handleCompleteSubmit(
    e: React.FormEvent,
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

  function handleOfflineSubmit(e: React.FormEvent) {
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

  if (!isOpen) return null

  // ── Phase content ─────────────────────────────────────────────

  function renderContent() {
    if (
      !isOnline
      && phase.tag !== 'completing'
      && phase.tag !== 'confirming'
      && phase.tag !== 'success'
    ) {
      return (
        <form onSubmit={handleOfflineSubmit} className="space-y-4 py-2 animate-modal-slide-up font-sans">
          <div className="p-3.5 rounded-2xl bg-theme-terra-light border border-theme-terra/40 text-theme-terra-text text-xs space-y-1">
            <p className="font-bold text-sm">Você está sem sinal no momento! 🌿</p>
            <p className="opacity-90">
              A IA por voz precisa de internet, mas você pode digitar seu gasto rapidinho aqui para não esquecer.
            </p>
          </div>

          <div>
            <label className="block text-xs font-bold text-theme-primary mb-1">
              Valor (R$)
            </label>
            <input
              type="number"
              step="0.01"
              required
              autoFocus
              placeholder="Ex: 35,50"
              value={offlineAmount}
              onChange={(e) => setOfflineAmount(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-base font-bold focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-theme-primary mb-1">
              Descrição
            </label>
            <input
              type="text"
              required
              placeholder="Ex: Almoço, Café, Livro"
              value={offlineDesc}
              onChange={(e) => setOfflineDesc(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-theme-primary mb-1.5">
              Categoria (Pote)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['survival', 'future', 'free'] as BucketCategory[]).map((cat) => {
                const meta = CATEGORY_META[cat]
                const isSelected = offlineCategory === cat
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setOfflineCategory(cat)}
                    className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all flex flex-col items-center gap-1 ${
                      isSelected
                        ? 'border-theme-sage bg-theme-sage-light text-theme-sage-text ring-2 ring-theme-sage/20'
                        : 'border-theme-border bg-theme-surface text-theme-secondary'
                    }`}
                  >
                    <meta.Icon size={16} />
                    <span>{meta.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <label className="flex items-center gap-2.5 p-3 rounded-xl bg-theme-surface-alt border border-theme-border text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={offlineIsImpulse}
              onChange={(e) => setOfflineIsImpulse(e.target.checked)}
              className="w-4 h-4 accent-theme-terra rounded"
            />
            <span className="text-theme-primary font-medium">
              Colocar na Quarentena de Impulsos (48h)
            </span>
          </label>

          <button
            type="submit"
            disabled={!offlineAmount || !offlineDesc.trim()}
            className="w-full py-3.5 rounded-xl bg-theme-sage text-white font-bold text-sm shadow-sm hover:opacity-90 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
          >
            <Check size={18} strokeWidth={3} />
            <span>Salvar Gasto Offline 🌿</span>
          </button>
        </form>
      )
    }

    switch (phase.tag) {

      // ── MANUAL_INPUT ───────────────────────────────────────────
      case 'manual_input': {
        const manualMessage = phase.message
        return (
          <div className="flex flex-col gap-4 py-2 font-sans animate-modal-slide-up">
            <div className="p-4 rounded-2xl bg-theme-terra-light border border-theme-terra/40 text-theme-terra-text space-y-1.5">
              <p className="font-bold text-sm flex items-center gap-1.5">
                <MicOff size={18} />
                <span>Vamos registrar digitando! 🌿</span>
              </p>
              <p className="text-xs opacity-90 leading-relaxed">
                {manualMessage}
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-theme-primary mb-1">
                Cole ou digite seu gasto aqui
              </label>
              <textarea
                rows={3}
                required
                autoFocus
                placeholder="Ex: Gastei 35 reais no almoço"
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                className="w-full p-3 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm focus:outline-none focus:ring-2 focus:ring-theme-sage/40 resize-none"
              />
            </div>

            <button
              type="button"
              disabled={!manualText.trim()}
              onClick={() => {
                if (manualText.trim()) {
                  void processTranscript(manualText.trim())
                  setManualText('')
                }
              }}
              className="w-full py-3.5 rounded-xl bg-theme-sage text-white font-bold text-sm shadow-sm hover:opacity-90 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
            >
              <Sparkles size={18} />
              <span>Processar com IA ✨</span>
            </button>

            {isSupported && (
              <button
                type="button"
                onClick={handleStartListening}
                className="w-full py-3 rounded-xl border border-theme-border bg-theme-surface-alt text-theme-secondary font-bold text-xs flex items-center justify-center gap-2 active:scale-95 transition-transform"
              >
                <Mic size={16} />
                <span>Tentar usar o microfone</span>
              </button>
            )}
          </div>
        )
      }

      // ── IDLE ───────────────────────────────────────────────────
      case 'idle':
        if (isPermissionDenied || !isSupported) {
          return (
            <div className="flex flex-col gap-4 py-2 font-sans animate-modal-slide-up">
              <div className="p-4 rounded-2xl bg-theme-terra-light border border-theme-terra/40 text-theme-terra-text space-y-1.5">
                <p className="font-bold text-sm flex items-center gap-1.5">
                  <MicOff size={18} />
                  <span>Não conseguimos ouvir sua voz! 🌿</span>
                </p>
                <p className="text-xs opacity-90 leading-relaxed">
                  {!isSupported ? UNSUPPORTED_VOICE_MESSAGE : PERMISSION_DENIED_MESSAGE}
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-theme-primary mb-1">
                  Cole ou digite seu gasto aqui
                </label>
                <textarea
                  rows={3}
                  required
                  autoFocus
                  placeholder="Ex: Gastei 35 reais no almoço"
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                  className="w-full p-3 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm focus:outline-none focus:ring-2 focus:ring-theme-sage/40 resize-none"
                />
              </div>

              <button
                type="button"
                disabled={!manualText.trim()}
                onClick={() => {
                  if (manualText.trim()) {
                    void processTranscript(manualText.trim())
                    setManualText('')
                  }
                }}
                className="w-full py-3.5 rounded-xl bg-theme-sage text-white font-bold text-sm shadow-sm hover:opacity-90 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
              >
                <Sparkles size={18} />
                <span>Processar com IA ✨</span>
              </button>

              {isSupported && (
                <button
                  type="button"
                  onClick={handleStartListening}
                  className="w-full py-3 rounded-xl border border-theme-border bg-theme-surface-alt text-theme-secondary font-bold text-xs flex items-center justify-center gap-2 active:scale-95 transition-transform"
                >
                  <Mic size={16} />
                  <span>Tentar usar o microfone</span>
                </button>
              )}
            </div>
          )
        }

        return (
          <div className="flex flex-col items-center gap-5 py-4">
            <div
              className="w-20 h-20 rounded-full flex items-center justify-center"
              style={{ background: 'var(--color-sage-light)' }}
            >
              <Mic size={40} style={{ color: 'var(--color-sage)' }} />
            </div>
            <div className="text-center">
              <p className="text-lg font-bold text-theme-primary font-sans mb-1">
                Pronto para ouvir
              </p>
              <p className="text-sm text-theme-secondary font-sans">
                Toque em iniciar e fale seu gasto
              </p>
            </div>
            <button
              id="btn-start-voice"
              onClick={handleStartListening}
              className="w-full py-4 rounded-2xl text-white font-bold text-base font-sans active:scale-95 transition-transform"
              style={{ background: 'var(--color-sage)' }}
            >
              🎙️ Iniciar gravação
            </button>
          </div>
        )

      // ── LISTENING ─────────────────────────────────────────────
      case 'listening':
        return (
          <div className="flex flex-col items-center gap-5 py-2">
            <div className="text-center">
              <p className="text-sm font-semibold text-theme-muted uppercase tracking-widest font-sans mb-1">
                Ouvindo...
              </p>
              <p className="text-xs text-theme-muted font-sans">
                Fale seu gasto e pare de falar para processar
              </p>
            </div>

            <SoundWave active={isListening} />

            <div
              className="w-full rounded-2xl px-4 py-3 min-h-[4rem] flex items-center justify-center"
              style={{
                background:  'var(--color-surface-alt)',
                border:      '1px solid var(--color-border)',
              }}
            >
              {(transcript || interimTranscript) ? (
                <LiveTranscript
                  finalText={transcript}
                  interimText={interimTranscript}
                />
              ) : (
                <p className="text-sm text-theme-muted italic font-sans text-center">
                  "Gastei 45 reais no mercado..."
                </p>
              )}
            </div>

            <button
              id="btn-stop-voice"
              onClick={handleStopListening}
              className="w-full py-4 rounded-2xl font-bold text-base font-sans active:scale-95 transition-transform flex items-center justify-center gap-2"
              style={{
                background:  'var(--color-surface-alt)',
                border:      '1px solid var(--color-border)',
                color:       'var(--color-text-primary)',
              }}
            >
              <Square size={16} />
              Parar e processar
            </button>
          </div>
        )

      // ── PROCESSING ────────────────────────────────────────────
      case 'processing':
        return (
          <div className="flex flex-col items-center gap-5 py-6">
            <div
              className="w-20 h-20 rounded-full flex items-center justify-center"
              style={{ background: 'var(--color-sage-light)' }}
            >
              <Loader2
                size={36}
                className="animate-spin"
                style={{ color: 'var(--color-sage)' }}
              />
            </div>
            <div className="text-center">
              <p className="text-lg font-bold text-theme-primary font-sans mb-1">
                Entendendo...
              </p>
              <p className="text-sm text-theme-secondary font-sans">
                A IA está analisando o que você falou
              </p>
            </div>
            <div
              className="w-full rounded-xl px-4 py-3"
              style={{ background: 'var(--color-surface-alt)', border: '1px solid var(--color-border)' }}
            >
              <p className="text-sm text-theme-secondary italic font-sans text-center">
                "{phase.transcript}"
              </p>
            </div>
          </div>
        )

      // ── COMPLETING (confirmation_required / offline / demo) ───
      case 'completing': {
        const { plan, idempotencyKey } = phase
        const visible = resolveVisibleCompletionFields(plan, editOperation)
        const inferredChips: string[] = []
        if (!visible.showAmount && editAmount.trim()) {
          inferredChips.push(`Valor: R$ ${editAmount.trim()}`)
        }
        if (!visible.showOperation && editOperation) {
          inferredChips.push(`Tipo: ${OPERATION_LABELS[editOperation]}`)
        }
        if (!visible.showCategory && editOperation === 'income') {
          inferredChips.push(`Pote: ${CATEGORY_META.extra_income.label}`)
        } else if (!visible.showCategory && editCategory) {
          inferredChips.push(`Pote: ${CATEGORY_META[editCategory].label}`)
        }

        return (
          <form
            onSubmit={(e) => handleCompleteSubmit(e, plan, idempotencyKey)}
            className="flex flex-col gap-4 py-2 font-sans animate-modal-slide-up"
          >
            <div className="p-3.5 rounded-2xl bg-theme-terra-light border border-theme-terra/40 text-theme-terra-text space-y-1">
              <p className="font-bold text-sm">{plan.message}</p>
              {inferredChips.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {inferredChips.map((chip) => (
                    <span
                      key={chip}
                      className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-theme-surface border border-theme-border text-theme-primary"
                    >
                      ✓ {chip}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="voice-edit-transcript"
                className="block text-xs font-bold text-theme-primary mb-1"
              >
                O que você disse (pode editar)
              </label>
              <input
                id="voice-edit-transcript"
                type="text"
                required
                maxLength={120}
                value={editTranscript}
                onChange={(e) => {
                  setEditTranscript(e.target.value)
                  if (editValidationError) setEditValidationError(null)
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
              />
            </div>

            {visible.showAmount && (
              <div>
                <label
                  htmlFor="voice-edit-amount"
                  className="block text-xs font-bold text-theme-primary mb-1"
                >
                  Valor (R$)
                </label>
                <input
                  id="voice-edit-amount"
                  type="text"
                  inputMode="decimal"
                  autoFocus
                  placeholder="Ex: 35,50"
                  value={editAmount}
                  onChange={(e) => {
                    setEditAmount(e.target.value)
                    if (editValidationError) setEditValidationError(null)
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-base font-bold focus:outline-none focus:ring-2 focus:ring-theme-sage/40"
                />
              </div>
            )}

            {visible.showOperation && (
              <div>
                <p className="text-xs font-bold text-theme-primary mb-1.5">
                  Tipo de registro
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {OPERATION_OPTIONS.map((option) => {
                    const isSelected = editOperation === option.value
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => {
                          setEditOperation(option.value)
                          if (editValidationError) setEditValidationError(null)
                        }}
                        className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition-all ${
                          isSelected
                            ? 'border-theme-sage bg-theme-sage-light text-theme-sage-text ring-2 ring-theme-sage/20'
                            : 'border-theme-border bg-theme-surface text-theme-secondary'
                        }`}
                      >
                        {option.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {visible.showCategory && (
              <div>
                <p className="text-xs font-bold text-theme-primary mb-1.5">
                  Pote
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(['survival', 'future', 'free'] as ExpenseBucketCategory[]).map((cat) => {
                    const meta = CATEGORY_META[cat]
                    const isSelected = editCategory === cat
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          setEditCategory(cat)
                          if (editValidationError) setEditValidationError(null)
                        }}
                        className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all flex flex-col items-center gap-1 ${
                          isSelected
                            ? 'border-theme-sage bg-theme-sage-light text-theme-sage-text ring-2 ring-theme-sage/20'
                            : 'border-theme-border bg-theme-surface text-theme-secondary'
                        }`}
                      >
                        <meta.Icon size={16} />
                        <span>{meta.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {editValidationError && (
              <p
                role="alert"
                className="text-xs font-semibold text-theme-danger px-1"
              >
                {editValidationError}
              </p>
            )}

            <div className="flex gap-3 pt-1">
              {isSupported && isOnline && (
                <button
                  type="button"
                  onClick={handleStartListening}
                  className="flex-1 py-3.5 rounded-2xl font-bold text-sm font-sans active:scale-95 transition-transform flex items-center justify-center gap-2 border border-theme-border bg-theme-surface-alt text-theme-secondary"
                >
                  <Mic size={16} />
                  Regravar
                </button>
              )}
              <button
                id="btn-complete-confirm"
                type="submit"
                className="flex-2 flex-grow py-3.5 rounded-2xl font-bold text-sm text-white font-sans active:scale-95 transition-transform flex items-center justify-center gap-2"
                style={{ background: 'var(--color-sage)' }}
              >
                <Check size={16} />
                Confirmar
              </button>
            </div>
          </form>
        )
      }

      // ── CONFIRMING ────────────────────────────────────────────
      case 'confirming': {
        const { parsed } = phase
        const meta = CATEGORY_META[parsed.category]
        const CatIcon = meta.Icon
        const copy = getVoiceConfirmationCopy(parsed)

        return (
          <div className="flex flex-col gap-4 py-2">
            <p className="text-sm font-bold text-theme-muted uppercase tracking-widest font-sans text-center">
              {copy.heading}
            </p>

            {/* Parsed result card */}
            <div
              className="rounded-2xl p-5 space-y-4"
              style={{ background: 'var(--color-surface-alt)', border: '1px solid var(--color-border)' }}
            >
              {/* Amount */}
              <div className="text-center">
                <span
                  className="text-4xl font-bold text-theme-primary"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {formatCurrency(parsed.amount)}
                </span>
              </div>

              {/* Description */}
              <p className="text-base text-theme-primary text-center font-sans">
                {parsed.description}
              </p>

              {/* Category pill */}
              <div className="flex justify-center">
                <div
                  className="flex items-center gap-2 rounded-full px-4 py-1.5"
                  style={{ background: meta.bgVar }}
                >
                  <CatIcon size={14} style={{ color: meta.colorVar }} />
                  <span
                    className="text-sm font-bold font-sans"
                    style={{ color: meta.colorVar }}
                  >
                    {meta.label}
                  </span>
                </div>
              </div>

              {/* Impulse warning */}
              {copy.quarantineCallout && (
                <div
                  className="flex items-start gap-2 rounded-xl px-3 py-2.5"
                  style={{
                    background:  'var(--color-terra-light)',
                    border:      '1px solid var(--color-terra)',
                  }}
                >
                  <ShoppingBag
                    size={15}
                    className="shrink-0 mt-0.5"
                    style={{ color: 'var(--color-terra-text)' }}
                  />
                  <p
                    className="text-xs font-semibold font-sans leading-snug"
                    style={{ color: 'var(--color-terra-text)' }}
                  >
                    {copy.quarantineCallout}
                  </p>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="flex gap-3">
              <button
                id="btn-confirm-cancel"
                onClick={handleStartListening}
                className="flex-1 py-3.5 rounded-2xl font-bold text-sm font-sans active:scale-95 transition-transform flex items-center justify-center gap-2"
                style={{
                  background: 'var(--color-surface-alt)',
                  border:     '1px solid var(--color-border)',
                  color:      'var(--color-text-secondary)',
                }}
              >
                <MicOff size={16} />
                Regravar
              </button>
              <button
                id="btn-confirm-save"
                onClick={() => handleConfirm(parsed)}
                className="flex-2 flex-grow py-3.5 rounded-2xl font-bold text-sm text-white font-sans active:scale-95 transition-transform flex items-center justify-center gap-2"
                style={{ background: 'var(--color-sage)' }}
              >
                <Check size={16} />
                {copy.confirmLabel}
              </button>
            </div>
          </div>
        )
      }

      // ── SUCCESS ───────────────────────────────────────────────
      case 'success': {
        const meta = CATEGORY_META[phase.parsed.category]
        const copy = getVoiceConfirmationCopy(phase.parsed)
        return (
          <div className="flex flex-col items-center gap-5 py-4">
            {/* Animated checkmark */}
            <div
              className="w-20 h-20 rounded-full flex items-center justify-center animate-check-pop"
              style={{ background: 'var(--color-sage-light)' }}
            >
              <Check size={40} strokeWidth={3} style={{ color: 'var(--color-sage)' }} />
            </div>

            <div className="text-center">
              <p
                className="text-2xl font-bold text-theme-primary mb-1"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {formatCurrency(phase.parsed.amount)}
              </p>
              <p className="text-sm text-theme-secondary font-sans">
                {phase.parsed.description}
              </p>
              <div className="flex justify-center mt-2">
                <span
                  className="text-xs font-bold px-3 py-1 rounded-full font-sans"
                  style={{ background: meta.bgVar, color: meta.colorVar }}
                >
                  {meta.label}
                </span>
              </div>
            </div>

            <div className="w-full">
              <UndoSnackbar message={copy.snackbarText} onUndo={handleUndo} />
            </div>
          </div>
        )
      }

      // ── ERROR ─────────────────────────────────────────────────
      case 'error':
        return (
          <div className="flex flex-col items-center gap-4 py-4">
            <div
              className="w-20 h-20 rounded-full flex items-center justify-center"
              style={{ background: 'var(--color-danger-light)' }}
            >
              <AlertCircle size={40} style={{ color: 'var(--color-danger)' }} />
            </div>
            <div className="text-center">
              <p className="text-base font-bold text-theme-primary font-sans mb-1">
                Algo deu errado
              </p>
              <p className="text-sm text-theme-secondary font-sans">
                {phase.message}
              </p>
            </div>
            <button
              id="btn-retry-voice"
              onClick={handleStartListening}
              className="w-full py-4 rounded-2xl font-bold text-base text-white font-sans active:scale-95 transition-transform flex items-center justify-center gap-2"
              style={{ background: 'var(--color-sage)' }}
            >
              <RotateCcw size={18} />
              Tentar novamente
            </button>
            <button
              type="button"
              onClick={() => setPhase({ tag: 'manual_input', message: 'Sem problemas! Digite seu gasto abaixo.' })}
              className="w-full py-3 rounded-2xl font-bold text-sm text-theme-secondary font-sans border border-theme-border bg-theme-surface-alt active:scale-95 transition-transform"
            >
              Digitar em vez de falar
            </button>
          </div>
        )
    }
  }

  // ─────────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────────

  const showCloseButton = phase.tag !== 'success'
  const backdropOnClick = canDismissVoiceModalOnBackdrop(phase.tag) ? handleClose : undefined

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40"
        style={{ background: 'rgba(58, 50, 44, 0.4)', backdropFilter: 'blur(4px)' }}
        onClick={backdropOnClick}
        aria-hidden="true"
      />

      {/* Bottom sheet */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Registrar gasto por voz"
        className="fixed bottom-0 left-0 right-0 z-50 animate-modal-slide-up"
        style={{
          background:      'var(--color-surface)',
          borderRadius:    '1.5rem 1.5rem 0 0',
          boxShadow:       '0 -4px 32px rgba(58, 50, 44, 0.12)',
          paddingBottom:   'env(safe-area-inset-bottom, 16px)',
        }}
      >
        {/* Handle bar */}
        <div className="flex justify-center pt-3 pb-1" aria-hidden="true">
          <div
            className="w-12 h-1 rounded-full"
            style={{ background: 'var(--color-border-strong)' }}
          />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3">
          <p className="text-sm font-bold text-theme-secondary uppercase tracking-widest font-sans">
            🌿 Novo registro
          </p>
          {showCloseButton && (
            <button
              id="btn-modal-close"
              onClick={handleClose}
              aria-label="Fechar modal"
              className="w-9 h-9 rounded-xl flex items-center justify-center active:scale-90 transition-transform"
              style={{
                background: 'var(--color-surface-alt)',
                border:     '1px solid var(--color-border)',
                color:      'var(--color-text-secondary)',
              }}
            >
              <X size={18} />
            </button>
          )}
        </div>

        {/* Phase content */}
        <div className="px-5 pb-5">{renderContent()}</div>
      </div>
    </>
  )
}
