import { ARKIT_COUNT, arkitIndex } from 'gameable/animation';
import { createEngine } from 'gameable/core';
import { splat } from 'gameable/splat';
import { createCharacterBridge, type CharacterBridge } from 'gameable/host/characters';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Overlay } from './ui';

/**
 * The look switches a game may set (docs/studio-look.md), read from the address: nothing is the engine's default
 * (the studio's look); `&blend=linear&shape=engine` is the earlier look.
 */
export interface LookWords {
  /** `stored`: the characters' colours as stored on the engine's layer; `linear`: the line's; `studio`: places on the layer too. */
  blend?: 'linear' | 'studio' | 'stored';
  shape?: 'engine' | 'studio' | 'full-opacity' | 'size-aware';
  /** The size-aware point's band, pixels of a point's footprint on screen (the fork's own when absent). */
  band?: [number, number];
  /** How many frames the timing sheet takes once every character stands (0: no sheet). */
  frames: number;
  /** Metres between characters when several are shown in a row. */
  spacing: number;
  /** The camera's distance in metres (0: 3 m for one character, further for a row). */
  distance: number;
  /** Every character in its rest stance (the file's own pose) instead of the idle: the same picture every run. */
  rest: boolean;
  /** The deformation path (the bridge's `deform`): the TSL passes by default, `wgsl` the WGSL compute path. */
  deform?: 'tsl' | 'wgsl' | 'webgl-skin';
}

/** The frame times the page publishes (`window.__AOS_TIMING__`) after `frames` frames with every character up. */
export interface ExportedTiming {
  characters: number;
  frames: number;
  frameMsP50: number;
  frameMsP95: number;
  /** three's own GPU timestamps, when the card gives them: the draw and the sort per frame */
  renderGpuMsP50: number;
  computeGpuMsP50: number;
}

/**
 * Load one extracted creator ZIP, or several (a comma-separated list of character.json addresses) standing in a
 * row, through the same bridge used by games.
 *
 * @param canvas Render target.
 * @param descriptors URLs of the exported character.json files.
 * @param overlay Existing showcase controls.
 * @param look The look switches and the timing sheet's length.
 * @returns Resolves after engine startup.
 */
