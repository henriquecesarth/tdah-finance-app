import { Mic } from 'lucide-react'
import { useState } from 'react'

interface VoiceFABProps {
  onPress?: () => void
  /** Optional custom position class (defaults to floating above bottom nav) */
  className?: string
}

export function VoiceFAB({ onPress, className }: VoiceFABProps) {
  const [isPressed, setIsPressed] = useState(false)

  function handlePress() {
    setIsPressed(true)
    // Tactile feedback (Android)
    if ('vibrate' in navigator) {
      navigator.vibrate(30)
    }
    onPress?.()
    setTimeout(() => setIsPressed(false), 300)
  }

  return (
    <div
      className={
        className ??
        "fixed bottom-20 left-1/2 -translate-x-1/2 z-40 flex items-center justify-center pointer-events-none"
      }
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {/* Outer pulse ring — layer 1 (slowest) */}
      <span
        aria-hidden="true"
        className="absolute w-20 h-20 rounded-full animate-ping pointer-events-none"
        style={{
          background: 'rgba(135, 169, 107, 0.18)',
          animationDuration: '2.5s',
        }}
      />
      {/* Outer pulse ring — layer 2 */}
      <span
        aria-hidden="true"
        className="absolute w-16 h-16 rounded-full animate-ping pointer-events-none"
        style={{
          background: 'rgba(135, 169, 107, 0.14)',
          animationDuration: '2s',
          animationDelay: '0.4s',
        }}
      />

      {/* FAB button */}
      <button
        type="button"
        id="btn-voice-fab"
        aria-label="Registrar gasto por voz"
        onClick={handlePress}
        className={`
          pointer-events-auto
          relative w-14 h-14 rounded-full
          flex items-center justify-center
          transition-transform duration-150
          focus-visible:ring-4 focus-visible:outline-none
          ${isPressed ? 'scale-90' : 'scale-100 hover:scale-105 active:scale-95'}
        `}
        style={{
          background: 'var(--color-fab-gradient, var(--color-fab))',
          backgroundImage: 'linear-gradient(135deg, var(--color-fab) 0%, var(--color-fab-hover) 100%)',
          boxShadow: isPressed
            ? '0 2px 8px rgba(135,169,107,0.3)'
            : '0 4px 16px rgba(135,169,107,0.4)',
          outlineColor: 'var(--color-sage)',
        }}
      >
        {/* Inner top-shine */}
        <div
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{
            background: 'linear-gradient(to bottom, rgba(255,255,255,0.25) 0%, transparent 55%)',
          }}
        />
        {/* Mic icon */}
        <Mic
          size={24}
          className={`relative z-10 transition-transform duration-150 ${
            isPressed ? 'scale-90' : 'scale-100'
          }`}
          color="#ffffff"
          strokeWidth={2.5}
        />
      </button>
    </div>
  )
}
