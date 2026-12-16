/**
 * fightPack — the fight pack: every fighting move as engine data (the movement system does
 * locomotion; every punch, kick, elbow, knee, sweep and throw belongs to the fight pack,
 * tagged by style, so a game picks what its fighters have).
 *
 * A fight pack is a motion set (`soma-motion`, text or the compact binary) whose takes of the part
 * `strikes` are the moves' captured motions, with a `fight` block beside the takes that says what each
 * STRIKE is in frames at 60 a second: when it can first hit (`startup`), how long it hits (`active`),
 * how long it recovers (`recovery`), what it does on a hit and on a block (`damage`, `hitstun`,
 * `blockstun`, `push`, `pushBlock`, `hitstop`, `strength`, a `launch` into the rag-doll, a `sweep`),
 * where it lands (`level`: high, mid, low or overhead) and with what (`limb`: a hand, a foot, a knee or
 * an elbow, each side), how far that part reaches (`radius`), which take plays it and the part of the
 * take (`take`: its name, the frames used, its contact frame when the file says it, how much of its own
 * step, rise and turn it keeps), where it is aimed on the other body (`aim`, `aimWeight`, `reachMax`),
 * and its styles. A quick strike names its power version (`power`); a throw carries a `grab`.
 *
 * The numbers are the game's rules; the engine plays the take and reads the data (`strikeOf`,
 * `fightMoves`, `powerOf`). A strike that breaks a rule is left out and said, never the whole file.
 *
 * ```json
 * { "format": "soma-motion", "version": 1, "name": "fight-v1", "kind": "fighting",
 *   "takes": [ { "name": "boxing_hook_lead", "module": "strikes", "fps": 30, "frames": 62, "bones": {}, "root": [] } ],
 *   "fight": {
 *     "strikes": [
 *       { "id": "hook", "name": "Hook", "take": { "name": "boxing_hook_lead", "step": 0.3 },
 *         "startup": 8, "active": 3, "recovery": 18, "damage": 9, "hitstun": 22, "blockstun": 14,
 *         "level": "high", "limb": "lh", "radius": 0.12, "push": 0.55, "pushBlock": 0.35, "hitstop": 11,
 *         "strength": 0.7, "styles": ["boxing"], "power": "powerhook" }
 *     ]
 *   }
 * }
 * ```
 */

/** The part (module) of a set the fight pack's strikes are takes of. */
export const FIGHT_STRIKES_MODULE = 'strikes';

/** Where a strike lands on the other body. */
export const FIGHT_LEVELS = ['high', 'mid', 'low', 'overhead'] as const;
export type FightLevel = (typeof FIGHT_LEVELS)[number];

/** What strikes: the left or right hand, foot, knee or elbow. */
export const FIGHT_LIMBS = ['lh', 'rh', 'lf', 'rf', 'lk', 'rk', 'le', 're'] as const;
export type FightLimb = (typeof FIGHT_LIMBS)[number];

/** Where a strike is aimed on the other body, when it says. */
export const FIGHT_AIMS = ['head', 'chin', 'body', 'thigh', 'legs', 'ankle'] as const;
export type FightAim = (typeof FIGHT_AIMS)[number];

/** The take a strike plays, and the part of it. */
export interface FightTake {
  /** The take's name in the set. */
  name: string;
  /** The frames of the take used (the take's own frames; absent: all of it). */
  from?: number;
  to?: number;
  /** The frame the strike lands on, when the file says (else the engine finds it: the fist or foot furthest forward). */
  contact?: number;
  /** How much of the take's own step forward (0 to 1; absent: all), of its rise off the floor, of its turn about the vertical. */
  step?: number;
  lift?: number;
  turn?: number;
}

