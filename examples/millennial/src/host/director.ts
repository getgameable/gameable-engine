/**
 * The director: what the camera frames in a conversation, who looks at whom, who is speaking and who listens, the
 * arrival of each person the first time they are seen, and the social rule (the camera is never inside anyone: the
 * one it is inside is hidden). Framings come from each character's own measures (`framingFor`), never typed numbers;
 * looks go through `lookAt`; states through the life layer. Runs after the game has placed the camera, before the draw.
 */
import type { Engine, EngineModule } from 'gameable/core';
import type { PhysicsService } from 'gameable/physics';
import {
  framingFor,
  type CharacterBridge,
  type CharacterMeasures,
} from 'gameable/host/characters';
import { Vector3 } from 'three/webgpu';

import { ENTITY } from '../cast';
import type { DayView } from '../day/day';
import { CAST, type Who } from '../day/rules';
import { FORMING, formingHook, formingUniforms, type FormingUniforms } from './arrival';

const STATIC = 1 << 1;

/** What the director reads each frame. */
export interface DirectorInputs {
  view: () => DayView | null;
  /** Who the voices are speaking for right now. */
  speaking: () => Who | null;
  /** Feet position of a person (the game's own transforms). */
  feet: (who: Who, out: Vector3) => Vector3;
}

export interface Director {
  module: EngineModule;
  /** A fixed shot (the concert), or null to hand the camera back. */
  hold(shot: { eye: Vector3; at: Vector3; fov: number } | null): void;
  /** Which people have arrived (formed) so far. */
  arrived(): Who[];
  /** Each one's forming, for measuring. */
  forming(): Record<string, { t: number; progress: number; done: boolean }>;
}

