/**
 * forming: a studio character forms the way it forms in the studio (Gameable CC), in the engine: each of its points
 * fades, grows and settles in at its own moment through a point hook (`splat.setPointHook`, ./forming.ts), while a
 * cloud of fine particles flies onto its points in their colours (./particles.ts).
 *
 * The engine is set up as the studio-look recipe says: `splatBlend: 'studio'` (the points add up as the studio adds
 * them) and the bridge's `pointShape: 'studio'` and `pointHooks: true` (each point's rest place kept for the hook).
 *
 * Address (all optional): `?c=greeter` which character folder (served by vite.config.ts), `?n=1..4` how many side
 * by side (the same builder on every one: one shader), `?t=0..1` hold the forming at that progress (for pictures),
 * `?cam=px,py,pz,tx,ty,tz` the camera and where it looks (the character file's own frame; by default the whole row
 * in view), `?fov=26`,
 * `?bg=7f7f7f` the plain background, `?blend=linear` the engine's old blend to compare, `?hook=0` the characters
 * standing without the hook (to compare what it costs), `?theme=dark` the dark stage's cloud colours, `?wait=1.6`
 * and `?stand=1.4` the seconds the cloud waits before the forming and the character stands after it.
 */
import { parseManifest } from 'gameable/assets';
import { createEngine, type EngineModule } from 'gameable/core';
import type { AnimatedGaussianSplat } from 'gameable/splat';
import { Color, Group, SRGBColorSpace, Vector3 } from 'three/webgpu';

import { FORMING, formingHook, formingUniforms } from './forming';
import { CLOUD, createParticles, type Particles } from './particles';
import { samplePoints } from './sample';

declare global {
  interface Window {
    /** Set once every character stands with its hook on: `setProgress(p)` holds the forming at p (0..1). */
    __FORMING__?: {
      setProgress(p: number): void;
      /** Hold the waiting cloud (before the forming starts), as the studio shows it while a character is on its way. */
      setWaiting(): void;
      buildMs: number[];
      characters: number;
      /** for checking from the console: each character's splat, and the renderer */
      splats: (AnimatedGaussianSplat | null)[];
      renderer: unknown;
    };
    __FORMING_ERROR__?: string;
  }
}

const q = new URLSearchParams(location.search);
const num = (k: string, d: number): number => (q.get(k) === null ? d : Number(q.get(k)));
const slug = q.get('c') ?? 'greeter';
const n = Math.max(1, Math.min(4, Math.round(num('n', 1))));
const canvas = document.getElementById('canvas') as HTMLCanvasElement;

