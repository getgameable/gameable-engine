/**
 * The smallest possible host.
 *
 * A Gameable studio splat character, a camera, a one-entry manifest,
 * and the three calls that put a game module behind the wasm boundary —
 * `createEngineAdapter`, `createEngineHost`, `createHostLoop`. The fourth call,
 * `createCharacterBridge`, is what turns the guest's `spawn-character` into a
 * person standing in front of the camera.
 *
 * `?mode=` on the URL is only a label; which sandbox is built is decided at
 * build time by `gameable/vite` and read from
 * `import.meta.env.GAMEABLE_MODE`. `npm run dev` gives you `direct`;
 * `npm run build` gives you `wasm`. The same `src/game.ts` runs either way.
 */
import { parseManifest } from 'gameable/assets';
import { audio } from 'gameable/audio';
import { createEngine } from 'gameable/core';
import { input } from 'gameable/input';
import type { HostApi } from 'gameable';
import { parseShadowQuality, splat } from 'gameable/splat';
import {
  createEngineAdapter,
  createEngineHost,
  createGameSlot,
  createHostLoop,
  createSandbox,
  type Sandbox,
} from 'gameable/host';
import { Color } from 'three/webgpu';
import { createUi } from './ui';
import { createTalkHost } from './talk';
import { planPackages, readConfig } from './config';
import { showShadowInfo, standInPlace } from './shadowScene';

declare global {
  interface Window {
    /** Set once the first frames have been drawn, for the e2e suite. */
    __AOS_READY__?: { mode: string; backend: string };
    /** Anything that went wrong, so a failure is a message and not a blank canvas. */
    __AOS_ERROR__?: string;
    /** Which package this device loaded, and the publisher's choices as the page read them. */
    __AOS_PAGE__?: { package: 'level' | 'full'; setting: string; view: string; mode: string };
    /** `?lab=1` only: the engine and the character bridge, for the measurement scripts. */
    __AOS_LAB__?: { engine: unknown; characters: unknown };
    /** When the first frame with the character drew (`performance.now()`). */
    __AOS_READY_AT__?: number;
    /** `?then=` only: the full copy's upgrade, stage by stage (`performance.now()`). */
    __AOS_UPGRADE__?: { stages: Record<string, number>; done: boolean; error?: string };
  }
}

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const status = document.getElementById('status') as HTMLElement;
const ui = createUi();

/** Report startup and asynchronous character-loading failures in the page. */
function fail(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  window.__AOS_ERROR__ = message;
  status.textContent = message;
  status.classList.add('gm-error');
  console.error(error);
}

/**
 * Build the sandbox for whichever mode this bundle was built for.
 *
 * @param host The host services the guest imports.
 * @returns The sandbox.
 */
async function makeSandbox(host: HostApi): Promise<Sandbox> {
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
  const loaded = await import('./game');
  return createSandbox({ mode: 'direct', game: loaded.default, host });
}

/**
 * Boot the engine and start the loop.
 *
 * @returns Resolves once the loop is running.
 */
