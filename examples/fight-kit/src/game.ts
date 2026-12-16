/**
 * A fighting game on the engine's fight kit alone (the fight kit's script door): Fight Lab's rules
 * inside the guest (src/rules: the fighters, their states, the strings, the hits, the computer, the match), the
 * bodies posed, met, thrown and stood up by the host's fight driver from the fight pack, the engine's fight camera.
 * The game names moves and says what each body is doing; the host says where a strike met the other body and
 * where a thrown body is; the rules decide the blow. No DOM, no fetch, no clock: the page says which fighters and
 * which mode in its options (JSON: `{ "p1": "jake", "p2": "logan2", "mode": "watch" }`).
 */
import { camera, character, defineGame, prefab, type GameContext } from 'gameable';
import { CPU } from './rules/ai';
import { Fighter } from './rules/fighter';
import { FIGHTERS } from './rules/fighters';
import { emptyInput, type InputFrame } from './rules/input';
import { Match, type Contact, type Mode } from './rules/match';
import { setFightMoves } from './rules/moves';
import { clearStrings } from './rules/strings';
import { T } from './rules/tuning';

const PrefabA = prefab({ name: 'a', character: 'char.a' });
const PrefabB = prefab({ name: 'b', character: 'char.b' });

/** how long the camera pulls back for a knockdown (seconds) */
const WIDE_SECONDS = 1.8;

let ids: [string, string] = ['jake', 'logan2'];
let mode: Mode = 'watch';
const entities: [number, number] = [0, 0];
let match: Match | null = null;
let cpus: [CPU | null, CPU | null] = [null, null];
let movesIn = false;
/** the bodies the host has made fighters of (its `fight` answer, with each body's scale): the match starts once both are */
const readyOnes = new Map<number, number>();
/** both in: one step of the intro's take before the match's first step (Fight Lab poses a new fighter once as it is made) */
let armed = false;
/** for recordings: both players' inputs played from a list, frame by frame, while it lasts */
let scripted: InputFrame[][] = [];
/** the steps bought so far (the match's slow motion steps it less often) */
let acc = 0;
/** the blows the host found on the last step's poses, kept until the next step of the match */
const contacts: Contact[] = [];
let shake = 0;
let wide = 0;
let closeUp = 0;
const was: [string, string] = ['', ''];

/** one step of the match as a recording reads it (the joints are the page's to add) */
export interface TraceFrame {
  f: number;
  p: { state: string; move: string; mf: number; x: number; y: number; depth: number; facing: number; health: number; freeze: number; stun: number; contact: string }[];
}
const trace: TraceFrame[] = [];
const TRACE_MAX = 7200;

/** the page's options (JSON: `{ "p1": "jake", "p2": "logan2", "mode": "watch" }`) */
function parseOptions(text: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (text === undefined || text === '') return out;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (typeof parsed === 'object' && parsed !== null)
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) if (typeof v === 'string') out[k] = v;
  } catch {
    // not JSON: the defaults
  }
  return out;
}

function fighterOf(entity: number): Fighter | null {
  return match?.byEntity(entity) ?? null;
}

/** a player's keys: A D W S, J punch, K kick, L block, I special, ; power (player 2: the arrows and the numpad) */
function readKeys(ctx: GameContext, who: number): InputFrame {
  const i = ctx.input;
  const f = emptyInput();
  if (who === 0) {
    f.x = (i.isDown('KeyD') ? 1 : 0) - (i.isDown('KeyA') ? 1 : 0);
    f.y = (i.isDown('KeyW') ? 1 : 0) - (i.isDown('KeyS') ? 1 : 0);
    f.P = i.isDown('KeyJ');
    f.K = i.isDown('KeyK');
    f.B = i.isDown('KeyL');
    f.S = i.isDown('KeyI');
    f.power = i.isDown('Semicolon');
  } else {
    f.x = (i.isDown('ArrowRight') ? 1 : 0) - (i.isDown('ArrowLeft') ? 1 : 0);
    f.y = (i.isDown('ArrowUp') ? 1 : 0) - (i.isDown('ArrowDown') ? 1 : 0);
    f.P = i.isDown('Numpad1') || i.isDown('Comma');
    f.K = i.isDown('Numpad2') || i.isDown('Period');
    f.B = i.isDown('Numpad3') || i.isDown('Slash');
    f.S = i.isDown('Numpad5') || i.isDown('KeyM');
    f.power = i.isDown('Numpad4');
  }
  return f;
}

