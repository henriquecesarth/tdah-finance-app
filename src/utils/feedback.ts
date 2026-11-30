/**
 * feedback.ts — Dopamine Feedback Utilities & Preferences
 *
 * Provides haptic vibration and Web Audio API sound effects.
 * All functions respect user preferences stored in localStorage
 * and gracefully handle unsupported browsers.
 */

const SOUND_KEY = 'tdah_sound_enabled'
const HAPTICS_KEY = 'tdah_haptics_enabled'

export function isSoundEnabled(): boolean {
  const val = localStorage.getItem(SOUND_KEY)
  return val === null ? true : val === 'true'
}

export function setSoundEnabled(enabled: boolean): void {
  localStorage.setItem(SOUND_KEY, String(enabled))
}

export function isHapticEnabled(): boolean {
  const val = localStorage.getItem(HAPTICS_KEY)
  return val === null ? true : val === 'true'
}

export function setHapticEnabled(enabled: boolean): void {
  localStorage.setItem(HAPTICS_KEY, String(enabled))
}

// ─────────────────────────────────────────────────────────────
// Haptic
// ─────────────────────────────────────────────────────────────

/**
 * Triggers a vibration pattern via the Vibration API (Android Chrome).
 * Silently ignored if disabled by user or unsupported.
 */
export function triggerHaptic(pattern: number | number[] = 80): void {
  if (!isHapticEnabled()) return

  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    navigator.vibrate(pattern)
  }
}

// ─────────────────────────────────────────────────────────────
// Web Audio API
// ─────────────────────────────────────────────────────────────

type AudioContextConstructor = typeof AudioContext

function getAudioContext(): AudioContext | null {
  try {
    const Ctor =
      (window.AudioContext as AudioContextConstructor | undefined) ??
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ((window as any).webkitAudioContext as AudioContextConstructor | undefined)
    return Ctor ? new Ctor() : null
  } catch {
    return null
  }
}

/**
 * Plays a soft three-note ascending chime (C5 → E5 → G5) using
 * the Web Audio API — no audio files required.
 */
export function playSuccessChime(): void {
  if (!isSoundEnabled()) return

  const ctx = getAudioContext()
  if (!ctx) return

  const notes = [
    { freq: 523.25, startAt: 0.0 },    // C5
    { freq: 659.25, startAt: 0.13 },   // E5
    { freq: 783.99, startAt: 0.26 },   // G5
  ]

  notes.forEach(({ freq, startAt }) => {
    const osc  = ctx.createOscillator()
    const gain = ctx.createGain()

    osc.connect(gain)
    gain.connect(ctx.destination)

    osc.type = 'sine'
    const t = ctx.currentTime + startAt

    osc.frequency.setValueAtTime(freq, t)

    // Soft fade in + long fade out for a warm, non-harsh chime
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(0.2, t + 0.025)
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.5)

    osc.start(t)
    osc.stop(t + 0.5)
  })

  // Close the context after all notes finish to free memory
  setTimeout(() => ctx.close().catch(() => {}), 2500)
}

/**
 * Plays a soft descending two-note "undo" sound.
 */
export function playUndoSound(): void {
  if (!isSoundEnabled()) return

  const ctx = getAudioContext()
  if (!ctx) return

  const notes = [
    { freq: 440, startAt: 0.0 },   // A4
    { freq: 349.23, startAt: 0.1 }, // F4
  ]

  notes.forEach(({ freq, startAt }) => {
    const osc  = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.type = 'sine'
    const t = ctx.currentTime + startAt
    osc.frequency.setValueAtTime(freq, t)
    gain.gain.setValueAtTime(0.15, t)
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35)
    osc.start(t)
    osc.stop(t + 0.35)
  })

  setTimeout(() => ctx.close().catch(() => {}), 1500)
}
