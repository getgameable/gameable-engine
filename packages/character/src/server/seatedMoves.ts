/**
 * Moves from the seat on a room's authority, with no three.js: the engine's riding set carries, in each take's own
 * block, when its strike comes, when a throw lets go, when the take ends, how far the limb may be bent to a target
 * and where the strike lands from the hips. A rider's move on the authority is those moments on a clock, said as
 * the page's seated layer says them (`started`, `contact`, `release`, `done`, `failed`), with the strike's point
 * from the rider's hips in the seat's frame; the take itself plays on the page.
 */

const MAGIC = 0x424f4d53;
const VERSION = 1;

/** A take of the riding set as its block states it, seconds from the take's start. */
export interface RidingTake {
  readonly take: string;
  readonly move: string;
  /** The limb as the page numbers it: 0 left hand, 1 right hand, 2 left foot, 3 right foot; -1 none. */
  readonly limb: number;
  /** The side the move goes to (`left`, `right`, `ahead`), or ''. */
  readonly toward: string;
  readonly kind: string;
  readonly strikeAt: number | null;
  readonly releaseAt: number | null;
  readonly doneAt: number;
  /** How far the limb's end may be bent to a target from where the take puts it, metres; 0: never. */
  readonly reach: number;
  /** Where the strike lands from the hips: right, up, ahead (metres, the pelvis' own axes, level). */
  readonly strikeFromHips: readonly [number, number, number] | null;
  readonly releaseFromHips: readonly [number, number, number] | null;
  /** Where the acting limb's end is on the take's first frame, from the hips (the performer's rest). */
  readonly restFromHips: readonly [number, number, number] | null;
  /** A take in which the hand on the move's side lets go of the bars (`_free_`). */
  readonly free: boolean;
}

/** What a binary motion set's header says of its takes (the riding set's blocks are in `rest`). */
export interface RidingHeader {
  readonly fps: number;
  readonly takes: readonly {
    readonly name: string;
    readonly frames: number;
    readonly rest: Record<string, unknown>;
  }[];
}

/**
 * The header of a binary motion set (`*.motion.bin`), read with no more than its JSON.
 *
 * @param bytes The set's bytes, or at least its header.
 * @returns The header.
 * @throws {Error} When the bytes are not a binary motion set.
 */
export function readRidingHeader(bytes: Uint8Array): RidingHeader {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 16 || view.getUint32(0, true) !== MAGIC) {
    throw new Error('readRidingHeader: not a binary motion set');
  }
  if (view.getUint16(4, true) !== VERSION) throw new Error('readRidingHeader: not version 1');
  const headerBytes = view.getUint32(8, true);
  if (bytes.length < 16 + headerBytes)
    throw new Error('readRidingHeader: the header has not all arrived');
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(16, 16 + headerBytes))) as {
    fps?: unknown;
    takes?: unknown;
  };
  if (!Array.isArray(header.takes)) throw new Error('readRidingHeader: no takes');
  const fps = typeof header.fps === 'number' && header.fps > 0 ? header.fps : 30;
  const takes = (header.takes as unknown[]).map((raw) => {
    const t = raw as { name?: unknown; frames?: unknown; rest?: unknown };
    return {
      name: typeof t.name === 'string' ? t.name : '',
      frames: typeof t.frames === 'number' ? t.frames : 0,
      rest:
        t.rest !== null && typeof t.rest === 'object' ? (t.rest as Record<string, unknown>) : {},
    };
  });
  return { fps, takes };
}

const LIMBS: Record<string, number> = {
  'left-arm': 0,
  'right-arm': 1,
  'left-leg': 2,
  'right-leg': 3,
};

/**
 * Three numbers, or null.
 *
 * @param v The value.
 * @returns The triple.
 */
function triple(v: unknown): readonly [number, number, number] | null {
  if (!Array.isArray(v) || v.length !== 3) return null;
  const out: number[] = [];
  for (const x of v as unknown[]) {
    if (typeof x !== 'number') return null;
    out.push(x);
  }
  return [out[0], out[1], out[2]];
}