async function main(): Promise<void> {
  const src = `/characters/${slug}/character.json`;
  const assets = Array.from({ length: n }, (_, i) => ({
    id: `char.forming.${String(i)}`,
    type: 'character' as const,
    src,
    tags: ['character'],
    rig: { backend: 'aosrig-splat' },
  }));
  const u = formingUniforms();
  let bridge: {
    update(dt: number): void;
    spawn(x: unknown): void;
    entryOf(e: number): unknown;
  } | null = null;
  let particles: Particles | null = null;
  let held = q.get('t') !== null;
  // the studio's timeline, over and over: the cloud waits (coming in over 0.7 s), the character forms (1.7 s), stands
  let phase: 'waiting' | 'forming' | 'present' = 'waiting';
  let phaseFor = 0;
  let lastCloud = 0;
  const loop: EngineModule = {
    id: 'forming',
    order: 1000,
    init() {},
    update(dt: number) {
      bridge?.update(Math.min(dt, 1 / 20));
      if (!particles) return;
      const d = Math.min(dt, 0.05);
      particles.time.value = (performance.now() / 1000) % 3600;
      if (held) return;
      phaseFor += d;
      const P = particles;
      if (phase === 'waiting') {
        P.flying.value = 0;
        u.progress.value = 0;
        P.cloud.value = Math.min(1, P.cloud.value + d / CLOUD.cloudInSeconds);
        lastCloud = P.cloud.value;
        P.energy.value += (CLOUD.energy.download - P.energy.value) * 0.06;
        if (phaseFor > num('wait', 1.6)) [phase, phaseFor] = ['forming', 0];
      } else if (phase === 'forming') {
        u.progress.value = Math.min(1, phaseFor / FORMING.formSeconds);
        P.flying.value = u.progress.value > 0 ? 1 : 0;
        P.cloud.value = Math.max(lastCloud, 0.85);
        P.energy.value += (CLOUD.energy.forming - P.energy.value) * 0.06;
        if (u.progress.value >= 1) [phase, phaseFor] = ['present', 0];
      } else {
        // formed: every particle has landed and gone
        P.cloud.value = 0;
        P.flying.value = 0;
        if (phaseFor > num('stand', 1.4)) {
          [phase, phaseFor] = ['waiting', 0];
          u.progress.value = 0;
        }
      }
    },
    dispose() {},
  };
  const engine = await createEngine({
    canvas,
    manifest: parseManifest({ version: 1, assets }),
    renderer: {
      backend: 'webgpu',
      antialias: false,
      pixelRatioCap: 2,
      splatBlend: q.get('blend') === 'linear' ? 'linear' : 'studio',
    },
    modules: [loop],
  });
  if (!engine.ctx.caps.webgpu) throw new Error('forming needs WebGPU');
  const hex = q.get('bg') ?? '7f7f7f';
  engine.scene.background = new Color().setRGB(
    parseInt(hex.slice(0, 2), 16) / 255,
    parseInt(hex.slice(2, 4), 16) / 255,
    parseInt(hex.slice(4, 6), 16) / 255,
    SRGBColorSpace,
  );
  const { createCharacterBridge } = await import('gameable/host/characters');
  const made = createCharacterBridge({
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    warn: (m: string) => console.warn(m),
    shadows: false,
    extras: {
      mouth: true,
      corrective: true,
      keepSharedFiles: false,
      pointShape: 'studio',
      pointHooks: true,
    },
  });
  bridge = made;
  const groups: Group[] = [];
  for (let i = 0; i < n; i += 1) {
    const g = new Group();
    g.position.set((i - (n - 1) / 2) * 0.9, 0, 0);
    engine.scene.add(g);
    groups.push(g);
    made.spawn({
      entity: i + 1,
      bundle: engine.assets.resolve(assets[i].id),
      parent: g,
      position: { x: g.position.x, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
    });
  }

  // the camera, in the character's own frame (its file's; until the points are read, a guess)
  const cam = engine.camera;
  const given = q.get('cam')?.split(',').map(Number) ?? null;
  const c = given ?? [0, 1.0, 4, 0, 1.0, 0];
  const eye = new Vector3(c[0], c[1], c[2]);
  const at = new Vector3(c[3], c[4], c[5]);
  cam.near = 0.01;
  cam.far = 100;
  cam.fov = num('fov', 26);
  const aim = (): void => {
    cam.position.copy(eye);
    cam.lookAt(at);
    cam.aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    cam.updateProjectionMatrix();
    if (particles) {
      particles.pxPerMetre.value = 0.5 * canvas.clientHeight * cam.projectionMatrix.elements[5];
      particles.dpr.value = engine.renderer.getPixelRatio();
    }
  };
  engine.events.on('engine:frame', aim);
  engine.start();

  // the character's own points, for the particles and the bounds
  const desc = (await (await fetch(src)).json()) as {
    plyToCharacter: number[];
    files: Record<string, { src: string }>;
  };
  // the engine stands the file up by plyToCharacter's shift: an asked camera is in the file's frame
  const shift = new Vector3(
    desc.plyToCharacter[3],
    desc.plyToCharacter[7],
    desc.plyToCharacter[11],
  );
  if (given !== null) {
    eye.add(shift);
    at.add(shift);
  }
  const plyBytes = await (
    await fetch(`/characters/${slug}/${desc.files['character.ply']?.src ?? 'character.ply'}`)
  ).arrayBuffer();
  // the studio samples as many points as the cloud has particles at most, and pairs each drawn particle with one
  const sample = samplePoints(plyBytes, [shift.x, shift.y, shift.z], CLOUD.count.max);
  const radius = Math.max(sample.half.x, sample.half.y, sample.half.z);
  u.box.value.set(sample.centre.x, sample.centre.y, sample.centre.z, 1 / radius);
  u.invHalf.value.set(1 / sample.half.x, 1 / sample.half.y, 1 / sample.half.z);
  if (given === null) {
    // the whole row in view, the figures a little under the frame's height
    const tall = sample.half.y * 1.2;
    const wide = (sample.half.x + 0.45 * (n - 1)) * 1.2;
    const t = Math.tan(((cam.fov * Math.PI) / 180) * 0.5);
    const far = Math.max(
      tall / t,
      wide / (t * Math.max(0.5, canvas.clientWidth / Math.max(1, canvas.clientHeight))),
    );
    at.set(0, sample.centre.y, sample.centre.z);
    eye.set(0, sample.centre.y, sample.centre.z + far);
  }

  // every character standing, in its bind pose; then the hook on each, one after another, timing each first frame
  const entry = (
    i: number,
  ): {
    ready?: boolean;
    animator?: { setState(s: unknown): void };
    splat?: AnimatedGaussianSplat | null;
  } => made.entryOf(i + 1) as never;
  for (;;) {
    await new Promise((r) => setTimeout(r, 100));
    if (groups.every((_, i) => entry(i)?.ready && entry(i).splat)) break;
  }
  const frames = (k: number): Promise<void> =>
    new Promise((done) => {
      let left = k;
      const tick = (): void => {
        if (--left <= 0) done();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  const buildMs: number[] = [];
  for (let i = 0; i < n; i += 1) {
    entry(i).animator?.setState({
      clips: [{ name: 'idle', weight: 0, time: 0 }],
      velocity: [0, 0, 0],
      grounded: true,
      lookAt: null,
    });
    const t0 = performance.now();
    if (q.get('hook') !== '0') entry(i).splat?.setPointHook(formingHook(u));
    await frames(2);
    buildMs.push(Math.round(performance.now() - t0));
  }
  particles = createParticles(sample.targets, sample.colours, sample.centre, sample.half, u);
  particles.dark.value = q.get('theme') === 'dark' ? 1 : 0;
  groups[0].add(particles.mesh);
  // held at a moment of the forming, as the studio's replay shows it: the cloud at 0.85, the particles charged
  const hold = (p: number): void => {
    held = true;
    const P = particles;
    u.progress.value = Math.max(0, Math.min(1, p));
    P.flying.value = u.progress.value > 0 && u.progress.value < 1 ? 1 : 0;
    P.cloud.value = u.progress.value < 1 ? 0.85 : 0;
    P.energy.value = CLOUD.energy.forming;
  };
  if (held) hold(num('t', 1));
  else u.progress.value = 0;
  await frames(20);
  window.__FORMING__ = {
    setProgress: hold,
    setWaiting() {
      held = true;
      const P = particles;
      u.progress.value = 0;
      P.flying.value = 0;
      P.cloud.value = 1;
      P.energy.value = CLOUD.energy.download;
    },
    buildMs,
    characters: n,
    splats: groups.map((_, i) => entry(i).splat ?? null),
    renderer: engine.renderer,
  };
}

void main().catch((e: unknown) => {
  window.__FORMING_ERROR__ = e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e);
  console.error(e);
});
