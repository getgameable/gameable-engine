// The fight layer of one live character (the fight kit's script door): the engine's fight driver on the
// character's own body, fed by the bridge's fight commands, its pose handed to the bones through the bone pose door
// after the character's own clips and head aim. The pack (the fight set) is the bridge's, read once; the body is
// built from the character's rig at rest, scaled to its drawn height.
import { Vector3, type Object3D } from 'three/webgpu';
import {
  FightBody,
  fightBodyFromSkeleton,
  FightDriver,
  fightJointNamesOf,
  fightTouch,
  type FightBounds,
  type FightFrame,
  type FightHit,
  type FightPack,
  type FightRise,
  type FightSkeletonLike,
  type FightTargetLike,
} from '@gameable/animation';
import type { BonePose } from './bonePose.js';

/** the fight set, read: the pack, the joints its takes move, and the pack's fight block as the pack carries it (JSON text) */
export interface FightSet {
  readonly name: string;
  readonly pack: FightPack;
  readonly joints: readonly string[];
  readonly json: string;
}

/** where one fighter's strike met the other's body: the part struck, the point (world), the nearer leg */
export interface FightContact {
  zone: number;
  x: number;
  y: number;
  z: number;
  /** +1 the struck body's left leg is the nearer to the striker, -1 its right */
  leg: number;
}

/** a character's rig at rest as a skeleton the fight body is built from */
export function skeletonOfRig(rig: Object3D): FightSkeletonLike {
  const joints: {
    name: string;
    parent: number;
    localPosition: { x: number; y: number; z: number };
    localRotation: { x: number; y: number; z: number; w: number };
  }[] = [];
  const index = new Map<Object3D, number>();
  rig.traverse((node) => {
    if ((node as { isBone?: boolean }).isBone !== true) return;
    const parent = node.parent !== null ? (index.get(node.parent) ?? -1) : -1;
    index.set(node, joints.length);
    joints.push({
      name: node.name,
      parent,
      localPosition: { x: node.position.x, y: node.position.y, z: node.position.z },
      localRotation: { x: node.quaternion.x, y: node.quaternion.y, z: node.quaternion.z, w: node.quaternion.w },
    });
  });
  return { joints };
}

/**
 * what the game says of a fighter each step: where it stands (world) and the yaw its object is turned by, the other
 * fighter it fights (an entity; 0 none), and the rest
 */
export type FightRequest = Omit<FightFrame, 'x' | 'y' | 'depth' | 'turn' | 'target'> & {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly target: number;
};

/** what the camera and the game read of a fighter */
export interface FightState {
  /** where the driver has it: along, up, across; the way it faces */
  readonly x: number;
  readonly y: number;
  readonly depth: number;
  readonly facing: number;
  /** thrown or lying; lying at rest; getting up; thrown and still in the air; lying face up */
  readonly ragdolled: boolean;
  readonly down: boolean;
  readonly rising: boolean;
  readonly airborne: boolean;
  readonly faceUp: boolean;
  /** the body's scale (its drawn height over the clips' own), the head's height, how high it is */
  readonly scale: number;
  readonly headY: number;
  readonly lift: number;
  /** the pose this step (a recording's, a test's): every joint's turn in its parent, and the hips' place */
  readonly pose: {
    readonly local: readonly { readonly x: number; readonly y: number; readonly z: number; readonly w: number }[];
    readonly hips: { readonly x: number; readonly y: number; readonly z: number };
  };
}

export class FightLayer {
  readonly driver: FightDriver;
  readonly body: FightBody;
  /** the pose handed to the bone pose door: the body's names bound once, the driver's rotations, the hips copied */
  readonly handed: BonePose & { readonly hips: { readonly joint: string; x: number; y: number; z: number } };
  /** the request for this step, or none (the pose stays as it was) */
  request: FightRequest | null = null;
  /** the line's turn off the floor's, as the last step had it */
  turn = 0;
  /** the other fighter this one fights (the request's `target`, resolved by the bridge before the step), or none */
  target: FightLayer | null = null;
  private y = 0;
  private readonly frame: FightFrame;
  /** the target as the driver reads it, refilled each step */
  private targetLike: { -readonly [K in keyof FightTargetLike]: FightTargetLike[K] } | null = null;
  private readonly at = { x: 0, y: 0 };
  private readonly tip = new Vector3();

  constructor(
    skeleton: FightSkeletonLike,
    set: FightSet,
    stature: number,
    height: number,
    options: { random?: () => number; bounds?: FightBounds },
    name = 'package',
  ) {
    const json = fightBodyFromSkeleton(skeleton, set.joints, stature, name);
    this.body = new FightBody(json, height / stature, height);
    this.driver = new FightDriver(this.body, set.pack, options);
    const j = this.body.j;
    this.handed = {
      names: this.body.names.map((n, i) => (i === j.Root ? '' : n)),
      rotations: this.driver.pose.local,
      hips: { joint: this.body.names[j.Hips], x: 0, y: 0, z: 0 },
    };
    this.frame = {
      base: null,
      stance: 'stand',
      guardUp: false,
      fists: '',
      mirrored: false,
      facing: 1,
      x: 0,
      y: 0,
      depth: 0,
      turn: 0,
      grounded: true,
      crouch: false,
      guard: 0,
      posture: true,
      look: null,
      lookWeight: 0,
      strike: null,
      turning: 0,
      frozen: false,
      held: false,
      bounce: 0,
      target: null,
      reach: 0,
      bulk: 1,
      blend: -1,
      arc: -1,
      jumpDir: 0,
      flip: false,
      squash: 0,
      pitch: 0,
      squashReset: false,
      recoil: 0,
      anchor: 0,
      turnTo: 0,
      reset: false,
    };
  }

