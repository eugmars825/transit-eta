import { triggerTouchHaptic } from './haptics';

/** Global tactile haptic & pointer-origin radial press feedback on interactive elements. */

let portalEl: HTMLElement | null = null;
let installed = false;

const INTERACTIVE_SELECTOR =
  '[data-tappable], button:not(:disabled), a[href], [role="tab"], [role="button"], [role="switch"], input[type="checkbox"], summary';

function getPortal(): HTMLElement {
  if (!portalEl || !document.body.contains(portalEl)) {
    portalEl = document.getElementById('tap-pulse-portal');
    if (!portalEl) {
      portalEl = document.createElement('div');
      portalEl.id = 'tap-pulse-portal';
      portalEl.setAttribute('aria-hidden', 'true');
      document.body.appendChild(portalEl);
    }
  }
  return portalEl;
}

export function triggerTapPulse(
  target: HTMLElement | null,
  clientX?: number,
  clientY?: number
): void {
  if (!target || typeof window === 'undefined') return;
  const rect = target.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const oxRaw = typeof clientX === 'number' && clientX > 0 ? clientX - rect.left : rect.width / 2;
  const oyRaw = typeof clientY === 'number' && clientY > 0 ? clientY - rect.top : rect.height / 2;
  const ox = Math.max(0, Math.min(rect.width, oxRaw));
  const oy = Math.max(0, Math.min(rect.height, oyRaw));

  const maxDist = Math.hypot(Math.max(ox, rect.width - ox), Math.max(oy, rect.height - oy));
  const diameter = Math.max(44, Math.ceil(maxDist * 2.15));

  const style = window.getComputedStyle(target);
  const ghost = document.createElement('div');
  ghost.className = 'tap-pulse-ghost';
  ghost.style.left = `${rect.left}px`;
  ghost.style.top = `${rect.top}px`;
  ghost.style.width = `${rect.width}px`;
  ghost.style.height = `${rect.height}px`;
  ghost.style.borderRadius = style.borderRadius || '0px';

  const ripple = document.createElement('div');
  ripple.className = 'tap-pulse-ripple';
  ripple.style.left = `${ox - diameter / 2}px`;
  ripple.style.top = `${oy - diameter / 2}px`;
  ripple.style.width = `${diameter}px`;
  ripple.style.height = `${diameter}px`;
  ghost.appendChild(ripple);

  const portal = getPortal();
  portal.appendChild(ghost);

  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.setTimeout(() => {
    ghost.remove();
  }, reduced ? 170 : 280);
}

export function installTapPulseListener(): () => void {
  if (installed || typeof document === 'undefined') return () => {};
  installed = true;

  const onPointerDown = (ev: PointerEvent) => {
    const el = (ev.target as HTMLElement | null)?.closest(INTERACTIVE_SELECTOR) as HTMLElement | null;
    if (!el) return;
    const kind = el.classList.contains('gq-pill-primary') ? 'medium' : 'light';
    triggerTouchHaptic(kind);
    triggerTapPulse(el, ev.clientX, ev.clientY);
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const el = (ev.target as HTMLElement | null)?.closest(INTERACTIVE_SELECTOR) as HTMLElement | null;
    if (!el) return;
    triggerTouchHaptic('light');
    triggerTapPulse(el);
  };

  document.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true });
  document.addEventListener('keydown', onKeyDown, { passive: true, capture: true });
  return () => {
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('keydown', onKeyDown, true);
    installed = false;
  };
}
