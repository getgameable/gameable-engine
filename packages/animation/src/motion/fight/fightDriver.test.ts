/**
 * The fight driver on the real pack and a studio skeleton: the idle base poses the body on its feet; a strike by the
 * pack's id lands its fist at the aim on its impact frame and goes back; a hit pushes the head and fades out; a fall
 * throws the body into the rag-doll, which comes to rest and reports it; a get-up chooses its take by how the body
 * lies and finishes on time.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { decodeMotionSet } from '../motionBinary';
import { Body, type BodyJson } from './fightBody';
import { clipsFromSet, setSharedClips } from './fightClips';
import { fightTouch } from './fightContact';
import { Driver, reactionTake, staggerBlows, strikeTiming, type FightFrame, type FightTargetLike } from './fightDriver';
import { parseFightPack, strikeOf, type FightPack } from './fightPack';

const json = JSON.parse(
  readFileSync(new URL('../../../test/fixtures/fight-body-rex.json', import.meta.url), 'utf8'),
) as BodyJson;
// The pack is served by the engine's site and is not in the public repository.
const packFile = new URL('../../../../../docs/public/sets/fight-v1.motion.bin', import.meta.url);
const hasPack = existsSync(packFile);
let pack: FightPack;
if (hasPack) {
  const set = decodeMotionSet(new Uint8Array(readFileSync(packFile)));
  pack = parseFightPack(set);
  setSharedClips(clipsFromSet(set));
}

function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function frame(over: Partial<FightFrame> = {}): FightFrame {
  return {
    base: { name: 'fight_idle_bounce', loop: true, fade: 10 },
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
    bounce: 0.7,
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
    ...over,
  };
}

/** the other driver as a strike's target: its joints, its body, where it stands now */
function targetOf(d: Driver, guardUp = false): FightTargetLike {
  return {
    world: d.world,
    body: d.body,
    guardUp,
    get x() {
      return d.x;
    },
    get depth() {
      return d.depth;
    },
  };
}

