import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';

let lastHapticMs = 0;

/** Trigger subtle native haptic or web vibration feedback on interactive touch. */
export function triggerTouchHaptic(kind: 'light' | 'medium' = 'light'): void {
  const now = Date.now();
  if (now - lastHapticMs < 38) return;
  lastHapticMs = now;

  if (typeof window !== 'undefined') {
    const win = window as unknown as {
      __TRANSIT_HAPTICS__?: { count: number; lastAt: number; lastKind: 'light' | 'medium' };
    };
    const prev = win.__TRANSIT_HAPTICS__?.count || 0;
    win.__TRANSIT_HAPTICS__ = {
      count: prev + 1,
      lastAt: now,
      lastKind: kind,
    };
  }

  try {
    if (Capacitor.isNativePlatform()) {
      void Haptics.impact({
        style: kind === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light,
      }).catch(() => {});
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(kind === 'medium' ? 14 : 9);
    }
  } catch {
    // ignore unsupported environments
  }
}