function makeMatch(): Match {
  const defs = ids.map((id) => FIGHTERS[id] ?? FIGHTERS.jake);
  const fighters = [new Fighter(defs[0], entities[0], 0), new Fighter(defs[1], entities[1], 1)];
  // the computer's seeds, as Fight Lab seats them: player 1 only when watching
  cpus = [mode === 'watch' ? new CPU(11) : null, mode === 'cpu' || mode === 'watch' ? new CPU(29) : null];
  const m = new Match(fighters, mode);
  m.afterFlow = (frame) => {
    record(m, frame);
  };
  return m;
}

/** one step of the match: the inputs (a script's, the computer's, the keys'), the rules, the bodies said to the host */
function tick(ctx: GameContext, m: Match): void {
  m.tick(() => {
    const next = m.phase === 'fight' ? scripted.shift() : undefined;
    const [a, b] = m.f;
    const cpu0 = cpus[0];
    const cpu1 = cpus[1];
    const in0 = next ? next[0] : cpu0 ? cpu0.think(a, b) : readKeys(ctx, 0);
    const in1 = next ? next[1] : cpu1 ? cpu1.think(b, a) : mode === 'versus' ? readKeys(ctx, 1) : emptyInput();
    return [in0, in1];
  }, contacts);
  contacts.length = 0;
}

/** a step's record, once its blows and the round's flow are in (the states as Fight Lab records them) */
function record(m: Match, frame: number): void {
  if (trace.length >= TRACE_MAX) return;
  trace.push({
    f: frame,
    p: m.f.map((f) => ({ state: f.state, move: f.move?.id ?? f.airMove?.id ?? '', mf: f.state === 'air' ? f.amf : f.mf, x: f.x, y: f.y, depth: f.depth, facing: f.facing, health: f.health, freeze: f.freeze, stun: f.stun, contact: f.contact })),
  });
}

/** for recordings: play these inputs once the fight is on, each step [frames, player 1, player 2] */
export function script(seq: [number, Partial<InputFrame>, Partial<InputFrame>?][]): number {
  const E = emptyInput();
  scripted = seq.flatMap(([n, i1, i2]) => Array.from({ length: n }, () => [{ ...E, ...i1 }, { ...E, ...(i2 ?? {}) }]));
  return scripted.length;
}

/** the trace so far (a recording reads it) */
export function traceOf(): TraceFrame[] {
  return trace;
}

export function report(): {
  round: number;
  phase: string;
  frame: number;
  a: string;
  b: string;
  health: [number, number];
  wins: number[];
  banner: string;
  scales: [number, number];
  contacts: Match['contactLog'] | null;
} | null {
  const m = match;
  if (m === null) return { round: 0, phase: movesIn ? 'waiting' : 'no set', frame: 0, a: '', b: '', health: [0, 0], wins: [], banner: `ready ${[...readyOnes.keys()].join(',')}`, scales: [0, 0], contacts: null };
  return {
    round: m.round,
    phase: m.phase,
    frame: m.frame,
    a: m.f[0].state,
    b: m.f[1].state,
    health: [m.f[0].health, m.f[1].health],
    wins: [...m.wins],
    banner: m.banner?.text ?? '',
    scales: [m.f[0].scale, m.f[1].scale],
    contacts: m.contactLog,
  };
}