/**
 * Three metres from a block (`right`, `up`, `ahead`), or null.
 *
 * @param v The block.
 * @returns The triple.
 */
function fromHips(v: unknown): readonly [number, number, number] | null {
  const b = v as { right?: unknown; up?: unknown; ahead?: unknown } | null;
  if (b === null || typeof b !== 'object') return null;
  const { right, up, ahead } = b;
  if (typeof right !== 'number' || typeof up !== 'number' || typeof ahead !== 'number') return null;
  return [right, up, ahead];
}

/**
 * The riding set's takes as their blocks state them.
 *
 * @param header The set's header ({@link readRidingHeader}).
 * @returns Every take of the riding part with a seated block.
 */
export function readRidingTakes(header: RidingHeader): RidingTake[] {
  const out: RidingTake[] = [];
  for (const t of header.takes) {
    if (t.rest.module !== 'riding') continue;
    const mark = t.rest.seated as Record<string, unknown> | null | undefined;
    if (mark === null || mark === undefined || typeof mark !== 'object') continue;
    const fps = typeof t.rest.fps === 'number' && t.rest.fps > 0 ? t.rest.fps : header.fps;
    const frames = t.frames;
    const moment = (key: string): number | null => {
      const at = mark[key];
      return typeof at === 'number' && at >= 0 && at <= frames - 1 ? at / fps : null;
    };
    const limbName = typeof mark.limb === 'string' ? mark.limb : '';
    out.push({
      take: t.name,
      move: typeof mark.move === 'string' && mark.move !== '' ? mark.move : t.name,
      limb: LIMBS[limbName] ?? -1,
      toward: typeof mark.toward === 'string' ? mark.toward : '',
      kind: typeof mark.kind === 'string' ? mark.kind : '',
      strikeAt: moment('strikeFrame'),
      releaseAt: moment('releaseFrame'),
      doneAt: Math.max(0, frames - 1) / fps,
      reach: typeof mark.reachM === 'number' && mark.reachM > 0 ? mark.reachM : 0,
      strikeFromHips: fromHips(mark.strikeFromHipsM),
      releaseFromHips: fromHips(mark.releaseFromHipsM),
      restFromHips: triple(mark.limbFromHipsFirstFrameM),
      free: t.name.includes('_free_'),
    });
  }
  return out;
}

/** What a seated move is asked with (the script's `seated-move`, less its entity). */
export interface SeatedMoveAsk {
  readonly move: string;
  readonly side: 'either' | 'left' | 'right';
  readonly hands: 'performed' | 'follow' | 'hold';
  /** Played that many times quicker than performed; 0 or 1 is the take's own rate. */
  readonly rate: number;
  readonly hold: boolean;
  readonly target?: readonly [number, number, number];
}

/** A moment of a move, as the page's seated layer says it (the `motion-event`'s fields). */
export interface SeatedMoveSaid {
  readonly kind: 'started' | 'contact' | 'release' | 'done' | 'failed';
  readonly name: string;
  readonly reason: string;
  readonly limb: number;
  readonly point: readonly [number, number, number];
  readonly velocity: readonly [number, number, number];
  readonly facing: number;
  readonly amount: number;
}

/** What a seat answers of a seated rider for its moves. */
export interface SeatedMoveSeats {
  /**
   * Where the rider's hips are, 7 floats: position, then the seat's turn (x left, y up, z forward).
   *
   * @returns False when the entity sits on nothing.
   */
  riderHips(entity: number, out: Float32Array): boolean;
  /** How fast the seat moves, world metres a second (3 floats). False when the entity sits on nothing. */
  riderVelocity(entity: number, out: Float32Array): boolean;
}

export interface SeatedMoveTimerOptions {
  readonly takes: readonly RidingTake[];
  readonly seats: SeatedMoveSeats;
  /** The simulation's step, seconds. Default 1/60. */
  readonly stepSeconds?: number;
}

