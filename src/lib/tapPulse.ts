/** Global 380ms visible directional pulse on every tappable with ghost-finish on unmount. */

let portalEl: HTMLElement | null = null;
let installed = false;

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

export function triggerTapPulse(target: HTMLElement | null): void {
  if (!target || typeof window === 'undefined') return;
  const rect = target.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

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
  ghost.appendChild(ripple);

  const portal = getPortal();
  portal.appendChild(ghost);

  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.setTimeout(() => {
    ghost.remove();
  }, reduced ? 200 : 400);
}

export function installTapPulseListener(): () => void {
  if (installed || typeof document === 'undefined') return () => {};
  installed = true;

  const onPointerDown = (ev: PointerEvent) => {
    const el = (ev.target as HTMLElement | null)?.closest(
      '[data-tappable], button:not(:disabled), a[href], [role="tab"], [role="button"]'
    ) as HTMLElement | null;
    if (el) triggerTapPulse(el);
  };

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const el = (ev.target as HTMLElement | null)?.closest(
      '[data-tappable], button:not(:disabled), a[href], [role="tab"], [role="button"]'
    ) as HTMLElement | null;
    if (el) triggerTapPulse(el);
  };

  document.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true });
  document.addEventListener('keydown', onKeyDown, { passive: true, capture: true });
  return () => {
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('keydown', onKeyDown, true);
    installed = false;
  };
}
