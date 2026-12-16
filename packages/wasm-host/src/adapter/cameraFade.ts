/**
 * Minimal seat-filtered full-screen camera fade. Kept separate from HUD/UI models.
 *
 * @param container
 * @param container.append
 * @example const fade = createCameraFade(container); fade.set(rows, 0);
 */
export function createCameraFade(container?: { append(...nodes: unknown[]): void }) {
  let element: HTMLDivElement | undefined;
  return {
    set(rows: unknown, seat: number): void {
      if (!Array.isArray(rows)) return;
      let r = 0,
        g = 0,
        b = 0,
        alpha = 0;
      for (const entry of rows) {
        if (!entry || typeof entry !== 'object') continue;
        const row = entry as Record<string, unknown>;
        if (row.seat !== seat) continue;
        if (
          typeof row.r !== 'number' ||
          typeof row.g !== 'number' ||
          typeof row.b !== 'number' ||
          typeof row.alpha !== 'number'
        )
          continue;
        if (![row.r, row.g, row.b, row.alpha].every(Number.isFinite)) continue;
        r = Math.round(clamp(row.r) * 255);
        g = Math.round(clamp(row.g) * 255);
        b = Math.round(clamp(row.b) * 255);
        alpha = clamp(row.alpha);
        break;
      }
      if (!element && alpha > 0 && typeof document !== 'undefined') {
        element = document.createElement('div');
        element.dataset.gameableCameraFade = '';
        Object.assign(element.style, {
          position: 'fixed',
          inset: '0',
          pointerEvents: 'none',
          zIndex: '2147483646',
        });
        (container ?? document.body).append(element);
      }
      if (element) {
        element.style.backgroundColor = `rgb(${String(r)}, ${String(g)}, ${String(b)})`;
        element.style.opacity = String(alpha);
      }
    },
    dispose(): void {
      element?.remove();
      element = undefined;
    },
  };
}
/**
 *
 * @param value
 */
function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}