export function createDirector(engine: Engine, characters: CharacterBridge, physics: PhysicsService, inputs: DirectorInputs): Director {
  const cam = engine.camera;
  const life = new Map<Who, string>();
  const looks = new Map<Who, string>();
  const tmpA = new Vector3();
  const tmpB = new Vector3();
  const tmpC = new Vector3();
  const head = new Vector3();
  const eye = new Vector3();
  const at = new Vector3();
  let playFov = cam.fov;
  let shotKey = '';
  let held: { eye: Vector3; at: Vector3; fov: number } | null = null;
  const hiddenNow = new Set<Who>();
  // The arrival: one set of uniforms per person, the hook on until they have formed.
  const forming = new Map<Who, { u: FormingUniforms; t: number; on: boolean; done: boolean }>();

  const measures = (w: Who): CharacterMeasures | null => characters.entryOf(ENTITY[w])?.measures ?? null;
  const headOf = (w: Who, out: Vector3): Vector3 => {
    const j = characters.jointOf(ENTITY[w], 'head');
    if (j) return out.copy(j.position);
    inputs.feet(w, out);
    out.y += (measures(w)?.headY ?? 1.55);
    return out;
  };

  /** Over the shoulder of `over`, onto `on`, at the framing's distance for `on`. */
  const twoShot = (on: Who, over: Who, kind: 'half' | 'portrait'): void => {
    const m = measures(on);
    if (!m) return;
    const aspect = cam.aspect || 16 / 9;
    const f = framingFor(kind, m, aspect);
    const pOn = inputs.feet(on, tmpA);
    const pOver = inputs.feet(over, tmpB);
    const dir = tmpC.subVectors(pOn, pOver).setY(0);
    const gap = Math.max(0.6, dir.length());
    dir.normalize();
    const side = new Vector3(-dir.z, 0, dir.x);
    // Over the shoulder a step and a half behind the near one, to the side with more room; the lens keeps the
    // framing's height at the far one. The office's walls: never behind one.
    const back = Math.max(f.distance, gap + (over === on ? 0 : 1.4));
    at.copy(pOn).setY(pOn.y + f.target[1]);
    const from = headOf(on, head);
    let best = -1;
    for (const s of over === on ? [0] : [0.75, -0.75]) {
      const cx = pOn.x - dir.x * back + side.x * s;
      const cz = pOn.z - dir.z * back + side.z * s;
      const cy = pOn.y + f.eye[1];
      const tx = cx - from.x;
      const ty = cy - from.y;
      const tz = cz - from.z;
      const len = Math.hypot(tx, ty, tz) || 1;
      const hit = physics.raycast([from.x, from.y, from.z], [tx / len, ty / len, tz / len], len, STATIC);
      const room = hit ? Math.hypot(hit.px - from.x, hit.py - from.y, hit.pz - from.z) - 0.25 : len;
      const share = room / len;
      if (share > best) {
        best = share;
        const k = Math.max(0.35, Math.min(len, room)) / len;
        eye.set(from.x + tx * k, from.y + ty * k, from.z + tz * k);
      }
    }
    cam.position.copy(eye);
    cam.lookAt(at);
    cam.fov = Math.max(14, (2 * Math.atan(f.takesIn / 2 / Math.max(0.3, cam.position.distanceTo(at))) * 180) / Math.PI);
    cam.updateProjectionMatrix();
    // The matrices now, not at the draw: the arrival and the social rule read this frame's camera.
    cam.updateMatrixWorld();
  };

  const setLife = (w: Who, state: 'speaking' | 'listening' | 'thinking' | 'idle', voice = 0): void => {
    const key = `${state}`;
    if (life.get(w) === key) return;
    life.set(w, key);
    characters.entryOf(ENTITY[w])?.life?.setState(state, voice);
  };
  const lookAt = (w: Who, target: Who | null): void => {
    const key = target ?? '';
    if (target === null) {
      if (looks.get(w) !== key) characters.lookAt(ENTITY[w], undefined, 0);
      looks.set(w, key);
      return;
    }
    looks.set(w, key);
    const h = headOf(target, tmpB);
    characters.lookAt(ENTITY[w], { x: h.x, y: h.y, z: h.z }, 1);
  };

  const update = (dt: number): void => {
    const view = inputs.view();
    const talk = view?.talk ?? null;
    const cast = view?.cast ?? [];
    const speaker = talk?.who ?? null;
    const choosing = view?.choices !== null && view?.choices !== undefined;
    // Life and looks: the speaker speaks, the others in the conversation listen and look at the speaker.
    for (const w of CAST) {
      if (!characters.entryOf(ENTITY[w])?.ready) continue;
      if (speaker === w) setLife(w, 'speaking', inputs.speaking() === w ? 0.7 : 0.3);
      else if (choosing && w === 'saskia' && cast.includes('saskia')) setLife(w, 'thinking');
      else if (cast.includes(w)) setLife(w, 'listening');
      else setLife(w, 'idle');
      if (speaker && cast.includes(w) && w !== speaker) lookAt(w, speaker);
      else if (speaker === w) lookAt(w, cast.includes('saskia') && w !== 'saskia' ? 'saskia' : (cast.find((o) => o !== w) ?? null));
      else if (choosing && cast.includes(w) && w !== 'saskia') lookAt(w, 'saskia');
      else lookAt(w, null);
    }
    // The camera: a held shot, a conversation's shot, or the game's own follow camera.
    if (held) {
      cam.position.copy(held.eye);
      cam.lookAt(held.at);
      cam.fov = held.fov;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
    } else if (view && !talk?.overheard && (talk || choosing) && cast.length > 1) {
      const npc = cast.find((w) => w !== 'saskia') ?? 'saskia';
      const withSaskia = cast.includes('saskia');
      let on: Who;
      let over: Who;
      if (choosing) [on, over] = withSaskia ? [npc, 'saskia'] : [npc, npc];
      else if (speaker === 'saskia') [on, over] = [npc === 'saskia' ? 'saskia' : 'saskia', npc];
      else [on, over] = [speaker ?? npc, withSaskia ? 'saskia' : (cast.find((w) => w !== speaker) ?? npc)];
      const kind = choosing ? 'half' : speaker !== 'saskia' && (talk?.text.length ?? 0) < 34 ? 'portrait' : 'half';
      const key = `${on}|${over}|${kind}`;
      if (key !== shotKey) shotKey = key;
      if (shotKey === key) twoShot(on, over, kind);
    } else if (shotKey !== '') {
      shotKey = '';
      cam.fov = playFov;
      cam.updateProjectionMatrix();
    } else playFov = cam.fov;
    // The social rule: whoever the camera is inside is not drawn.
    for (const w of CAST) {
      const e = characters.entryOf(ENTITY[w]);
      if (!e?.splat) continue;
      const p = inputs.feet(w, tmpA);
      const crown = (e.measures?.crownY ?? 1.75) + 0.05;
      const close = w === 'saskia' && cam.position.distanceTo(headOf('saskia', tmpC)) < 0.8;
      const inside = close || (Math.hypot(cam.position.x - p.x, cam.position.z - p.z) < 0.42 && cam.position.y > p.y - 0.1 && cam.position.y < p.y + crown);
      if (inside !== hiddenNow.has(w)) {
        if (inside) hiddenNow.add(w);
        else hiddenNow.delete(w);
        e.splat.visible = !inside;
      }
    }
    // The arrival: each person forms the first time they are in view.
    for (const w of CAST) {
      const e = characters.entryOf(ENTITY[w]);
      if (!e?.ready || !e.splat) continue;
      let f = forming.get(w);
      if (!f) {
        const u = formingUniforms();
        const m = e.measures;
        if (m) {
          const half = Math.max(0.2, m.stature / 2);
          u.box.value.set(m.hipsX, half, m.hipsZ, 1 / half);
          u.invHalf.value.set(2 / Math.max(0.3, m.width), 1 / half, 2 / Math.max(0.3, m.width));
        }
        u.progress.value = 0;
        f = { u, t: 0, on: true, done: false };
        forming.set(w, f);
        e.splat.setPointHook(formingHook(u));
      }
      if (f.done) continue;
      const p = inputs.feet(w, tmpA).setY(tmpA.y + 1);
      const v = tmpB.copy(p).project(cam);
      const seen = f.t > 0 || (Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.1 && v.z < 1 && cam.position.distanceTo(p) < 24);
      if (!seen) continue;
      f.t += dt;
      f.u.progress.value = Math.min(1, f.t / FORMING.formSeconds);
      if (f.t >= FORMING.formSeconds + 0.1) {
        f.done = true;
        e.splat.setPointHook(null);
      }
    }
  };

  return {
    module: {
      id: 'director',
      order: 900,
      init() {
        return undefined;
      },
      update(dt: number) {
        update(dt);
      },
      dispose() {
        return undefined;
      },
    },
    hold(shot) {
      held = shot;
      if (!shot) {
        cam.fov = playFov;
        cam.updateProjectionMatrix();
      }
    },
    arrived() {
      return CAST.filter((w) => forming.get(w)?.done === true);
    },
    forming() {
      const out: Record<string, { t: number; progress: number; done: boolean }> = {};
      for (const [w, f] of forming) out[w] = { t: f.t, progress: f.u.progress.value, done: f.done };
      return out;
    },
  };
}