/** The riders' moves from the seat on the authority. */
export interface SeatedMoveTimer {
  /**
   * Play a move: its take picked by the move's name, the side and the hands as the page's layer picks it; a move
   * under way is replaced (said `failed`, `replaced`).
   *
   * @returns False (and `failed` said with its reason) for a rider on no seat or a move the set has not.
   */
  play(entity: number, ask: SeatedMoveAsk): boolean;
  /** Stop a move under way (`failed`, `cancelled`). False when none was. */
  stop(entity: number): boolean;
  /** Where the move is aimed now; null takes the target away. */
  target(entity: number, target: readonly [number, number, number] | null): void;
  /** The move an entity plays, or null. */
  playing(entity: number): string | null;
  /** A rider off its seat: its move is over (`failed`, `unseated`). */
  unseated(entity: number): void;
  /** Each step: the clocks on, the moments said. */
  step(say: (entity: number, said: SeatedMoveSaid) => void): void;
}

interface Playing {
  readonly take: RidingTake;
  readonly rate: number;
  t: number;
  target: readonly [number, number, number] | null;
  struck: boolean;
  released: boolean;
}

/**
 * Make the riders' moves from the seat.
 *
 * @param options The set's takes, the seats and the step.
 * @returns The timer.
 */
export function createSeatedMoveTimer(options: SeatedMoveTimerOptions): SeatedMoveTimer {
  const { takes, seats } = options;
  const dt = options.stepSeconds ?? 1 / 60;
  const playing = new Map<number, Playing>();
  const hips = new Float32Array(7);
  const velocity = new Float32Array(3);
  let saying: ((entity: number, said: SeatedMoveSaid) => void) | null = null;
  const pending: { entity: number; said: SeatedMoveSaid }[] = [];
  const say = (entity: number, said: SeatedMoveSaid): void => {
    if (saying === null) pending.push({ entity, said });
    else saying(entity, said);
  };
  /**
   * A point from the hips in the seat's frame (right, up, ahead), world; the hips when there is none.
   *
   * @param off The offset.
   * @returns The point.
   */
  const pointOf = (off: readonly [number, number, number] | null): [number, number, number] => {
    const [qx, qy, qz, qw] = [hips[3], hips[4], hips[5], hips[6]];
    if (off === null) return [hips[0], hips[1], hips[2]];
    // (the seat's frame: x left, so `right` is -x)
    const vx = -off[0];
    const vy = off[1];
    const vz = off[2];
    // q v q^-1
    const ix = qw * vx + qy * vz - qz * vy;
    const iy = qw * vy + qz * vx - qx * vz;
    const iz = qw * vz + qx * vy - qy * vx;
    const iw = -qx * vx - qy * vy - qz * vz;
    return [
      hips[0] + (ix * qw + iw * -qx + iy * -qz - iz * -qy),
      hips[1] + (iy * qw + iw * -qy + iz * -qx - ix * -qz),
      hips[2] + (iz * qw + iw * -qz + ix * -qy - iy * -qx),
    ];
  };
  const facing = (): number =>
    Math.atan2(
      2 * (hips[6] * hips[4] + hips[3] * hips[5]),
      1 - 2 * (hips[4] * hips[4] + hips[3] * hips[3]),
    );
  const moment = (
    entity: number,
    p: Playing,
    kind: SeatedMoveSaid['kind'],
    reason: string,
    off: readonly [number, number, number] | null,
    amount = 0,
  ): void => {
    const on = seats.riderHips(entity, hips);
    if (!seats.riderVelocity(entity, velocity)) velocity.fill(0);
    say(entity, {
      kind,
      name: p.take.move,
      reason,
      limb: p.take.limb,
      point: on ? pointOf(off) : [0, 0, 0],
      velocity: [velocity[0], velocity[1], velocity[2]],
      facing: on ? facing() : 0,
      amount,
    });
  };
  const failed = (entity: number, name: string, reason: string, limb = -1): void => {
    say(entity, {
      kind: 'failed',
      name,
      reason,
      limb,
      point: [0, 0, 0],
      velocity: [0, 0, 0],
      facing: 0,
      amount: 0,
    });
  };
  return {
    play(entity, ask) {
      const was = playing.get(entity);
      if (was !== undefined) {
        playing.delete(entity);
        failed(entity, was.take.move, 'replaced', was.take.limb);
      }
      if (!seats.riderHips(entity, hips)) {
        failed(entity, ask.move, 'not-seated');
        return false;
      }
      // The take: the move's, to the side asked (either: the first), the hands as asked (`follow`: the one in
      // which the hand lets go, when the set has it).
      const sided = takes.filter(
        (t) =>
          t.move === ask.move &&
          (ask.side === 'either' || t.take.endsWith(`_${ask.side}`) || t.toward === ask.side),
      );
      const pool = sided.length > 0 ? sided : takes.filter((t) => t.move === ask.move);
      const take =
        pool.find((t) => t.free === (ask.hands === 'follow')) ??
        pool.find((t) => !t.free) ??
        pool.at(0);
      if (take === undefined) {
        failed(entity, ask.move, 'unknown-move');
        return false;
      }
      const p: Playing = {
        take,
        rate: ask.rate > 0 ? ask.rate : 1,
        t: 0,
        target: ask.target ?? null,
        struck: false,
        released: false,
      };
      playing.set(entity, p);
      moment(entity, p, 'started', '', take.restFromHips);
      return true;
    },
    stop(entity) {
      const p = playing.get(entity);
      if (p === undefined) return false;
      playing.delete(entity);
      failed(entity, p.take.move, 'cancelled', p.take.limb);
      return true;
    },
    target(entity, target) {
      const p = playing.get(entity);
      if (p !== undefined) p.target = target;
    },
    playing(entity) {
      return playing.get(entity)?.take.move ?? null;
    },
    unseated(entity) {
      const p = playing.get(entity);
      if (p === undefined) return;
      playing.delete(entity);
      failed(entity, p.take.move, 'unseated', p.take.limb);
    },
    step(tell) {
      saying = tell;
      for (const { entity, said } of pending.splice(0)) tell(entity, said);
      for (const [entity, p] of playing) {
        p.t += dt * p.rate;
        const take = p.take;
        if (!p.struck && take.strikeAt !== null && p.t >= take.strikeAt) {
          p.struck = true;
          // The strike: where the take puts the limb's end, bent to a target within reach; out of range, the take
          // as performed and how far short it falls.
          if (!seats.riderHips(entity, hips)) {
            moment(entity, p, 'contact', '', take.strikeFromHips);
          } else {
            const at = pointOf(take.strikeFromHips);
            let reason = '';
            let amount = 0;
            if (p.target !== null) {
              const d = Math.hypot(p.target[0] - at[0], p.target[1] - at[1], p.target[2] - at[2]);
              if (d <= take.reach) {
                at[0] = p.target[0];
                at[1] = p.target[1];
                at[2] = p.target[2];
              } else {
                reason = 'out-of-range';
                amount = d - take.reach;
                if (take.reach > 0 && d > 1e-9) {
                  const k = take.reach / d;
                  at[0] += (p.target[0] - at[0]) * k;
                  at[1] += (p.target[1] - at[1]) * k;
                  at[2] += (p.target[2] - at[2]) * k;
                }
              }
            }
            if (!seats.riderVelocity(entity, velocity)) velocity.fill(0);
            say(entity, {
              kind: 'contact',
              name: take.move,
              reason,
              limb: take.limb,
              point: at,
              velocity: [velocity[0], velocity[1], velocity[2]],
              facing: facing(),
              amount,
            });
          }
        }
        if (!p.released && take.releaseAt !== null && p.t >= take.releaseAt) {
          p.released = true;
          moment(entity, p, 'release', '', take.releaseFromHips);
        }
        if (p.t >= take.doneAt) {
          playing.delete(entity);
          moment(entity, p, 'done', '', take.restFromHips);
        }
      }
      saying = null;
    },
  };
}