describe.skipIf(!hasPack)('the fight driver', () => {
  const body = new Body(json);
  const j = body.j;

  it('poses the idle base on its feet, the world joints where it stands', () => {
    const d = new Driver(body, pack, { random: seeded(1) });
    for (let i = 0; i < 30; i += 1) d.step(frame({ x: 1.5, depth: 0.5 }));
    const lf = d.world[j.LeftFoot],
      rf = d.world[j.RightFoot],
      head = d.world[j.Head];
    expect(Math.abs(lf.y)).toBeLessThan(0.12);
    expect(Math.abs(rf.y)).toBeLessThan(0.12);
    expect(head.y).toBeGreaterThan(1.4);
    expect(Math.abs(head.x - 1.5)).toBeLessThan(0.4);
    expect(Math.abs(head.z - 0.5)).toBeLessThan(0.4);
    expect(d.ragdolled).toBe(false);
  });

  it("a strike's fist reaches the aim on its impact frame and comes back", () => {
    const d = new Driver(body, pack, { random: seeded(2) });
    const jab = strikeOf(pack, 'jab');
    expect(jab).not.toBeNull();
    if (!jab) return;
    for (let i = 0; i < 10; i += 1) d.step(frame());
    const timing = strikeTiming(jab, 1);
    expect(timing.total).toBeGreaterThan(timing.activeEnd);
    const aim = { x: 0.75, y: 1.5, z: 0 };
    const hand = jab.limb[0] === 'l' ? j.LeftHand : j.RightHand;
    let nearest = Infinity;
    for (let f = 0; f <= timing.total; f += 1) {
      d.step(frame({ strike: { id: 'jab', frame: f, speed: 1, extra: 0, aim, aimWeight: 1 } }));
      const dist = Math.hypot(d.world[hand].x - aim.x, d.world[hand].y - aim.y, d.world[hand].z - aim.z);
      if (f >= timing.startup && f <= timing.activeEnd) nearest = Math.min(nearest, dist);
    }
    expect(nearest).toBeLessThan(0.2);
    for (let i = 0; i < 20; i += 1) d.step(frame());
    const back = d.world[hand];
    expect(Math.abs(back.x)).toBeLessThan(0.6);
  });

  it('aimed at the other body, a jab is pulled to its head only as the wind-up ends, and its strike meets the head on a hitting frame', () => {
    const a = new Driver(new Body(json), pack, { random: seeded(5) });
    const b = new Driver(new Body(json), pack, { random: seeded(6) });
    const fa = frame({ x: -0.45, facing: 1, target: targetOf(b), reach: 1.93, bulk: 1.15 });
    const fb = frame({ x: 0.45, facing: -1, mirrored: true, target: targetOf(a) });
    for (let i = 0; i < 20; i += 1) {
      a.step(fa);
      b.step(fb);
    }
    // facing each other, their hurt areas are built every step: the head first, then the trunk, the arms and the legs
    expect(b.hurt.length).toBeGreaterThan(8);
    expect(b.hurt[0].zone).toBe(0);
    expect(b.hurt[0].ay).toBeGreaterThan(1.3);
    const jab = strikeOf(pack, 'jab');
    expect(jab).not.toBeNull();
    if (!jab) return;
    const timing = strikeTiming(jab, 1);
    const hand = j.LeftHand;
    const headB = b.world[j.Head];
    const at = { x: 0, y: 0 };
    let contactAt = -1;
    let zone = -1;
    let reachAtStart = 0;
    let reachAtImpact = Infinity;
    for (let f = 0; f <= timing.total; f += 1) {
      fa.strike = { id: 'jab', frame: f, speed: 1, extra: 0, aim: null, aimWeight: 1 };
      a.step(fa);
      b.step(fb);
      const toHead = Math.hypot(a.world[hand].x - headB.x, a.world[hand].y - headB.y);
      if (f === 0) reachAtStart = toHead;
      if (f >= timing.startup && f < timing.activeEnd) reachAtImpact = Math.min(reachAtImpact, toHead);
      // the strike's areas exist only on the hitting frames
      if (f < timing.startup || f >= timing.activeEnd) expect(a.strike).toHaveLength(0);
      else expect(a.strike.length).toBeGreaterThan(0);
      if (contactAt < 0) {
        for (const s of a.strike) {
          for (const h of b.hurt) {
            if (fightTouch(s, h, at)) {
              contactAt = f;
              zone = h.zone;
              break;
            }
          }
          if (contactAt >= 0) break;
        }
      }
    }
    // the fist starts in the guard and is at the head on the hitting frames
    expect(reachAtStart).toBeGreaterThan(0.3);
    expect(reachAtImpact).toBeLessThan(0.2);
    expect(contactAt).toBeGreaterThanOrEqual(timing.startup);
    expect(contactAt).toBeLessThan(timing.activeEnd);
    expect(zone).toBe(0);
    expect(at.y).toBeGreaterThan(1.3);
    expect([1, -1]).toContain(b.nearLeg(a));
    fa.strike = null;
    a.step(fa);
    expect(a.strike).toHaveLength(0);
  });

  it('a hit pushes the head and the reaction fades out', () => {
    const d = new Driver(body, pack, { random: seeded(3) });
    for (let i = 0; i < 20; i += 1) d.step(frame());
    const headWas = d.world[j.Head].clone();
    d.hit({
      zone: 0,
      k: 0.8,
      side: 1,
      rising: false,
      leg: 1,
      dir: -1,
      turn: 0,
      reaction: { clip: reactionTake(0, 0.8, 'rh', true) ?? 'hit_head_left', amount: 0.9, frames: 24 },
      stagger: { side: 1, up: 0 },
      blocked: false,
      throws: false,
    });
    d.step(frame());
    d.step(frame());
    expect(d.world[j.Head].distanceTo(headWas)).toBeGreaterThan(0.02);
    expect(d.stagger.active).toBe(true);
    for (let i = 0; i < 120; i += 1) d.step(frame());
    expect(d.stagger.active).toBe(false);
    expect(d.world[j.Head].distanceTo(headWas)).toBeLessThan(0.08);
    expect(staggerBlows(1, 0.5, 1, 0, 0, 0, seeded(1))).toHaveLength(5);
  });

  it('a fall throws the body down, it comes to rest and says so, and a get-up stands it up', () => {
    const d = new Driver(body, pack, { random: seeded(4) });
    for (let i = 0; i < 10; i += 1) d.step(frame());
    d.fall({ x: 2.2, y: 2.6, z: 0 }, -3, 0);
    expect(d.ragdolled).toBe(true);
    let fellAt = -1;
    for (let i = 0; i < 400 && fellAt < 0; i += 1) {
      d.step(frame());
      if (d.fell) fellAt = i;
    }
    expect(fellAt).toBeGreaterThan(5);
    expect(d.down).toBe(true);
    expect(d.world[j.Head].y).toBeLessThan(0.7);
    expect(d.x).toBeGreaterThan(0.3);
    const rise = d.getUp();
    expect(rise).not.toBeNull();
    if (!rise) return;
    expect(['springup', 'kipup', 'getup_back', 'getup_stomach']).toContain(rise.clip);
    expect(d.rising).toBe(true);
    let risenAt = -1;
    for (let i = 0; i < rise.frames + 5 && risenAt < 0; i += 1) {
      d.step(frame({ facing: rise.facing, grounded: false }));
      if (d.risen) risenAt = i;
    }
    expect(risenAt).toBe(rise.frames - 1);
    expect(d.rising).toBe(false);
    for (let i = 0; i < 20; i += 1) d.step(frame({ facing: rise.facing, x: d.x, depth: d.depth }));
    expect(d.world[j.Head].y).toBeGreaterThan(1.3);
    expect(d.getUp()).toBeNull();
  });
});
