import { useImperativeHandle, type Ref } from 'react'
import { X } from 'lucide-react'
import { canDismissVoiceModalOnBackdrop } from '../domain/voiceConfirmation'
import { useVoiceModalState } from '../hooks/useVoiceModalState'
import { CompletionForm } from './voice/CompletionForm'
import { ConfirmView } from './voice/ConfirmView'
import { ErrorView } from './voice/ErrorView'
import { ListeningView } from './voice/ListeningView'
import { ManualInputView } from './voice/ManualInputView'
import { OfflineQuickForm } from './voice/OfflineQuickForm'
import { ProcessingView } from './voice/ProcessingView'
import { SuccessView } from './voice/SuccessView'
import { PERMISSION_DENIED_MESSAGE, UNSUPPORTED_VOICE_MESSAGE } from './voice/voiceMeta'
import type { ParsedTransaction } from '../types/finance'

export interface VoiceInputModalHandle {
  startFromUserGesture: () => void
}

interface VoiceInputModalProps {
  ref?: Ref<VoiceInputModalHandle>
  isOpen: boolean
  autoStartOnOpen?: boolean
  onClose: () => void
  /** Called only after the 3-second undo window closes without cancellation */
  onTransactionSaved: (transaction: ParsedTransaction) => void
  onPurchaseDecision: (transaction: ParsedTransaction) => void
}

export function VoiceInputModal({
  ref,
  isOpen,
  autoStartOnOpen = true,
  onClose,
  onTransactionSaved,
  onPurchaseDecision,
}: VoiceInputModalProps) {
  const state = useVoiceModalState({
    isOpen,
    autoStartOnOpen,
    onClose,
    onTransactionSaved,
    onPurchaseDecision,
  })

  useImperativeHandle(ref, () => ({
    startFromUserGesture: state.startFromUserGesture,
  }), [state.startFromUserGesture])

  if (!isOpen) return null

  const { phase } = state

  function renderContent() {
    if (
      !state.isOnline
      && phase.tag !== 'completing'
      && phase.tag !== 'confirming'
      && phase.tag !== 'success'
    ) {
      return (
        <OfflineQuickForm
          offlineAmount={state.offlineAmount}
          onAmountChange={state.setOfflineAmount}
          offlineDesc={state.offlineDesc}
          onDescChange={state.setOfflineDesc}
          offlineCategory={state.offlineCategory}
          onCategoryChange={state.setOfflineCategory}
          offlineIsImpulse={state.offlineIsImpulse}
          onImpulseChange={state.setOfflineIsImpulse}
          onSubmit={state.handleOfflineSubmit}
        />
      )
    }

    switch (phase.tag) {
      case 'manual_input':
        return (
          <ManualInputView
            title="Vamos registrar digitando! 🌿"
            message={phase.message}
            manualText={state.manualText}
            onManualTextChange={state.setManualText}
            onSubmit={state.submitManualText}
            isSupported={state.isSupported}
            onTryMicrophone={state.handleStartListening}
          />
        )

      case 'idle':
        if (state.isPermissionDenied || !state.isSupported) {
          return (
            <ManualInputView
              title="Não conseguimos ouvir sua voz! 🌿"
              message={!state.isSupported ? UNSUPPORTED_VOICE_MESSAGE : PERMISSION_DENIED_MESSAGE}
              manualText={state.manualText}
              onManualTextChange={state.setManualText}
              onSubmit={state.submitManualText}
              isSupported={state.isSupported}
              onTryMicrophone={state.handleStartListening}
            />
          )
        }
        return (
          <ListeningView
            mode="idle"
            isListening={state.isListening}
            transcript={state.transcript}
            interimTranscript={state.interimTranscript}
            onStartListening={state.handleStartListening}
            onStopListening={state.handleStopListening}
          />
        )

      case 'listening':
        return (
          <ListeningView
            mode="listening"
            isListening={state.isListening}
            transcript={state.transcript}
            interimTranscript={state.interimTranscript}
            onStartListening={state.handleStartListening}
            onStopListening={state.handleStopListening}
          />
        )

      case 'processing':
        return <ProcessingView transcript={phase.transcript} />

      case 'completing':
        return (
          <CompletionForm
            plan={phase.plan}
            editTranscript={state.editTranscript}
            onTranscriptChange={state.updateEditTranscript}
            editAmount={state.editAmount}
            onAmountChange={state.updateEditAmount}
            editOperation={state.editOperation}
            onOperationChange={state.updateEditOperation}
            editCategory={state.editCategory}
            onCategoryChange={state.updateEditCategory}
            editValidationError={state.editValidationError}
            canReRecord={state.isSupported && state.isOnline}
            onReRecord={state.handleStartListening}
            onSubmit={(e) => state.handleCompleteSubmit(e, phase.plan, phase.idempotencyKey)}
          />
        )

      case 'confirming':
        return (
          <ConfirmView
            parsed={phase.parsed}
            onReRecord={state.handleStartListening}
            onConfirm={state.handleConfirm}
          />
        )

      case 'success':
        return <SuccessView parsed={phase.parsed} onUndo={state.handleUndo} />

      case 'error':
        return (
          <ErrorView
            message={phase.message}
            onRetryVoice={state.handleStartListening}
            onSwitchToManual={() => state.openManualInput('Sem problemas! Digite seu gasto abaixo.')}
          />
        )
    }
  }

  const showCloseButton = phase.tag !== 'success'
  const backdropOnClick = canDismissVoiceModalOnBackdrop(phase.tag)
    ? state.handleClose
    : undefined

  return (
    <>
      <div
        className="fixed inset-0 z-40"
        style={{ background: 'rgba(58, 50, 44, 0.4)', backdropFilter: 'blur(4px)' }}
        onClick={backdropOnClick}
        aria-hidden="true"
      />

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
        <div className="flex justify-center pt-3 pb-1" aria-hidden="true">
          <div
            className="w-12 h-1 rounded-full"
            style={{ background: 'var(--color-border-strong)' }}
          />
        </div>

        <div className="flex items-center justify-between px-5 py-3">
          <p className="text-sm font-bold text-theme-secondary uppercase tracking-widest font-sans">
            🌿 Novo registro
          </p>
          {showCloseButton && (
            <button
              type="button"
              id="btn-modal-close"
              onClick={state.handleClose}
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

        <div className="px-5 pb-5">{renderContent()}</div>
      </div>
    </>
  )
}