/** A throw: two takes played together (the attacker's and the one taken), or a body held in the arms. */
export interface FightGrab {
  attacker: string;
  victim: string;
  /** No take for the one taken: its body is held in the arms (a slam) and let go at `slam`. */
  held?: boolean;
  /** Frames of the takes: where it takes hold, the slam, the one taken lying still, the attacker back up. */
  at: number;
  slam: number;
  lies: number;
  end: number;
  /** The distance between the two takes' starting points, metres, at the takes' own size. */
  gap: number;
  /** The frames of the one taken held under a mount: flat on its back, and with a leg in. */
  under?: number;
  half?: number;
  /** The ground and pound in the pair: the attacker's frames where each punch lands, and whether the first is the left. */
  pound?: { hits: number[]; leftFirst: boolean };
  /** The attacker's getting up when its own take has none: a window of another take. */
  rise?: { clip: string; from: number; to: number };
  /** How far it reaches to take hold, metres, centre to centre. */
  reach: number;
  /** Playback speed (1 as captured). */
  speed: number;
  damage: number;
}

/** One strike of the pack, as read. */
export interface FightStrike {
  id: string;
  /** Its name on screen. */
  name: string;
  /** The take it plays, or null for a strike the game poses itself (a throw from key poses). */
  take: FightTake | null;
  /** Frames at 60 a second: the wind-up, the hitting frames, the recovery; `total` their sum. */
  startup: number;
  active: number;
  recovery: number;
  total: number;
  damage: number;
  hitstun: number;
  blockstun: number;
  level: FightLevel;
  limb: FightLimb;
  /** The striking part's reach radius, metres. */
  radius: number;
  /** How far the one hit slides back, metres, on a hit and on a block. */
  push: number;
  pushBlock: number;
  /** The impact freeze, frames. */
  hitstop: number;
  /** 0 to 1: the size of the reaction, the shake and the sound. */
  strength: number;
  /** Into the rag-doll: speed away and up, metres a second, and a spin. */
  launch?: { x: number; y: number; spin?: number };
  /** Takes the legs out: the body tips over backwards. */
  sweep?: boolean;
  /** Thrown from the crouch; thrown in the air. */
  crouch?: boolean;
  air?: boolean;
  /** Forward travel, metres, between frames. */
  travel?: { from: number; to: number; dx: number; dy?: number }[];
  /** How close the bodies come while it is thrown (each body's share, metres at scale 1). */
  close?: number;
  special?: boolean;
  /** Frames that take a hit without flinching. */
  armor?: [number, number];
  aim?: FightAim;
  aimWeight?: number;
  /** The most of the limb's length the aim may stretch it to (a hook lands with the elbow bent). */
  reachMax?: number;
  /** A wind-up laid on the take, degrees: the body coils back and down, then whips through. */
  wind?: number;
  /** A standing take thrown in the air: the legs drawn up under the body. */
  tuck?: boolean;
  /** The body leans in from the hips as it lands, degrees. */
  lean?: number;
  /** The spine kept straight as the punches keep it. */
  posture?: boolean;
  /** A kick whose standing foot stays down on the floor. */
  plant?: boolean;
  /** The legs pedal (a bicycle kick): radians a frame, hits it can land, frames between them. */
  pedal?: { rate: number; hits: number; gap: number };
  /** Thrown in the air: the flight it sets as it starts, metres a second forward and up. */
  airBoost?: { x: number; y: number };
  /** A throw, not a strike. */
  grab?: FightGrab;
  /** A power strike: slower, stronger, open to a counter while it recovers too. */
  power?: boolean;
  /** The id of its power version (the power button held), when it has one. */
  powerOf?: string;
  /** The styles it belongs to; empty: every fighter's. */
  styles: string[];
}

/** A fight pack, as read. */
export interface FightPack {
  /** The set's name. */
  name: string;
  /** The strikes by id, in the file's order. */
  strikes: Map<string, FightStrike>;
  /** The names of the set's takes (empty when the value had none: a pack read without its takes). */
  takes: Set<string>;
  /** What was left out, and why. */
  refused: { id: string; reason: string }[];
}

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const count = (x: unknown): x is number => finite(x) && x >= 0 && Number.isInteger(x);
const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object';