async function main(): Promise<void> {
  const modules = [input({ target: canvas }), splat(), audio()];
  const slot = createGameSlot();

  // Vite copies public/ into the build. BASE_URL also supports /play/wasm-hello/.
  // The guest sees only char.greeter; the descriptor resolves its sibling files.
  // A host may point ?character= at any exported character: a folder under
  // public/characters/ or a same-origin
  // character.json URL (Gameable CC's published pages); see ./config.
  // The id the guest addresses does not change.
  const config = readConfig();
  const params = new URLSearchParams(location.search);
  // A phone-sized, touch-first or small-memory device gets the lighter load; `?lite=1` asks
  // for it anywhere, `?lite=0` refuses it.
  const lite =
    params.get('lite') === '1' ||
    (params.get('lite') !== '0' &&
      ((matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 900) ||
        ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4));
  // Shadows show up by themselves (`?shadows=off|contact|simple|soft` overrides the device's
  // level); `?place=<folder>` stands the character in a place under public/places/, and
  // `?shadowinfo=1` shows which source chose the light.
  const shadows = parseShadowQuality(params.get('shadows')) ?? 'auto';
  const place = /^[a-z0-9_-]+$/i.exec(params.get('place') ?? '')?.[0] ?? null;
  // `?clips=/path/file.json` (repeatable): shared clip files a character on the new skeleton plays
  // besides its own (same-site paths only).
  const clips = params
    .getAll('clips')
    .filter((path) => /^\/[\w./-]+\.json$/.test(path) && !path.includes('..'));
  // The lighter load takes the host's lighter copy of the character when it offers one (`?level=`,
  // a published page's OGS level: about a third of the points and the download). A computer draws
  // it first and the full copy takes over once it is ready (`?first=full`: the full one alone).
  const pick = planPackages(config, lite, params.get('first') !== 'full');
  window.__AOS_PAGE__ = {
    package: pick.which,
    setting: config.setting,
    view: config.view,
    mode: config.mode,
  };
  const manifest = parseManifest({
    version: 1,
    assets: [
      {
        id: 'char.greeter',
        type: 'character',
        src: pick.src,
        tags: ['character'],
        rig: { backend: 'aosrig-splat', ...(clips.length > 0 ? { clips } : {}) },
      },
      ...(place
        ? [
            {
              id: 'place',
              type: 'splat',
              src: `${import.meta.env.BASE_URL}places/${place}/world.spz`,
            },
          ]
        : []),
    ],
  });

  // WebGPU where the browser has it, else the WebGL2 fallback (a phone or tablet without WebGPU):
  // an exported character draws on both.
  const engine = await createEngine({
    canvas,
    manifest,
    renderer: { backend: 'auto', antialias: false },
    modules: [...modules, slot.module],
  });
  engine.scene.background = new Color(
    getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim(),
  );

  const { createCharacterBridge } = await import('gameable/host/characters');
  const characters = createCharacterBridge({
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    // A phone (or ?lite=1) loads the character alone: no mouth interior, and no pose corrections
    // with the full package. The lighter copy keeps its own shoulder fix: its buffers are a third
    // of the full package's, and the correction adds under 1 MB to them.
    // `?mouth=plain|textured` draws the package's frozen mouth (mouth.glb) instead of the teeth.
    extras: {
      mouth: !lite,
      corrective: !lite || pick.which === 'level',
      mouthMesh: (['plain', 'textured'] as const).find((m) => m === params.get('mouth')) ?? 'off',
      keepSharedFiles: params.has('then') || pick.then !== null,
    },
    // The bridge's notices about the WebGL fallback are not this page's failure (its exported
    // characters draw there); any other warning means the export is incomplete.
    warn: (message) => {
      if (message.includes('on the WebGL fallback')) {
        console.info(message);
        return;
      }
      fail(
        `${message}. Import the complete Gameable studio export with npm run import:character -w examples/wasm-hello -- /path/to/extracted-character, then reload.`,
      );
    },
    shadows,
    // `?deform=wgsl` deforms on the WGSL compute path (WebGPU only) and `?deform=webgl-skin` in the vertex
    // stage (the WebGL fallback's own skin); without it, the TSL passes, the default on both backends.
    deform:
      (['tsl', 'wgsl', 'webgl-skin'] as const).find((d) => d === params.get('deform')) ?? 'tsl',
  });
  if (params.get('lab') === '1') window.__AOS_LAB__ = { engine, characters };
  if (place)
    void standInPlace(engine, characters, place, params.get('shadowinfo') === '1').catch(fail);
  const shadowInfo = params.get('shadowinfo') === '1' ? showShadowInfo(engine, characters) : null;

  // `placeholders: 'always'` stays on. The bridge hides the box the moment the
  // rig is drawing. Loading errors are also surfaced in the status card.
  const talk = createTalkHost(engine, characters, ui, config);
  const adapter = createEngineAdapter(engine, {
    modules,
    characters,
    placeholders: 'always',
    hud: false,
    conversation: (command) => talk.command(command),
  });
  talk.bind((event) => adapter.events.push(event));
  const host = createEngineHost(engine, adapter, { seed: 1 });
  const sandbox = await makeSandbox(host);
  await slot.attach(createHostLoop(engine, sandbox, adapter, { seed: 1 }), engine.ctx);

  // A host that names the character (`?name=`) labels the page with it.
  const named = params.has('name');
  if (named) document.title = `${config.name} · Gameable`;
  if (!window.__AOS_ERROR__) status.textContent = 'Loading your Gameable character…';

  // The full copy after the lighter one (the plan's, or `?then=` a fuller copy of the same character
  // on this site): once the lighter one draws, the full one loads behind it and takes over (`?fade=`
  // milliseconds of dissolve, 0 = one frame).
  const upgradeLater = (): void => {
    let then: string | undefined = pick.then ?? undefined;
    try {
      const url = new URL(params.get('then') ?? '', location.href);
      if (params.get('then') && url.origin === location.origin) then = url.href;
    } catch {
      then = pick.then ?? undefined;
    }
    if (!then || !characters.upgrade) return;
    const report: NonNullable<Window['__AOS_UPGRADE__']> = { stages: {}, done: false };
    window.__AOS_UPGRADE__ = report;
    characters
      .upgrade(1, then, {
        fadeMs: Math.max(0, Number(params.get('fade') ?? 0) || 0),
        onStage: (stage, at) => {
          report.stages[stage] = at;
        },
      })
      .then(() => {
        report.done = true;
      })
      .catch((error: unknown) => {
        report.error = String(error);
      });
  };

  let ready = false;
  const offFrame = engine.events.on('engine:frame', ({ frame }) => {
    talk.update();
    ui.frame(performance.now());
    shadowInfo?.();
    if (ready || window.__AOS_ERROR__) return;
    if (frame < 3 || !characters.entryOf(1)?.ready) return;
    status.textContent = named ? config.name : 'Gameable character';
    ready = true;
    ui.characterReady();
    if (config.greeting) ui.message(config.name, config.greeting);
    window.__AOS_READY__ = {
      mode: import.meta.env.GAMEABLE_MODE,
      backend: engine.ctx.caps.webgpu ? 'webgpu' : 'webgl',
    };
    window.__AOS_READY_AT__ = performance.now();
    upgradeLater();
  });

  window.addEventListener(
    'pagehide',
    () => {
      offFrame();
      talk.dispose();
      ui.dispose();
      void engine.dispose();
    },
    { once: true },
  );

  engine.start();
}

void main().catch(fail);