export async function showExportedCharacter(
  canvas: HTMLCanvasElement,
  descriptors: readonly string[],
  overlay: Overlay,
  look: LookWords = { frames: 0, spacing: 0.9, distance: 0, rest: false },
): Promise<void> {
  const state: { characters?: CharacterBridge; orbit?: OrbitControls } = {};
  const timing = {
    attached: 0,
    since: -1,
    dts: [] as number[],
    render: [] as number[],
    compute: [] as number[],
    lastAt: 0,
    frames: 0,
  };
  const engine = await createEngine({
    canvas,
    manifest: {
      version: 1,
      assets: descriptors.map((src, i) => ({
        id: `char.exported.${String(i)}`,
        type: 'character' as const,
        src,
        rig: { backend: 'aosrig-splat' as const },
      })),
    },
    // WebGPU where the browser has it, else the WebGL2 fallback: exported characters draw on both.
    renderer: {
      backend: 'auto',
      antialias: false,
      ...(look.blend === 'linear' || look.blend === 'studio' ? { splatBlend: look.blend } : {}),
    },
    modules: [
      splat(),
      {
        id: 'exported-character',
        init() {},
        update(dt) {
          state.orbit?.update();
          state.characters?.update(dt);
          const now = performance.now();
          if (look.frames > 0 && timing.attached === descriptors.length) {
            if (timing.since < 0) timing.since = timing.frames;
            // thirty frames of warm-up once the last character stands, then the sheet
            else if (timing.frames > timing.since + 30 && timing.dts.length < look.frames)
              timing.dts.push(now - timing.lastAt);
          }
          timing.lastAt = now;
          timing.frames++;
        },
        dispose() {
          state.characters?.dispose();
          state.orbit?.dispose();
        },
      },
    ],
  });
  // The camera: the row's width decides how far back it stands (one character as before, 3 m; a row
  // further; `distance` overriding), or, with `?view=tight|medium|wide`, the camera the Gameable studio
  // frames a finished character with (the row's first), for side-by-side looks with the studio:
  // tight the head, medium the chest, wide the body.
  const n = descriptors.length;
  const rowWidth = look.spacing * (n - 1);
  const viewWord = new URLSearchParams(location.search).get('view');
  const view = viewWord === null ? null : await studioView(descriptors[0], viewWord);
  engine.camera.near = 0.01;
  engine.camera.far = 200;
  if (view) {
    engine.camera.fov = view.fov;
    engine.camera.position.set(...view.position);
  } else {
    engine.camera.position.set(
      0,
      1.2,
      look.distance > 0 ? look.distance : Math.max(3, 3 + rowWidth * 0.55),
    );
  }
  engine.camera.updateProjectionMatrix();
  const orbit = new OrbitControls(engine.camera, canvas);
  if (view) {
    orbit.target.set(...view.target);
    orbit.maxDistance = view.maxDistance;
  } else {
    orbit.target.set(0, 0.9, 0);
  }
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.08;
  orbit.minDistance = 0.18;
  orbit.update();
  const bridge = createCharacterBridge({
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    extras: {
      ...(look.shape !== undefined ? { pointShape: look.shape } : {}),
      ...(look.blend === 'linear'
        ? { blend: 'linear' as const }
        : look.blend !== undefined
          ? { blend: 'stored' as const }
          : {}),
    },
    // The bridge's notices about the WebGL fallback are not a failure here: exported characters draw there.
    warn: (message) => {
      if (message.includes('on the WebGL fallback')) console.info(message);
      else overlay.fail(new Error(message));
    },
    ...(look.deform !== undefined ? { deform: look.deform } : {}),
  });
  state.characters = bridge;
  state.orbit = orbit;
  overlay.setStats([
    n === 1 ? 'Loading exported character…' : `Loading ${String(n)} exported characters…`,
  ]);
  // the card's own draw and sort times, when it gives timestamps (the timing sheet only)
  const timed = engine.renderer as unknown as {
    trackTimestamp: boolean;
    backend: { trackTimestamp: boolean; isWebGPUBackend?: boolean };
    resolveTimestampsAsync(type: string): Promise<number | undefined>;
  };
  if (look.frames > 0 && timed.backend.isWebGPUBackend === true) {
    timed.backend.trackTimestamp = true;
    timed.trackTimestamp = true;
  }
  const percentile = (values: number[], p: number): number => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))] ?? Number.NaN;
  };
  const readGpu = async (): Promise<void> => {
    if (window.__AOS_TIMING__ !== undefined) return;
    if (timed.trackTimestamp && timing.since >= 0) {
      timing.render.push(
        (await timed.resolveTimestampsAsync('render').catch(() => Number.NaN)) ?? Number.NaN,
      );
      timing.compute.push(
        (await timed.resolveTimestampsAsync('compute').catch(() => Number.NaN)) ?? Number.NaN,
      );
    }
    if (timing.dts.length >= look.frames && look.frames > 0) {
      const finite = (values: number[]) => values.filter((v) => Number.isFinite(v));
      window.__AOS_TIMING__ = {
        characters: n,
        frames: timing.dts.length,
        frameMsP50: percentile(timing.dts, 0.5),
        frameMsP95: percentile(timing.dts, 0.95),
        renderGpuMsP50: percentile(finite(timing.render), 0.5),
        computeGpuMsP50: percentile(finite(timing.compute), 0.5),
      };
      overlay.setStats([
        `${String(n)} character${n === 1 ? '' : 's'}`,
        `frame ${window.__AOS_TIMING__.frameMsP50.toFixed(2)} ms`,
        `draw ${window.__AOS_TIMING__.renderGpuMsP50.toFixed(2)} ms · sort ${window.__AOS_TIMING__.computeGpuMsP50.toFixed(2)} ms`,
      ]);
      return;
    }
    requestAnimationFrame(() => void readGpu());
  };
  descriptors.forEach((_descriptor, i) => {
    bridge.spawn({
      entity: i + 1,
      bundle: engine.assets.resolve(`char.exported.${String(i)}`),
      position: { x: (i - (n - 1) / 2) * look.spacing, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      onAttached() {
        // a clip at weight 0 leaves the skeleton in its rest stance (as the align lab measures)
        if (look.rest) bridge.setClipWeights(i + 1, ['idle'], [0], 1);
        if (look.band !== undefined)
          bridge.entryOf(i + 1)?.splat?.setSizeAwareBand(look.band[0], look.band[1]);
        timing.attached++;
        if (timing.attached < n) return;
        overlay.setStats([
          n === 1 ? 'Exported character' : `${String(n)} exported characters`,
          'aosrig_v0 body + GNM face',
          `${engine.ctx.caps.webgpu ? 'WebGPU' : 'WebGL'} · blend ${look.blend ?? 'default'} · shape ${look.shape ?? 'default'}`,
        ]);
        engine.start();
        if (look.frames > 0) requestAnimationFrame(() => void readGpu());
        window.__AOS_READY__ = {
          rig: 'gnm',
          pack: descriptors.join(','),
          vertices: 0,
          coefficients: 383,
          backend: engine.ctx.caps.webgpu ? 'webgpu' : 'webgl',
        };
      },
    });
  });
  const expression = new Float32Array(ARKIT_COUNT);
  const each = (f: (entity: number) => void): void => {
    for (let i = 1; i <= n; i++) f(i);
  };
  overlay.setControls(
    [
      {
        title: 'Face',
        sliders: [
          {
            id: 'export-jaw',
            label: 'Jaw open',
            min: 0,
            max: 1,
            step: 0.01,
            value: 0,
            onChange(value) {
              expression[arkitIndex('JawOpen')] = value;
              each((entity) => bridge.setExpression(entity, 'arkit52', expression));
            },
          },
          {
            id: 'export-blink',
            label: 'Blink',
            min: 0,
            max: 1,
            step: 0.01,
            value: 0,
            onChange(value) {
              expression[arkitIndex('EyeBlinkLeft')] = value;
              expression[arkitIndex('EyeBlinkRight')] = value;
              each((entity) => bridge.setExpression(entity, 'arkit52', expression));
            },
          },
        ],
      },
    ],
    ['idle', 'walk', 'run', 'wave'].map((clip) => ({
      label: clip,
      onClick() {
        each((entity) => bridge.setClipWeights(entity, [clip], [1], 1));
      },
    })),
  );
}

