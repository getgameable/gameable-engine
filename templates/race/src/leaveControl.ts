import type { HudElement } from 'gameable/host';

/** @returns A badge action and a promise for this boot's end. */
export function installLeave() {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Leave';
  let leave: () => void = () => undefined;
  const left = new Promise<void>((resolve) => { leave = resolve; });
  const onClick = (event: MouseEvent): void => {
    event.stopPropagation();
    leave();
  };
  button.addEventListener('click', onClick);
  let offLayout: (() => void) | undefined;
  return {
    left,
    leave,
    mount(badge: HTMLElement, hud: HudElement): void {
      offLayout?.();
      badge.append(button);
      // Measure the actual row, including wrapped actions, rather than assuming a height.
      const measure = (): void => {
        hud.style.setProperty('--race-badge-bottom', `${badge.getBoundingClientRect().bottom}px`);
      };
      const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
      observer?.observe(badge);
      window.addEventListener('resize', measure);
      measure();
      offLayout = () => {
        observer?.disconnect();
        window.removeEventListener('resize', measure);
      };
    },
    dispose(): void {
      offLayout?.();
      offLayout = undefined;
      button.removeEventListener('click', onClick);
      button.remove();
    },
  };
}