/**
 * Read a fight pack from a set's own words (the parsed JSON, or what `decodeMotionSet` gives back
 * of the compact binary): every strike of its `fight.strikes` that keeps the rules, the rest said.
 *
 * @param value The set (`takes` and `fight`), or the `fight` block alone.
 * @returns The pack.
 *
 * @example
 * ```ts
 * import { parseFightPack, strikeOf } from 'gameable/animation';
 *
 * const pack = parseFightPack(await (await fetch('sets/fight-v1.motion.json')).json());
 * console.log(strikeOf(pack, 'jab')?.startup, pack.refused);
 * ```
 */
export function parseFightPack(value: unknown): FightPack {
  const set = value as {
    name?: unknown;
    takes?: unknown;
    fight?: unknown;
    strikes?: unknown;
  } | null;
  const takeFrames = new Map<string, number>();
  if (set && Array.isArray(set.takes)) {
    for (const raw of set.takes as unknown[]) {
      const take = raw as { name?: unknown; frames?: unknown } | null;
      if (take && typeof take.name === 'string' && finite(take.frames) && take.frames > 0)
        takeFrames.set(take.name, take.frames);
    }
  }
  const checkTakes = set && (set.fight !== undefined || set.takes !== undefined);
  const block = (set && isRecord(set.fight) ? set.fight : set) as { strikes?: unknown } | null;
  const list = block && Array.isArray(block.strikes) ? (block.strikes as unknown[]) : [];
  const strikes = new Map<string, FightStrike>();
  const refused: { id: string; reason: string }[] = [];
  const name = set && typeof set.name === 'string' ? set.name : '';
  for (const [k, raw] of list.entries()) {
    const read = readStrike(raw, k, checkTakes ? takeFrames : null);
    if ('reason' in read) refused.push(read);
    else if (strikes.has(read.id)) refused.push({ id: read.id, reason: 'is listed twice' });
    else strikes.set(read.id, read);
  }
  // A quick strike's power version must be a strike of the pack.
  for (const s of strikes.values()) {
    if (s.powerOf !== undefined && !strikes.has(s.powerOf)) {
      refused.push({ id: s.id, reason: `names a power version "${s.powerOf}" the pack has not` });
      delete s.powerOf;
    }
  }
  return { name, strikes, takes: new Set(takeFrames.keys()), refused };
}

/**
 * One strike of the file's list, read against the rules.
 *
 * @param raw The file's own words for it.
 * @param k Its place in the list, for a strike with no id.
 * @param takeFrames The set's takes and their frames, or null for a fight block alone.
 * @returns The strike, or why it is refused.
 */