/** A framing of the studio's finished view: how much height it takes in at the character. */
const STUDIO_FRAMES = {
  // the studio's old lens settings, kept as the height each takes in: 16° at 2.5 m, 27° at 2.9 m,
  // 38° at 3.7 m
  tight: 2 * 2.5 * Math.tan((8 * Math.PI) / 180),
  medium: 2 * 2.9 * Math.tan((13.5 * Math.PI) / 180),
  wide: 2 * 3.7 * Math.tan((19 * Math.PI) / 180),
} as const;

/**
 * The Gameable studio's camera for a finished character (its desktop lens, 35 mm on a 24 mm
 * sensor; a phone's 8.9 mm on 3 mm), in the engine's frame.
 *
 * The studio stands a character in its PLY's own frame, crown at y = 0.41 and the floor where
 * `plyToCharacter` lifts it from; the engine stands it on y = 0. The camera sits level with the
 * eyes (0.31 m below the crown) straight in front, aimed at the head (tight), the chest (medium)
 * or the body's middle (wide).
 *
 * @param descriptor The character.json URL.
 * @param framing `tight`, `medium` or `wide`; anything else is tight.
 * @returns The lens, the camera's place, what it looks at, and how far the orbit may pull back.
 */
async function studioView(
  descriptor: string,
  framing: string | null,
): Promise<{
  fov: number;
  position: [number, number, number];
  target: [number, number, number];
  maxDistance: number;
}> {
  let lift = 1.3;
  try {
    const d = (await (await fetch(descriptor)).json()) as { plyToCharacter?: number[] };
    if (typeof d.plyToCharacter?.[7] === 'number') lift = d.plyToCharacter[7];
  } catch {
    // the studio's default floor stands
  }
  const phone = innerWidth <= 760;
  const fovRad = 2 * Math.atan(phone ? 3 / (2 * 8.9) : 24 / (2 * 35));
  const frame = framing === 'medium' || framing === 'wide' ? framing : 'tight';
  const crown = 0.41;
  const floor = -lift;
  const eye = 0.1;
  const bodyMid = (crown + floor) / 2;
  let distance = STUDIO_FRAMES[frame] / (2 * Math.tan(fovRad / 2));
  if (frame === 'wide')
    distance = Math.max(
      distance,
      Math.min(25, (crown - floor) / (0.66 * 2 * Math.tan(fovRad / 2))),
    );
  const targetY = frame === 'tight' ? 0.14 : frame === 'wide' ? bodyMid : bodyMid + 0.3;
  const dy = Math.max(-0.9 * distance, Math.min(0.9 * distance, eye - targetY));
  return {
    fov: (fovRad * 180) / Math.PI,
    position: [0, targetY + dy + lift, Math.sqrt(distance * distance - dy * dy)],
    target: [0, targetY + lift, 0],
    maxDistance: Math.max(9, distance),
  };
}
