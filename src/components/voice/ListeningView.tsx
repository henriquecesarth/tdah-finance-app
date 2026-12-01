import { Mic, Square } from 'lucide-react'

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

interface ListeningViewProps {
  mode: 'idle' | 'listening'
  isListening: boolean
  transcript: string
  interimTranscript: string
  onStartListening: () => void
  onStopListening: () => void
}

export function ListeningView({
  mode,
  isListening,
  transcript,
  interimTranscript,
  onStartListening,
  onStopListening,
}: ListeningViewProps) {
  if (mode === 'idle') {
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
          type="button"
          id="btn-start-voice"
          onClick={onStartListening}
          className="w-full py-4 rounded-2xl text-white font-bold text-base font-sans active:scale-95 transition-transform"
          style={{ background: 'var(--color-sage)' }}
        >
          🎙️ Iniciar gravação
        </button>
      </div>
    )
  }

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
        type="button"
        id="btn-stop-voice"
        onClick={onStopListening}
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
}