function readStrike(
  raw: unknown,
  k: number,
  takeFrames: Map<string, number> | null,
): FightStrike | { id: string; reason: string } {
  if (!isRecord(raw)) return { id: `strike ${String(k)}`, reason: 'is not an object' };
  const id = typeof raw.id === 'string' && raw.id ? raw.id : '';
  if (!id) return { id: `strike ${String(k)}`, reason: 'has no id' };
  for (const key of ['startup', 'active', 'recovery', 'hitstun', 'blockstun', 'hitstop'] as const) {
    if (!count(raw[key])) return { id, reason: `has no ${key} (whole frames, 0 or more)` };
  }
  for (const key of ['damage', 'radius', 'push', 'pushBlock', 'strength'] as const) {
    if (!finite(raw[key]) || raw[key] < 0)
      return { id, reason: `has no ${key} (a number, 0 or more)` };
  }
  if (!(FIGHT_LEVELS as readonly string[]).includes(raw.level as string))
    return { id, reason: `has a level that is not one of ${FIGHT_LEVELS.join(', ')}` };
  if (!(FIGHT_LIMBS as readonly string[]).includes(raw.limb as string))
    return { id, reason: `has a limb that is not one of ${FIGHT_LIMBS.join(', ')}` };
  let take: FightTake | null = null;
  if (raw.take !== undefined && raw.take !== null) {
    const t =
      typeof raw.take === 'string' ? { name: raw.take } : (raw.take as Record<string, unknown>);
    if (!isRecord(t) || typeof t.name !== 'string' || !t.name)
      return { id, reason: 'has a take with no name' };
    const frames = takeFrames?.get(t.name);
    if (takeFrames !== null && frames === undefined)
      return { id, reason: `plays a take "${t.name}" the set has not` };
    const last = frames === undefined ? Infinity : frames - 1;
    take = { name: t.name };
    for (const key of ['from', 'to', 'contact'] as const) {
      const v = t[key];
      if (v === undefined) continue;
      if (!count(v) || v > last)
        return { id, reason: `has a take ${key} that is not a frame of "${t.name}"` };
      take[key] = v;
    }
    if (take.from !== undefined && take.to !== undefined && take.to < take.from)
      return { id, reason: 'has a take that ends before it starts' };
    for (const key of ['step', 'lift', 'turn'] as const) {
      const v = t[key];
      if (v === undefined) continue;
      if (!finite(v)) return { id, reason: `has a take ${key} that is not a number` };
      take[key] = v;
    }
  }
  if (raw.aim !== undefined && !(FIGHT_AIMS as readonly string[]).includes(raw.aim as string))
    return { id, reason: `is aimed at something that is not one of ${FIGHT_AIMS.join(', ')}` };
  const styles = Array.isArray(raw.styles)
    ? (raw.styles as unknown[]).filter((s): s is string => typeof s === 'string')
    : [];
  const startup = raw.startup as number;
  const active = raw.active as number;
  const recovery = raw.recovery as number;
  const strike: FightStrike = {
    id,
    name: typeof raw.name === 'string' && raw.name ? raw.name : id,
    take,
    startup,
    active,
    recovery,
    total: startup + active + recovery,
    damage: raw.damage as number,
    hitstun: raw.hitstun as number,
    blockstun: raw.blockstun as number,
    level: raw.level as FightLevel,
    limb: raw.limb as FightLimb,
    radius: raw.radius as number,
    push: raw.push as number,
    pushBlock: raw.pushBlock as number,
    hitstop: raw.hitstop as number,
    strength: raw.strength as number,
    styles,
  };
  // The rest, as the file has it, when it is the right shape; a wrong shape is left out, never the strike.
  if (isRecord(raw.launch) && finite(raw.launch.x) && finite(raw.launch.y))
    strike.launch = {
      x: raw.launch.x,
      y: raw.launch.y,
      ...(finite(raw.launch.spin) ? { spin: raw.launch.spin } : {}),
    };
  for (const key of [
    'sweep',
    'crouch',
    'air',
    'special',
    'tuck',
    'posture',
    'plant',
    'power',
  ] as const) {
    if (raw[key] === true) strike[key] = true;
  }
  if (Array.isArray(raw.travel)) {
    const travel = (raw.travel as unknown[]).filter(
      (t): t is { from: number; to: number; dx: number; dy?: number } =>
        isRecord(t) && finite(t.from) && finite(t.to) && finite(t.dx),
    );
    if (travel.length)
      strike.travel = travel.map((t) => ({
        from: t.from,
        to: t.to,
        dx: t.dx,
        ...(finite(t.dy) ? { dy: t.dy } : {}),
      }));
  }
  for (const key of ['close', 'aimWeight', 'reachMax', 'wind', 'lean'] as const) {
    if (finite(raw[key])) strike[key] = raw[key];
  }
  if (Array.isArray(raw.armor) && finite(raw.armor[0]) && finite(raw.armor[1]))
    strike.armor = [raw.armor[0], raw.armor[1]];
  if (typeof raw.aim === 'string') strike.aim = raw.aim as FightAim;
  if (
    isRecord(raw.pedal) &&
    finite(raw.pedal.rate) &&
    finite(raw.pedal.hits) &&
    finite(raw.pedal.gap)
  )
    strike.pedal = { rate: raw.pedal.rate, hits: raw.pedal.hits, gap: raw.pedal.gap };
  if (isRecord(raw.airBoost) && finite(raw.airBoost.x) && finite(raw.airBoost.y))
    strike.airBoost = { x: raw.airBoost.x, y: raw.airBoost.y };
  if (typeof raw.power === 'string' && raw.power) strike.powerOf = raw.power;
  if (isRecord(raw.grab)) {
    const g = raw.grab;
    const ok =
      typeof g.attacker === 'string' &&
      typeof g.victim === 'string' &&
      count(g.at) &&
      count(g.slam) &&
      count(g.lies) &&
      count(g.end) &&
      finite(g.gap) &&
      finite(g.reach) &&
      finite(g.speed) &&
      finite(g.damage);
    if (!ok)
      return { id, reason: 'has a grab that lacks its takes, frames, gap, reach, speed or damage' };
    for (const name of [g.attacker, g.victim] as string[]) {
      if (name && takeFrames !== null && !takeFrames.has(name))
        return { id, reason: `has a grab that plays a take "${name}" the set has not` };
    }
    const grab: FightGrab = {
      attacker: g.attacker as string,
      victim: g.victim as string,
      at: g.at as number,
      slam: g.slam as number,
      lies: g.lies as number,
      end: g.end as number,
      gap: g.gap as number,
      reach: g.reach as number,
      speed: g.speed as number,
      damage: g.damage as number,
    };
    if (g.held === true) grab.held = true;
    if (count(g.under)) grab.under = g.under;
    if (count(g.half)) grab.half = g.half;
    if (isRecord(g.pound) && Array.isArray(g.pound.hits))
      grab.pound = {
        hits: (g.pound.hits as unknown[]).filter(count),
        leftFirst: g.pound.leftFirst === true,
      };
    if (
      isRecord(g.rise) &&
      typeof g.rise.clip === 'string' &&
      count(g.rise.from) &&
      count(g.rise.to)
    )
      grab.rise = { clip: g.rise.clip, from: g.rise.from, to: g.rise.to };
    strike.grab = grab;
  }
  return strike;
}

