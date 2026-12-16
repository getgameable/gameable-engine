/** Host-only persistence, lighting, stat bars, and restart control. */
import type { Engine } from 'gameable/core';
import type { Sandbox } from 'gameable/host';
import type { GameEvent } from 'gameable';
import type { DirectionalLight } from 'three/webgpu';
import { loadSave, SAVE_KEY, storeSave } from './save';
interface HudSource {
  readonly hudModel: unknown;
  readonly events: GameEvent[];
}
export function installCampPage(
  engine: Engine,
  sandbox: Sandbox,
  adapter: HudSource,
  sun: DirectionalLight | null,
): void {
  let storage: Storage | null = null;
  try {
    storage = window.localStorage;
    const saved = loadSave(storage);
    if (saved)
      adapter.events.push({
        tag: 'ui',
        val: {
          kind: 'submit',
          id: 'survival-craft:load',
          value: JSON.stringify(saved),
          target: '',
          x: 0,
          y: 0,
        },
      });
  } catch {
    /* Private browser. */
  }
  const restart = document.createElement('button');
  restart.className = 'gm-pill survival-restart';
  restart.textContent = 'New run';
  document.body.append(restart);
  let resetting = false;
  const reset = (): void => {
    resetting = true;
    try {
      storage?.removeItem(SAVE_KEY);
    } catch {
      /* Storage can become unavailable after boot. */
    }
    location.reload();
  };
  restart.addEventListener('click', reset);
  window.addEventListener('keydown', (event) => {
    if (event.code === 'KeyR') reset();
  });
  let lastSaved = 0;
  const save = (): void => {
    const model = adapter.hudModel as { save?: string } | null;
    const raw = model?.save;
    if (storage && raw && !sandbox.dead && !resetting) storeSave(raw, storage);
  };
  engine.events.on('engine:frame', ({ frame }) => {
    if (frame - lastSaved >= 300 && !sandbox.dead) {
      save();
      lastSaved = frame;
    }
    const model = adapter.hudModel as { text?: Record<string, string> } | null;
    const phase = model?.text?.phase ?? '';
    if (sun)
      sun.intensity = phase.startsWith('night') ? 0.18 : phase.startsWith('dusk') ? 0.8 : 2.1;
  });
  window.addEventListener('pagehide', save);
}