  /** one fixed step: the request on the driver */
  step(): void {
    const r = this.request;
    if (r === null) return;
    const x = r.x,
      y = r.y,
      z = r.z,
      yaw = r.yaw;
    const f = this.frame;
    f.base = r.base;
    f.stance = r.stance;
    f.guardUp = r.guardUp;
    f.fists = r.fists;
    f.mirrored = r.mirrored;
    f.facing = r.facing;
    f.grounded = r.grounded;
    f.crouch = r.crouch;
    f.guard = r.guard;
    f.posture = r.posture;
    f.look = r.look;
    f.lookWeight = r.lookWeight;
    f.strike = r.strike;
    f.turning = r.turning;
    f.frozen = r.frozen;
    f.held = r.held;
    f.bounce = r.bounce;
    f.reach = r.reach;
    f.bulk = r.bulk;
    f.blend = r.blend;
    f.arc = r.arc;
    f.jumpDir = r.jumpDir;
    f.flip = r.flip;
    f.squash = r.squash;
    f.pitch = r.pitch;
    f.squashReset = r.squashReset;
    f.recoil = r.recoil;
    f.anchor = r.anchor;
    f.turnTo = r.turnTo;
    f.reset = r.reset;
    const o = this.target;
    if (o === null) f.target = null;
    else {
      const t = this.targetLike ?? { world: o.driver.world, body: o.body, guardUp: false, x: 0, depth: 0 };
      t.world = o.driver.world;
      t.body = o.body;
      t.guardUp = o.request?.guardUp ?? false;
      // where the game has the other (its own place, as Fight Lab's fighter reads its opponent's), not where its
      // thrown body is: a body flung off the line is met where the game keeps it
      t.x = o.request?.x ?? o.driver.x;
      t.depth = o.request?.z ?? o.driver.depth;
      this.targetLike = t;
      f.target = t;
    }
    f.x = x;
    f.y = y;
    f.depth = z;
    // the fighter's own frame faces +z; its object is turned yaw = facing * pi/2 + turn (the line's turn, read
    // while the game places the entity; kept while the driver leads, the body lying or rising)
    if (!this.leads) this.turn = yaw - (r.facing * Math.PI) / 2;
    f.turn = this.turn;
    this.y = y;
    this.driver.step(f);
    const h = this.driver.pose.hips;
    this.handed.hips.x = h.x;
    this.handed.hips.y = h.y;
    this.handed.hips.z = h.z;
  }

  hit(h: FightHit): void {
    this.driver.hit(h);
  }

  fall(v: { x: number; y: number; z: number }, spin: number, turn: number, kick = false): void {
    if (kick && this.driver.ragdolled) this.driver.kick(v, spin);
    else this.driver.fall(v, spin, turn);
  }

  getUp(quick: boolean): FightRise | null {
    return this.driver.getUp(quick);
  }

  /** the pose is the driver's own place (thrown, lying, rising): the entity follows it */
  get leads(): boolean {
    return this.driver.ragdolled || this.driver.rising;
  }

  /**
   * Whether this fighter's strike meets the other's body this step, as Fight Lab tests it: the strike's areas (the
   * striking part and the path its tip swept) against the other's hurt areas, in order, the first pair that touch;
   * `out` the part struck, the point (world; its depth the strike's tip's) and the struck body's nearer leg.
   */
  contact(def: FightLayer, out: FightContact): boolean {
    const a = this.driver;
    const d = def.driver;
    if (a.strike.length === 0) return false;
    for (const s of a.strike) {
      for (const h of d.hurt) {
        if (!fightTouch(s, h, this.at)) continue;
        a.tipPoint(this.tip);
        out.zone = h.zone;
        out.x = this.at.x;
        out.y = this.at.y;
        out.z = this.tip.z;
        out.leg = d.nearLeg(a);
        return true;
      }
    }
    return false;
  }

  state(facing: number): FightState {
    const d = this.driver;
    return {
      x: d.x,
      y: this.y,
      depth: d.depth,
      facing,
      ragdolled: d.ragdolled,
      down: d.down,
      rising: d.rising,
      airborne: d.airborne,
      faceUp: d.ragdolled && d.faceUp,
      scale: this.body.scale,
      headY: d.headY,
      lift: d.lift(this.y),
      pose: d.pose,
    };
  }
}

/**
 * the pack, its joints and its fight block (as the pack carries it, JSON text) from a set's own words (what
 * `decodeMotionSet` or the text gives)
 */
export function readFightSet(source: unknown, parse: (value: unknown) => FightPack): FightSet {
  const pack = parse(source);
  const joints = fightJointNamesOf(source as { takes: readonly { bones: Readonly<Record<string, unknown>> }[] });
  const set = source as { name?: unknown; fight?: unknown; strikes?: unknown; takes?: unknown } | null;
  const block = set !== null && typeof set.fight === 'object' && set.fight !== null ? set.fight : { strikes: set?.strikes ?? [] };
  // the takes' names and lengths too: a game that plays a window of a take by its seconds needs them
  const takes = Array.isArray(set?.takes)
    ? (set.takes as { name?: unknown; frames?: unknown; fps?: unknown }[]).flatMap((t) =>
        typeof t.name === 'string' ? [{ name: t.name, frames: typeof t.frames === 'number' ? t.frames : 0, fps: typeof t.fps === 'number' ? t.fps : 30 }] : [],
      )
    : [];
  return { name: pack.name, pack, joints, json: JSON.stringify({ ...block, takes }) };
}
