import { keyIndex } from './keycodes';

/**
 * A touch-only overlay. The capture owns key edges and focus/suspend handling.
 *
 * @param bindings Guest-declared labels and virtual key names.
 * @param set Capture's virtual button sink.
 * @param parent Overlay container.
 * @returns Overlay disposal, including release of held buttons.
 */
export function createActionButtons(
  bindings: readonly { label: string; key: string }[],
  set: (index: number, down: boolean) => void,
  parent: HTMLElement = document.body,
): { dispose(): void } {
  const doc = parent.ownerDocument;
  const root = doc.createElement('div');
  root.className = 'gameable-action-buttons';
  const style = doc.createElement('style');
  style.textContent = `
.gameable-action-buttons { display:none; position:absolute; right:28px; bottom:28px; gap:10px; z-index:20; pointer-events:none; }
@media (any-pointer:coarse) { .gameable-action-buttons { display:flex; } }
.gameable-action-buttons button { pointer-events:auto; touch-action:none; border:1.5px solid var(--border, #2e2f36); border-radius:999px; background:var(--s2, #24252b); color:var(--text, #f2f2f4); padding:18px 28px; font:700 13px 'Plus Jakarta Sans',sans-serif; }
.gameable-action-buttons button:focus-visible { outline:2px solid var(--pink, #ff7ab8); outline-offset:3px; }
.gameable-action-buttons button:active { background:var(--mint, #74ecc6); color:var(--onmint, #0e1f1a); }
`;
  root.append(style);
  const releases: (() => void)[] = [];
  for (const binding of bindings) {
    const index = keyIndex(binding.key);
    if (index < 135 || index >= 167) continue;
    const button = doc.createElement('button');
    button.type = 'button';
    button.textContent = binding.label;
    const pointers = new Set<number>();
    const release = (): void => {
      pointers.clear();
      set(index, false);
    };
    releases.push(release);
    button.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      e.preventDefault();
      e.stopPropagation();
      pointers.add(e.pointerId);
      set(index, true);
      try {
        button.setPointerCapture(e.pointerId);
      } catch {
        /* detached/test pointer */
      }
    });
    const up = (e: PointerEvent): void => {
      if (!pointers.delete(e.pointerId)) return;
      e.preventDefault();
      e.stopPropagation();
      if (pointers.size === 0) set(index, false);
    };
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    button.addEventListener('lostpointercapture', up);
    doc.defaultView?.addEventListener('blur', release);
    root.append(button);
  }
  parent.append(root);
  return {
    dispose(): void {
      for (const release of releases) {
        release();
        doc.defaultView?.removeEventListener('blur', release);
      }
      root.remove();
    },
  };
}
