import type { Engine } from 'gameable/core';
import type { EngineAdapterHandle } from 'gameable/host';
import type { CharacterBridge } from 'gameable/host/characters';

const MAX_REPORTED_ENTITY = 64;

const GAZE_CHANNELS = 4;

export interface TestHooks {
  press(code: string): void;
  release(code: string): void;
  tap(code: string): Promise<void>;
  tick(n: number): Promise<void>;
  hud(): unknown;
  camera(): { x: number; y: number; z: number };
  hero(): { x: number; y: number; z: number };
  animation(entity?: number): unknown;
  characters(): CharacterReport[];
  motion(entity?: number): MotionReport | null;
  motionSet(entity?: number): unknown;
}

export interface MotionReport {
  x: number;
  z: number;
  yaw: number;
  facing: number;
  speed: number;
  take: string;
  frame: number;
  gait: string;
  rate: number;
}

export interface CharacterReport {
  entity: number;
  bundleId: string;
  kind: string;
  ready: boolean;
  clips: string[];
  state: string;
  expressionPeak: number;
  gazePeak: number;
  aimPeak: number;
}

declare global {
  interface Window {
    __AOS_READY__?: { mode: string; backend: string; characters: string };
    __AOS_ERROR__?: string;
    __AOS_TEST__?: TestHooks;
  }
}

export function soloHero(characters: CharacterBridge): number {
  for (let entity = 1; entity <= MAX_REPORTED_ENTITY; entity += 1)
    if (characters.entryOf(entity)?.bundleId === 'char.hero') return entity;
  return 0;
}

export function installTestHooks(
  adapter: EngineAdapterHandle,
  engine: Engine,
  characters: CharacterBridge,
  hero?: () => number,
): void {
  const playerEntity = hero ?? (() => soloHero(characters));

  const TICK_TIMEOUT_MS = 30_000;

  const position = new Float32Array(3);
  const rotation = new Float32Array(4);

  const tick = (n: number): Promise<void> =>
    new Promise((done) => {
      const { time, config } = engine.ctx;
      // A hair under, because `elapsed` accumulates in f64 and the comparison
      // must not need an exact landing.
      const target = time.elapsed + Math.max(1, n) * config.fixedDt - config.fixedDt * 0.001;
      const deadline = performance.now() + TICK_TIMEOUT_MS;
      const step = (): void => {
        if (time.elapsed >= target || performance.now() > deadline) done();
        else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });

  const tap = async (code: string): Promise<void> => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
    await tick(1);
    window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
    await tick(2);
  };

  window.__AOS_TEST__ = {
    press: (code) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
    },
    release: (code) => {
      window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
    },
    tap,
    tick,
    hud: () => adapter.hudModel,
    camera: () => ({
      x: engine.camera.position.x,
      y: engine.camera.position.y,
      z: engine.camera.position.z,
    }),
    hero: () => {
      adapter.transforms.getPosition(playerEntity(), position);
      return { x: position[0], y: position[1], z: position[2] };
    },
    animation: (entity = playerEntity()) => adapter.animationOf(entity),
    motion: (entity = playerEntity()) => {
      const layer = characters.entryOf(entity)?.animator?.motion ?? null;
      if (layer === null) return null;
      adapter.transforms.getQuaternion(entity, rotation);
      const debug = layer.debug;
      return {
        x: debug.root[0],
        z: debug.root[1],
        yaw: debug.root[2],
        facing: 2 * Math.atan2(rotation[1], rotation[3]),
        speed: Math.hypot(layer.velocity[0], layer.velocity[1]),
        take: debug.take,
        frame: debug.frame,
        gait: debug.gait,
        rate: debug.rate,
      };
    },
    motionSet: (entity = playerEntity()) => {
      const layer = characters.entryOf(entity)?.animator?.motion ?? null;
      if (layer === null) return null;
      const { data, turns } = layer.table;
      return {
        name: data.name,
        fps: data.fps,
        frames: data.frames,
        takes: data.takes.map((t) => ({
          name: t.name,
          first: t.first,
          last: t.last,
          seconds: (t.last - t.first) / data.fps,
          retime: t.retime,
          fallback: t.fallback,
          tags: [...t.tags],
          stopStyle: t.stopStyle ?? '',
          turnStart: t.turnStart
            ? { deg: (t.turnStart.turn * 180) / Math.PI, from: t.turnStart.from - t.first }
            : null,
          turns: t.turns
            ? t.turns.map((u) => ({ from: u.from - t.first, to: u.to - t.first, quick: u.quick }))
            : [],
        })),
        turns: turns.map((u) => ({
          take: data.takes[u.take].name,
          from: u.from,
          to: u.to,
          deg: (u.turn * 180) / Math.PI,
          quick: u.quick,
          seconds: u.seconds,
        })),
      };
    },
    characters: () => {
      const out: CharacterReport[] = [];
      // The bridge is keyed by entity and this template never spawns more than
      // a handful, so a scan is cheaper than an enumeration API nothing else
      // would use.
      for (let entity = 1; entity <= MAX_REPORTED_ENTITY; entity += 1) {
        const entry = characters.entryOf(entity);
        if (entry === null) continue;
        const controls = entry.controls;
        // The gaze angles are the last four channels; everything before them is
        // the expression. Reporting the peak of each keeps the assertion simple
        // without shipping 68 floats across the boundary.
        const gazeStart = controls === null ? 0 : Math.max(0, controls.length - GAZE_CHANNELS);
        let expressionPeak = 0;
        let gazePeak = 0;
        if (controls !== null) {
          for (let i = 0; i < gazeStart; i += 1) {
            expressionPeak = Math.max(expressionPeak, Math.abs(controls[i]));
          }
          for (let i = gazeStart; i < controls.length; i += 1) {
            gazePeak = Math.max(gazePeak, Math.abs(controls[i]));
          }
        }
        // The head aim is a delta quaternion per neck joint; its angle is what
        // a test wants to see move when `look-at` arrives.
        let aimPeak = 0;
        const overrides = entry.animator?.jointOverrides;
        if (overrides !== undefined) {
          for (const rotation of overrides.values()) {
            aimPeak = Math.max(aimPeak, 2 * Math.acos(Math.min(1, Math.abs(rotation[3]))));
          }
        }
        out.push({
          entity,
          bundleId: entry.bundleId,
          kind: entry.kind,
          ready: entry.ready,
          clips: [...entry.clips],
          state: entry.state,
          expressionPeak,
          gazePeak,
          aimPeak,
        });
      }
      return out;
    },
  };
}
