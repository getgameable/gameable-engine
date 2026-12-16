import { parseManifest } from 'gameable/assets';
import { audio } from 'gameable/audio';
import { createEngine } from 'gameable/core';
import { input } from 'gameable/input';
import {
  createEngineAdapter,
  createEngineHost,
  createGameSlot,
  createHostLoop,
  createSandbox,
} from 'gameable/host';
import manifestData from './assets.json';
import game from './game';
import './style.css';

/** Minimal direct-mode host; music starts only after the player's start gesture. */
async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#canvas')!;
  const start = document.querySelector<HTMLButtonElement>('#start')!;
  const status = document.querySelector<HTMLElement>('#status')!;
  const sound = audio();
  const modules = [input({ target: window }), sound];
  const slot = createGameSlot();
  // Host-only URLs respect Vite's base; the guest addresses song/tick by id.
  const manifest = parseManifest(manifestData, { baseUrl: import.meta.env.BASE_URL });
  const engine = await createEngine({
    canvas,
    manifest,
    renderer: { backend: 'auto' },
    modules: [...modules, slot.module],
  });
  engine.renderer.setClearColor(
    getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim(),
  );
  await engine.assets.load('tick');
  await sound.decodeAsset('tick');
  const adapter = createEngineAdapter(engine, { modules });
  const host = createEngineHost(engine, adapter, { seed: 1 });
  start.disabled = false;
  status.textContent = '120 BPM · 4/4 · Space on every beat after the four-beat count-in.';
  start.addEventListener('click', () => {
    start.disabled = true;
    sound.unlock?.unlock();
    void (async () => {
      const sandbox = await createSandbox({ mode: 'direct', game, host });
      await slot.attach(createHostLoop(engine, sandbox, adapter, { seed: 1 }), engine.ctx);
      start.hidden = true;
      engine.start();
    })().catch(fail);
  });
  window.addEventListener('keydown', (event) => {
    if (event.code === 'Space') event.preventDefault();
  });
  window.addEventListener('pagehide', () => void engine.dispose(), { once: true });
}

/** Surface startup errors in the page. */
function fail(error: unknown): void {
  const status = document.querySelector<HTMLElement>('#status')!;
  status.textContent = error instanceof Error ? error.message : String(error);
  status.classList.add('gm-error');
}

void main().catch(fail);
