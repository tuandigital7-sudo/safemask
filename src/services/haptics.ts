/**
 * Lightweight, privacy-safe tactile haptics helper.
 * Uses Web Vibration API where supported on mobile Android/WebKit without requiring extra native bloat,
 * and fails silently on desktop or when unsupported.
 */
export function triggerLightHaptic(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(8);
    }
  } catch {
    // ignore
  }
}

export function triggerSuccessHaptic(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([12, 40, 18]);
    }
  } catch {
    // ignore
  }
}