export default defineGame({
  assets: ['char.a', 'char.b'],
  world: { maxEntities: 16 },
  init(ctx) {
    const o = parseOptions(ctx.config.options);
    ids = [o.p1 ?? 'jake', o.p2 ?? 'logan2'];
    mode = o.mode === 'cpu' || o.mode === 'versus' ? o.mode : 'watch';
    entities[0] = ctx.spawn(PrefabA, { x: -1.25, y: 0, z: 0 });
    entities[1] = ctx.spawn(PrefabB, { x: 1.25, y: 0, z: 0 });
  },
  update(ctx) {
    // the host's words: the pack's moves, the blows a strike met, a thrown body's place, the body's own moments
    for (const event of ctx.events) {
      switch (event.tag) {
        case 'fight-set':
          setFightMoves(event.val.json);
          clearStrings();
          movesIn = true;
          break;
        case 'fight-contact': {
          const v = event.val;
          contacts.push({ entity: v.entity, target: v.target, zone: v.zone, point: { x: v.point.x, y: v.point.y, z: v.point.z }, leg: v.leg });
          break;
        }
        case 'fight-body': {
          const v = event.val;
          fighterOf(v.entity)?.placed(v.point.x, v.point.z, v.airborne, v.faceUp);
          break;
        }
        case 'motion-event': {
          const v = event.val;
          if (v.name === 'fight') readyOnes.set(v.entity, v.amount);
          const f = fighterOf(v.entity);
          if (f === null) break;
          if (v.name === 'fight') f.scale = v.amount;
          else if (v.name === 'rise') f.rising(v.facing);
          else if (v.name === 'down') f.landed(v.point.x, v.point.z, v.amount > 0.5);
          else if (v.name === 'risen') f.rose(v.point.x, v.point.z, v.facing);
          break;
        }
        default:
          break;
      }
    }
    if (match === null) {
      if (!movesIn) return;
      // until both bodies are in: a holding word each step; the host answers `fight` (ready) once it has made the
      // body a fighter, and the match's first step is then its first pose
      const both = readyOnes.has(entities[0]) && readyOnes.has(entities[1]);
      if (!both || !armed) {
        // one word a step for each body: a holding stance until both are in; then once, the intro's take on its
        // first frame, as Fight Lab's new fighter is posed once as it is made; the match's first step follows
        for (let i = 0; i < 2; i++) {
          if (readyOnes.has(entities[i]) && !both) continue;
          // (no feet planted, no posture: a new Fight Lab fighter's first pose plants nothing either, its feet
          // take hold on the match's first step)
          character.fight(entities[i], {
            base: both ? { name: 'taunt', fade: 10 } : null,
            facing: i === 0 ? 1 : -1,
            mirrored: i === 1,
            target: entities[1 - i],
            bounce: 0,
            grounded: false,
            posture: false,
            blend: 0,
            reset: both,
          });
        }
        if (both) armed = true;
        return;
      }
      match = makeMatch();
      for (const f of match.f) f.scale = readyOnes.get(f.e) ?? 1;
    }
    const m = match;
    // the match's steps: one a fixed step, fewer in slow motion (Fight Lab's own pacing)
    acc += T.gameSpeed * m.slow;
    let n = 0;
    while (acc >= 1 && n < 4) {
      tick(ctx, m);
      acc -= 1;
      n++;
    }
    if (n === 4) acc = 0;
    // the camera's cues, as Fight Lab's page gives them
    for (const e of m.events) {
      const s = e.strength;
      switch (e.kind) {
        case 'hit':
          shake += (0.015 + 0.07 * s * s) * T.shake;
          break;
        case 'block':
          shake += 0.01 * T.shake;
          break;
        case 'special':
          shake += 0.012 * T.shake;
          break;
        case 'floor':
          shake += 0.03 * s * T.shake;
          break;
        case 'wall':
          shake += 0.06 * s * T.shake;
          break;
        case 'ko':
          shake += 0.1 * T.shake;
          break;
        default:
          break;
      }
    }
    m.events.length = 0;
    for (let i = 0; i < 2; i++) {
      const f = m.f[i];
      if (f.state === 'ragdoll' && was[i] !== 'ragdoll' && cpus[0] !== null && m.phase === 'fight' && !f.ko) wide = WIDE_SECONDS;
      was[i] = f.state;
    }
    closeUp += ((m.phase === 'ko' && m.pf < 90 ? 1 : 0) - closeUp) * Math.min(1, ctx.dt * 4);
    const hero = m.phase === 'ko' || m.phase === 'over' ? m.f.find((f) => f.state === 'win' && !f.lost) : undefined;
    camera.fight({ a: m.f[0].e, b: m.f[1].e, shake, wideFor: wide, closeUp, hero: hero?.e ?? 0, openFloor: false, half: 5, ropeLine: 4.25, sides: 8 });
    shake = 0;
    wide = 0;
  },
});
