/**
 * mediaCleanup.ts — Helper to release hardware microphone tracks and audio resources.
 * Prevents memory leaks and unnecessary battery drain on mobile devices.
 */

export function cleanupMediaStream(stream: MediaStream | null): void {
  if (!stream) return
  try {
    stream.getTracks().forEach((track) => {
      if (track.readyState === 'live') {
        track.stop()
      }
    })
  } catch (err) {
    console.warn('[mediaCleanup] Error stopping tracks:', err)
  }
}

export function cleanupAudioContext(ctx: AudioContext | null): void {
  if (!ctx) return
  try {
    if (ctx.state !== 'closed') {
      void ctx.close()
    }
  } catch (err) {
    console.warn('[mediaCleanup] Error closing AudioContext:', err)
  }
}
