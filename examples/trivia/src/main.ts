import { createEngine } from 'gameable/core';
import {
  createEngineAdapter,
  createEngineHost,
  createGameSlot,
  createHostLoop,
  createSandbox,
  type Sandbox,
} from 'gameable/host';
import type { GameDefinition, HostApi } from 'gameable';
import manifest from './assets.json';

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const errorPanel = document.getElementById('error') as HTMLElement;
const testMode = new URLSearchParams(location.search).get('test') === '1';

declare global {
  interface Window {
    __AOS_READY__?: { mode: string; backend: string };
    __AOS_ERROR__?: string;
    __AOS_TEST__?: { ready: { mode: string; backend: string }; uiModel(): unknown };
  }
}

/** Display bootstrap and runtime errors. */
function fail(error: unknown): void {
  window.__AOS_ERROR__ = error instanceof Error ? error.message : String(error);
  errorPanel.textContent = window.__AOS_ERROR__;
  errorPanel.hidden = false;
  console.error(error);
}
window.addEventListener('error', (event) => fail(event.error ?? event.message));
window.addEventListener('unhandledrejection', (event) => fail(event.reason));

/** Load the same guest in either sandbox mode. */
async function makeSandbox(host: HostApi, definition: GameDefinition): Promise<Sandbox> {
  if (import.meta.env.GAMEABLE_MODE === 'wasm') {
    const base = new URL(import.meta.env.GAMEABLE_GUEST_URL, location.href);
    return createSandbox({
      mode: 'wasm',
      guestModuleUrl: base.href,
      getCoreModule: (path) => WebAssembly.compileStreaming(fetch(new URL(path, base).href)),
      getCoreBytes: (path) =>
        fetch(new URL(path, base).href).then(async (r) => new Uint8Array(await r.arrayBuffer())),
      host,
    });
  }
  return createSandbox({ mode: 'direct', game: definition, host });
}

/** Boot the fixed camera scene and retained DOM UI. */
async function main(): Promise<void> {
  const slot = createGameSlot();
  const engine = await createEngine({
    canvas,
    manifest,
    modules: [slot.module],
    fixedHz: 60,
    renderer: { backend: 'auto' },
  });
  const adapter = createEngineAdapter(engine);
  const host = createEngineHost(engine, adapter, { seed: 12345 });
  const sandbox = await makeSandbox(host, (await import('./game')).default);
  await slot.attach(createHostLoop(engine, sandbox, adapter, { seed: 12345 }), engine.ctx);
  const offReady = engine.events.on('engine:frame', ({ frame }) => {
    if (frame < 3) return;
    const ready = {
      mode: import.meta.env.GAMEABLE_MODE,
      backend: engine.ctx.caps.webgpu ? 'webgpu' : 'webgl',
    };
    window.__AOS_READY__ = ready;
    if (testMode) window.__AOS_TEST__ = { ready, uiModel: () => adapter.uiModel };
    offReady();
  });
  window.addEventListener(
    'pagehide',
    () => {
      void engine.dispose();
    },
    { once: true },
  );
  engine.start();
}
void main().catch(fail);