/**
 * A strike by id.
 *
 * @param pack The pack.
 * @param id The strike's id (`jab`).
 * @returns The strike, or null.
 *
 * @example
 * ```ts
 * const jab = strikeOf(pack, 'jab');
 * if (jab) console.log(jab.startup, jab.active, jab.recovery, jab.damage);
 * ```
 */
export function strikeOf(pack: FightPack, id: string): FightStrike | null {
  return pack.strikes.get(id) ?? null;
}

/**
 * The strike thrown for a quick one with the power button held: its power version, else itself.
 *
 * @param pack The pack.
 * @param id The quick strike's id.
 * @returns The id to throw.
 *
 * @example
 * ```ts
 * console.log(powerOf(pack, 'jab')); // 'powerjab'
 * ```
 */
export function powerOf(pack: FightPack, id: string): string {
  return pack.strikes.get(id)?.powerOf ?? id;
}

/**
 * The strikes a fighter of these styles has: every strike of no style (everyone's) and every one of
 * a style named; with no styles, every strike of the pack.
 *
 * @param pack The pack.
 * @param styles The fighter's styles (`['boxing', 'wrestling']`).
 * @returns The strikes, in the pack's order.
 *
 * @example
 * ```ts
 * const mine = fightMoves(pack, ['boxing']);
 * console.log(mine.map((s) => s.id));
 * ```
 */
export function fightMoves(pack: FightPack, styles?: readonly string[]): FightStrike[] {
  const out: FightStrike[] = [];
  for (const s of pack.strikes.values()) {
    if (!styles || s.styles.length === 0 || s.styles.some((style) => styles.includes(style)))
      out.push(s);
  }
  return out;
}
