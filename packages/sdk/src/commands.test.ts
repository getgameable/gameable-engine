import { describe, expect, it } from 'vitest';

import { CommandBuffer, TAG_ORDINAL, commandPoolSize } from './commands';
import type {
  AddBodyCmd,
  ApplyImpulseCmd,
  Command,
  CommandTag,
  CutsceneCmd,
  DoCharacterActionCmd,
  FaceCharacterCmd,
  HitCharacterCmd,
  SetCharacterMotionCmd,
  WalkCharacterToCmd,
  LookAtCmd,
  SetBodyVelocityCmd,
  SetClipWeightsCmd,
  SetExpressionCmd,
  SetMaterialParamCmd,
  SpawnCmd,
  EjectCharacterCmd,
  RideCmd,
  SeatedMoveCmd,
} from './types';

/**
 * Every tag in the WIT `command` variant.
 *
 * Kept in step with `packages/wasm-host/src/apply.test.ts`, which pins the
 * same list from the host side: if the variant grows a case, both lists fail.
 */
const EVERY_TAG: CommandTag[] = [
  'spawn',
  'despawn',
  'set-asset',
  'set-parent',
  'set-anim',
  'set-material-param',
  'add-joint',
  'remove-joint',
  'set-joint-motor',
  'add-body',
  'remove-body',
  'set-body-transform',
  'set-body-velocity',
  'apply-impulse',
  'set-body-enabled',
  'move-character',
  'spawn-character',
  'set-character-state',
  'set-clip-weights',
  'set-expression',
  'look-at',
  'say',
  'play-sound',
  'stop-sound',
  'set-listener',
  'load-asset',
  'set-pointer-lock',
  'set-time-scale',
  'conversation',
  'hit-character',
  'recover-character',
  'cutscene',
  'thing',
  'set-character-motion',
  'walk-character-to',
  'stop-character-walk',
  'do-character-action',
  'cancel-character-action',
  'seated-move',
  'stop-seated-move',
  'seated-target',
  'eject-character',
  'ride',
  'machine',
  'face-character',
  'send',
  'set-player-camera',
  'set-player-hud',
  'save-player-data',
  'save-game-data',
  'exchange',
  'set-player-entity',
  'playtest',
  'play-music',
  'stop-music',
  'set-music-layer',
  'play-sound-on-beat',
  'set-bus-fx',
  'set-sound-occlusion',
  'effect',
  'set-post',
  'fight-state',
  'fight-hit',
  'fight-fall',
  'fight-get-up',
  'fight-camera',
  'add-vehicle',
  'set-vehicle-input',
  'reset-vehicle',
  'remove-vehicle',
  'pause-push',
  'pause-pop',
  'set-spot-light',
];

/** Default layers, enough to build an `add-body`. */
const LAYER = { defaultLayer: true };

/**
 * The payload of the one command in the list with a tag.
 *
 * @param list The frame list.
 * @param tag The tag to find.
 * @returns The payload.
 */
function only(list: readonly Command[], tag: CommandTag): unknown {
  const found = list.filter((c) => c.tag === tag);
  expect(found).toHaveLength(1);
  return found[0].val;
}

describe('the tag ordinal table', () => {
  it('covers every tag in the WIT variant exactly once', () => {
    expect(Object.keys(TAG_ORDINAL).sort()).toEqual([...EVERY_TAG].sort());
  });

  it('is a dense 0..n-1 index, which is what makes the pools an array', () => {
    const ordinals = EVERY_TAG.map((tag) => TAG_ORDINAL[tag]).sort((a, b) => a - b);
    expect(ordinals).toEqual(EVERY_TAG.map((_, i) => i));
  });
});

describe('pooling', () => {
  it('keeps ride and pause commands in separate pools across frames', () => {
    const buf = new CommandBuffer();
    buf.ride(2, 5, null, null, true);
    expect(buf.list[0].tag).toBe('ride');

    buf.reset();
    buf.pausePush('menu');
    expect(buf.list).toEqual([{ tag: 'pause-push', val: 'menu' }]);
  });

  it('hands the same slot back after reset, and a new one within a frame', () => {
    const buf = new CommandBuffer();
    buf.despawn(1);
    buf.despawn(2);
    const first = buf.list[0];
    const second = buf.list[1];
    expect(first).not.toBe(second);
    expect(first.val).toBe(1);
    expect(second.val).toBe(2);

    buf.reset();
    buf.despawn(7);
    expect(buf.list).toHaveLength(1);
    expect(buf.list[0]).toBe(first);
    expect(buf.list[0].val).toBe(7);
  });

  it('stops growing the pool once the shape of a frame settles', () => {
    const buf = new CommandBuffer();
    for (let frame = 0; frame < 3; frame += 1) {
      buf.reset();
      buf.despawn(1);
      buf.setBodyEnabled(2, true);
    }
    const settled = commandPoolSize();
    for (let frame = 0; frame < 100; frame += 1) {
      buf.reset();
      buf.despawn(1);
      buf.setBodyEnabled(2, true);
    }
    expect(commandPoolSize()).toBe(settled);
  });

  it('never shares a pooled object between two buffers', () => {
    const a = new CommandBuffer();
    const b = new CommandBuffer();
    a.spawn(1, 5, 1, 2, 3, 0, 0, 0, 1, 1, 1, 1, 'a');
    b.spawn(2, 6, 9, 9, 9, 0, 0, 0, 1, 1, 1, 1, 'b');

    expect(a.list[0]).not.toBe(b.list[0]);
    const pa = only(a.list, 'spawn') as SpawnCmd;
    const pb = only(b.list, 'spawn') as SpawnCmd;
    expect(pa).not.toBe(pb);
    expect(pa.position).not.toBe(pb.position);
    expect(pa.entity).toBe(1);
    expect(pa.position.x).toBe(1);
    expect(pb.entity).toBe(2);
    expect(pb.position.x).toBe(9);
  });

  it('gives two commands of the same tag in one frame their own vectors', () => {
    const buf = new CommandBuffer();
    buf.lookAt(1, { x: 1, y: 0, z: 0 }, 1);
    buf.lookAt(2, { x: 0, y: 0, z: 9 }, 1);
    const first = buf.list[0].val as LookAtCmd;
    const second = buf.list[1].val as LookAtCmd;
    expect(first.target).not.toBe(second.target);
    expect(first.target?.x).toBe(1);
    expect(second.target?.z).toBe(9);
  });
});

describe('re-initialising a reused slot', () => {
  it('shapes a cutscene command and restores its defaults on reuse', () => {
    const buf = new CommandBuffer();
    buf.cutscene('play', 3, 250, 0, false, false);
    const play = only(buf.list, 'cutscene') as CutsceneCmd;
    expect(play).toEqual({
      action: 'play',
      asset: 3,
      fadeInMs: 250,
      fadeOutMs: 0,
      skippable: false,
      pause: false,
    });

    buf.reset();
    buf.cutscene('skip', 0);
    const skip = only(buf.list, 'cutscene') as CutsceneCmd;
    expect(skip).toEqual({
      action: 'skip',
      asset: 0,
      fadeInMs: 400,
      fadeOutMs: 400,
      skippable: true,
      pause: true,
    });
  });

  it('clears set-body-velocity.angular when the next call omits it', () => {
    const buf = new CommandBuffer();
    buf.setBodyVelocity(1, 1, 2, 3, 0.5, 0, 0);
    const withAngular = only(buf.list, 'set-body-velocity') as SetBodyVelocityCmd;
    expect(withAngular.angular?.x).toBe(0.5);

    buf.reset();
    buf.setBodyVelocity(1, 4, 5, 6);
    const without = only(buf.list, 'set-body-velocity') as SetBodyVelocityCmd;
    expect(without.angular).toBeUndefined();
    expect(without.linear?.x).toBe(4);
  });

  it('clears apply-impulse.atPoint when the next call omits it', () => {
    const buf = new CommandBuffer();
    buf.applyImpulse(1, 0, 1, 0, 2, 3, 4);
    expect((only(buf.list, 'apply-impulse') as ApplyImpulseCmd).atPoint?.y).toBe(3);

    buf.reset();
    buf.applyImpulse(1, 0, 1, 0);
    expect((only(buf.list, 'apply-impulse') as ApplyImpulseCmd).atPoint).toBeUndefined();
  });

  it('clears look-at.target when the look-at is released', () => {
    const buf = new CommandBuffer();
    buf.lookAt(3, { x: 1, y: 1, z: 1 }, 1);
    expect((only(buf.list, 'look-at') as LookAtCmd).target?.x).toBe(1);

    buf.reset();
    buf.lookAt(3, null, 0.5);
    const released = only(buf.list, 'look-at') as LookAtCmd;
    expect(released.target).toBeUndefined();
    expect(released.weight).toBe(0.5);
  });

  it('a hit carries its point, its direction and its strength, and a push stays pooled', () => {
    const buf = new CommandBuffer();
    buf.hitCharacter(5, { x: 1, y: 2, z: 3 }, { x: 0, y: 0, z: -1 }, 'big');
    const big = only(buf.list, 'hit-character') as HitCharacterCmd;
    expect(big.entity).toBe(5);
    expect(big.at.y).toBe(2);
    expect(big.direction.z).toBe(-1);
    expect(big.strength).toEqual({ tag: 'big' });

    buf.reset();
    buf.hitCharacter(5, { x: 1, y: 2, z: 3 }, null, 40);
    const push = only(buf.list, 'hit-character') as HitCharacterCmd;
    expect(push.direction).toEqual({ x: 0, y: 0, z: 0 });
    expect(push.strength).toEqual({ tag: 'push', val: 40 });
    const record = push.strength;

    buf.reset();
    buf.hitCharacter(5, { x: 1, y: 2, z: 3 }, null, 90);
    const again = only(buf.list, 'hit-character') as HitCharacterCmd;
    expect(again.strength).toBe(record);
    expect(again.strength).toEqual({ tag: 'push', val: 90 });

    buf.reset();
    buf.recoverCharacter(5);
    expect(only(buf.list, 'recover-character')).toBe(5);
  });

  it('says how the movement system moves a character, what is left out staying as it is', () => {
    const buf = new CommandBuffer();
    buf.setCharacterMotion(5, true, 'shared', false, 0.9, -1);
    const first = only(buf.list, 'set-character-motion') as SetCharacterMotionCmd;
    expect(first).toEqual({
      entity: 5,
      on: true,
      set: 'shared',
      carry: false,
      responsiveness: Math.fround(0.9),
      naturalness: -1,
    });
    buf.reset();
    buf.setCharacterMotion(5, false, undefined, true, -1, -1);
    const off = only(buf.list, 'set-character-motion') as SetCharacterMotionCmd;
    // the same pooled record, the set of the frame before gone
    expect(off).toBe(first);
    expect(off.on).toBe(false);
    expect(off.set).toBeUndefined();
    // which kind of stop it makes from a run: carried when said, absent when not
    expect(off.stop).toBeUndefined();
    buf.reset();
    buf.setCharacterMotion(5, true, undefined, true, -1, -1, 'hard');
    expect((only(buf.list, 'set-character-motion') as SetCharacterMotionCmd).stop).toBe('hard');
    buf.reset();
    buf.setCharacterMotion(5, true, undefined, true, -1, -1, 'gradual');
    expect((only(buf.list, 'set-character-motion') as SetCharacterMotionCmd).stop).toBe('gradual');
    // (the same pooled record: the kind of the frame before is gone, so the host keeps what it has)
    buf.reset();
    buf.setCharacterMotion(5, true, undefined, true, -1, -1);
    expect((only(buf.list, 'set-character-motion') as SetCharacterMotionCmd).stop).toBeUndefined();
  });

  it('walks a character to a spot, with or without a facing, and gives the walk up', () => {
    const buf = new CommandBuffer();
    buf.walkCharacterTo(5, { x: 1, y: 0, z: -2 }, Math.PI, 1.2);
    const walk = only(buf.list, 'walk-character-to') as WalkCharacterToCmd;
    expect(walk.target).toEqual({ x: 1, y: 0, z: -2 });
    expect(walk.facing).toBeCloseTo(Math.PI, 5);
    expect(walk.pace).toBeCloseTo(1.2, 5);
    buf.reset();
    buf.walkCharacterTo(5, { x: 1, y: 0, z: -2 }, undefined, 0);
    expect((only(buf.list, 'walk-character-to') as WalkCharacterToCmd).facing).toBeUndefined();
    expect((only(buf.list, 'walk-character-to') as WalkCharacterToCmd).quick).toBe(false);
    buf.reset();
    buf.walkCharacterTo(5, { x: 1, y: 0, z: -2 }, undefined, 0, true);
    expect((only(buf.list, 'walk-character-to') as WalkCharacterToCmd).quick).toBe(true);
    // which kind of stop this one walk ends with: absent unless said (the character's own)
    expect((only(buf.list, 'walk-character-to') as WalkCharacterToCmd).stop).toBeUndefined();
    buf.reset();
    buf.walkCharacterTo(5, { x: 1, y: 0, z: -2 }, undefined, 3.4, false, 'hard');
    expect((only(buf.list, 'walk-character-to') as WalkCharacterToCmd).stop).toBe('hard');
    expect((only(buf.list, 'walk-character-to') as WalkCharacterToCmd).quick).toBe(false);
    buf.reset();
    buf.walkCharacterTo(5, { x: 1, y: 0, z: -2 }, undefined, 3.4, true, 'gradual');
    expect((only(buf.list, 'walk-character-to') as WalkCharacterToCmd).stop).toBe('gradual');
    // (the same pooled record: the kind of the walk before is gone)
    buf.reset();
    buf.walkCharacterTo(5, { x: 1, y: 0, z: -2 }, undefined, 3.4);
    expect((only(buf.list, 'walk-character-to') as WalkCharacterToCmd).stop).toBeUndefined();
    // how it is begun: absent unless said (as the character's takes have the body)
    expect((only(buf.list, 'walk-character-to') as WalkCharacterToCmd).start).toBeUndefined();
    buf.reset();
    buf.walkCharacterTo(5, { x: 1, y: 0, z: -2 }, undefined, 3.4, false, undefined, 'moving');
    expect((only(buf.list, 'walk-character-to') as WalkCharacterToCmd).start).toBe('moving');
    expect((only(buf.list, 'walk-character-to') as WalkCharacterToCmd).stop).toBeUndefined();
    // (the same pooled record: the start of the walk before is gone)
    buf.reset();
    buf.walkCharacterTo(5, { x: 1, y: 0, z: -2 }, undefined, 3.4, false, 'hard');
    expect((only(buf.list, 'walk-character-to') as WalkCharacterToCmd).start).toBeUndefined();
    buf.reset();
    buf.faceCharacter(5, Math.PI / 2, true);
    const face = only(buf.list, 'face-character') as FaceCharacterCmd;
    expect(face.entity).toBe(5);
    expect(face.facing).toBeCloseTo(Math.PI / 2, 5);
    expect(face.quick).toBe(true);
    buf.reset();
    buf.stopCharacterWalk(5);
    expect(only(buf.list, 'stop-character-walk')).toBe(5);
  });

  it('asks for an action, its object pooled with its slot, and takes it back', () => {
    const buf = new CommandBuffer();
    const bar = {
      id: 9,
      position: { x: 0, y: 0, z: 4 },
      yaw: 0,
      height: 0.6,
      width: 1.2,
      depth: 0.05,
    };
    buf.doCharacterAction(5, 'hurdle', bar, false);
    const first = only(buf.list, 'do-character-action') as DoCharacterActionCmd;
    expect(first.action).toBe('hurdle');
    expect(first.object?.id).toBe(9);
    expect(first.object?.position.z).toBe(4);
    expect(first.object?.height).toBeCloseTo(0.6, 5);
    const record = first.object;
    buf.reset();
    buf.doCharacterAction(5, 'jump', null, true);
    const second = only(buf.list, 'do-character-action') as DoCharacterActionCmd;
    expect(second.object).toBeUndefined();
    expect(second.plain).toBe(true);
    buf.reset();
    buf.doCharacterAction(5, 'hurdle', { ...bar, id: 11 }, false);
    const third = only(buf.list, 'do-character-action') as DoCharacterActionCmd;
    expect(third.object).toBe(record);
    expect(third.object?.id).toBe(11);
    buf.reset();
    buf.cancelCharacterAction(5);
    expect(only(buf.list, 'cancel-character-action')).toBe(5);
  });

  it('clears spawn.name when the next spawn has none', () => {
    const buf = new CommandBuffer();
    buf.spawn(1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 'hero');
    expect((only(buf.list, 'spawn') as SpawnCmd).name).toBe('hero');

    buf.reset();
    buf.spawn(2, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1);
    const anonymous = only(buf.list, 'spawn') as SpawnCmd;
    expect(anonymous.name).toBeUndefined();
    expect(anonymous.asset).toBeUndefined();
  });

  it('restores the add-body defaults a caller overwrote', () => {
    const buf = new CommandBuffer();
    const tuned = buf.addBody(1, 1, 'dynamic', 'box', 1, 1, 1, 0, 0, 0, 1, LAYER, LAYER, {});
    tuned.friction = 0.9;
    tuned.restitution = 0.7;
    tuned.rotation.w = 0;
    tuned.rotation.x = 1;

    buf.reset();
    const fresh = buf.addBody(2, 2, 'dynamic', 'box', 1, 1, 1, 0, 0, 0, 1, LAYER, LAYER, {});
    expect(fresh.friction).toBe(Math.fround(0.5));
    expect(fresh.restitution).toBe(0);
    expect(fresh.linearDamping).toBe(Math.fround(0.05));
    expect(fresh.rotation).toEqual({ x: 0, y: 0, z: 0, w: 1 });
  });
});

describe('f32 rounding', () => {
  it('rounds a set-material-param scalar and colour', () => {
    const buf = new CommandBuffer();
    buf.setMaterialParam(1, 'glow', { tag: 'scalar', val: 0.1 });
    const scalar = (only(buf.list, 'set-material-param') as SetMaterialParamCmd).value;
    expect(scalar.tag).toBe('scalar');
    expect(scalar.val).toBe(Math.fround(0.1));

    buf.reset();
    buf.setMaterialParam(1, 'tint', { tag: 'color', val: { r: 0.1, g: 0.2, b: 0.3, a: 0.7 } });
    const colour = (only(buf.list, 'set-material-param') as SetMaterialParamCmd).value;
    expect(colour.tag).toBe('color');
    expect(colour.val).toEqual({
      r: Math.fround(0.1),
      g: Math.fround(0.2),
      b: Math.fround(0.3),
      a: Math.fround(0.7),
    });
  });

  it('copies a set-material-param value instead of retaining the caller’s', () => {
    const buf = new CommandBuffer();
    const mine = { x: 0.1, y: 0.2, z: 0.3 };
    buf.setMaterialParam(1, 'offset', { tag: 'vector', val: mine });
    const held = (only(buf.list, 'set-material-param') as SetMaterialParamCmd).value;
    expect(held.val).not.toBe(mine);
    mine.x = 99;
    expect((held.val as { x: number }).x).toBe(Math.fround(0.1));
  });

  it('rounds set-clip-weights into pooled storage the host can keep', () => {
    const buf = new CommandBuffer();
    const mine = [0.1, 0.2, 0.7];
    buf.setClipWeights(1, ['idle', 'walk', 'run'], mine, 0.3);
    const cmd = only(buf.list, 'set-clip-weights') as SetClipWeightsCmd;
    expect(cmd.weights).toBeInstanceOf(Float32Array);
    expect(cmd.weights).not.toBe(mine);
    expect([...(cmd.weights as Float32Array)]).toEqual([
      Math.fround(0.1),
      Math.fround(0.2),
      Math.fround(0.7),
    ]);
    expect(cmd.timeScale).toBe(Math.fround(0.3));

    const storage = cmd.weights;
    buf.reset();
    buf.setClipWeights(1, ['idle', 'walk', 'run'], [0.5, 0.25, 0.25], 1);
    // Same length, same slot: the array is reused, not reallocated.
    expect((only(buf.list, 'set-clip-weights') as SetClipWeightsCmd).weights).toBe(storage);
  });

  it('rounds set-expression weights and resizes when the space changes', () => {
    const buf = new CommandBuffer();
    buf.setExpression(1, 'arkit52', [0.1, 0.9]);
    const first = only(buf.list, 'set-expression') as SetExpressionCmd;
    expect([...(first.weights as Float32Array)]).toEqual([Math.fround(0.1), Math.fround(0.9)]);

    buf.reset();
    buf.setExpression(1, 'gnm68', [0.3, 0.3, 0.3]);
    const second = only(buf.list, 'set-expression') as SetExpressionCmd;
    expect(second.weights).toHaveLength(3);
    expect(second.space).toBe('gnm68');
  });

  it('rounds the add-body lanes', () => {
    const buf = new CommandBuffer();
    const cmd = buf.addBody(1, 1, 'dynamic', 'sphere', 0.1, 0, 0, 0.3, 0, 0, 0.7, LAYER, LAYER, {});
    const payload: AddBodyCmd = cmd;
    expect(payload.shape.halfExtents.x).toBe(Math.fround(0.1));
    expect(payload.position.x).toBe(Math.fround(0.3));
    expect(payload.mass).toBe(Math.fround(0.7));
  });
});

it('pools all joint commands including optional vectors, springs and six axes', () => {
  const buffer = new CommandBuffer();
  const args = {
    joint: 4,
    kind: 'six-dof' as const,
    bodyA: 2,
    bodyB: undefined,
    anchor: { x: 1, y: 2, z: 3 },
    anchorB: { x: 4, y: 5, z: 6 },
    axis: { x: 0, y: 1, z: 0 },
    limitMin: 1,
    limitMax: 0,
    spring: { frequency: 2, damping: 1 },
    maxFriction: 3,
    axes: Array.from({ length: 6 }, () => ({ mode: 'limited' as const, min: -90, max: 90 })),
  };
  buffer.addJoint(args);
  buffer.removeJoint(4);
  buffer.setJointMotor(4, 0, 'velocity', 2, 10);
  const slots = [...buffer.list];
  const count = commandPoolSize();
  expect((buffer.list[0].val as import('./types').AddJointCmd).axes[3].max).toBe(90);
  const payload = buffer.list[0].val as import('./types').AddJointCmd;
  const spring = payload.spring;
  const anchorB = payload.anchorB;
  for (let i = 0; i < 20; i += 1) {
    buffer.reset();
    buffer.addJoint(args);
    buffer.removeJoint(4);
    buffer.setJointMotor(4, 0, 'off', 0, 0);
    expect(buffer.list[0]).toBe(slots[0]);
    expect(buffer.list[1]).toBe(slots[1]);
    expect(buffer.list[2]).toBe(slots[2]);
  }
  expect(commandPoolSize()).toBe(count);
  buffer.reset();
  buffer.addJoint({ ...args, anchorB: undefined, spring: undefined, axes: [] });
  expect(payload.anchorB).toBeUndefined();
  expect(payload.spring).toBeUndefined();
  expect(payload.axes).toHaveLength(0);
  buffer.reset();
  buffer.addJoint(args);
  expect(payload.anchorB).toBe(anchorB);
  expect(payload.spring).toBe(spring);
});

describe('vfx commands', () => {
  it('pins the appended command pool ordinals', () => {
    expect(TAG_ORDINAL.effect).toBe(53);
    expect(TAG_ORDINAL['set-post']).toBe(54);
  });

  it('copies effect fields and rounds every float to f32', () => {
    const buf = new CommandBuffer();
    const tint = { x: 0.1, y: 0.2, z: 0.3 };
    buf.effect('play', 7, 'magic', 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 8, 0.7, 0.8, tint);
    const c = buf.list[0];
    expect(c.tag).toBe('effect');
    if (c.tag !== 'effect') throw new Error('effect missing');
    expect(c.val).toEqual({
      action: 'play',
      effect: 7,
      preset: 'magic',
      entity: 8,
      position: { x: Math.fround(0.1), y: Math.fround(0.2), z: Math.fround(0.3) },
      direction: { x: Math.fround(0.4), y: Math.fround(0.5), z: Math.fround(0.6) },
      scale: Math.fround(0.7),
      intensity: Math.fround(0.8),
      tint: { x: Math.fround(0.1), y: Math.fround(0.2), z: Math.fround(0.3) },
    });
    tint.x = 9;
    expect(c.val.tint?.x).toBe(Math.fround(0.1));
    buf.reset();
    buf.effect('stop', 7, '', 0, 0, 0, 0, 0, 0, undefined, 1, 1, undefined);
    expect(buf.list[0]).toBe(c);
    expect(c.val.entity).toBeUndefined();
    expect(c.val.tint).toBeUndefined();
  });

  it('copies all post fields and clears omitted options on reuse', () => {
    const buf = new CommandBuffer();
    const tint = { x: 0.1, y: 0.2, z: 0.3 };
    buf.setPost({
      reset: true,
      bloom: 0.1,
      bloomThreshold: 0.2,
      bloomRadius: 0.3,
      exposure: 0.4,
      toneMapping: 'agx',
      contrast: 0.5,
      saturation: 0.6,
      tint,
      vignette: 0.7,
      fogColor: tint,
      fogDensity: 0.8,
    });
    const c = buf.list[0];
    if (c.tag !== 'set-post') throw new Error('post missing');
    expect(c.val).toEqual({
      reset: true,
      bloom: Math.fround(0.1),
      bloomThreshold: Math.fround(0.2),
      bloomRadius: Math.fround(0.3),
      exposure: Math.fround(0.4),
      toneMapping: 'agx',
      contrast: Math.fround(0.5),
      saturation: Math.fround(0.6),
      vignette: Math.fround(0.7),
      fogDensity: Math.fround(0.8),
      tint: { x: Math.fround(0.1), y: Math.fround(0.2), z: Math.fround(0.3) },
      fogColor: { x: Math.fround(0.1), y: Math.fround(0.2), z: Math.fround(0.3) },
    });
    expect(c.val.tint).not.toBe(tint);
    expect(c.val.fogColor).not.toBe(tint);
    buf.reset();
    buf.setPost({});
    expect(buf.list[0]).toBe(c);
    expect(c.val.reset).toBe(false);
    for (const key of Object.keys(c.val)) {
      if (key !== 'reset') expect(c.val[key as keyof typeof c.val]).toBeUndefined();
    }
  });

  it('reuses payloads and optional vectors across present/absent transitions', () => {
    const buf = new CommandBuffer();
    const tint = { x: 1, y: 2, z: 3 };
    const settings = { tint, fogColor: tint };
    buf.effect('play', 1, 'fire', 0, 0, 0, 0, 1, 0, 2, 1, 1, tint);
    buf.setPost(settings);
    const effect = buf.list[0];
    const post = buf.list[1];
    if (effect.tag !== 'effect' || post.tag !== 'set-post') throw new Error('missing vfx');
    const position = effect.val.position;
    const direction = effect.val.direction;
    const effectTint = effect.val.tint;
    const postTint = post.val.tint;
    const fogColor = post.val.fogColor;
    for (let i = 0; i < 100; i += 1) {
      buf.reset();
      buf.effect('move', 1, '', 1, 2, 3, 0, 0, 0, undefined, 1, 1, undefined);
      buf.setPost({});
      buf.reset();
      buf.effect('play', 1, 'fire', 0, 0, 0, 0, 1, 0, 2, 1, 1, tint);
      buf.setPost(settings);
      expect(buf.list[0]).toBe(effect);
      expect(buf.list[1]).toBe(post);
      expect(effect.val.position).toBe(position);
      expect(effect.val.direction).toBe(direction);
      expect(effect.val.tint).toBe(effectTint);
      expect(post.val.tint).toBe(postTint);
      expect(post.val.fogColor).toBe(fogColor);
    }
  });
});

/** Narrow node globals, since the SDK does not include node types. */
const vfxNodeEnv = globalThis as unknown as {
  gc?: () => void;
  process?: { memoryUsage: () => { heapUsed: number } };
};

/** @returns Current heap usage after GC when exposed by the runner. */
function vfxHeapUsed(): number {
  vfxNodeEnv.gc?.();
  return vfxNodeEnv.process?.memoryUsage().heapUsed ?? 0;
}

it('effect and post allocate no steady-state payloads or temporary vectors', () => {
  const buf = new CommandBuffer();
  const tint = { x: 1, y: 2, z: 3 };
  const settings = { tint, fogColor: tint, bloom: 0.5 };
  for (let i = 0; i < 20_000; i += 1) {
    buf.reset();
    buf.effect('play', 1, 'fire', 1, 2, 3, 0, 1, 0, 5, 1, 1, tint);
    buf.setPost(settings);
  }
  const growth: number[] = [];
  for (let w = 0; w < 5; w += 1) {
    const before = vfxHeapUsed();
    for (let i = 0; i < 20_000; i += 1) {
      buf.reset();
      buf.effect('play', 1, 'fire', 1, 2, 3, 0, 1, 0, 5, 1, 1, tint);
      buf.setPost(settings);
    }
    growth.push(vfxHeapUsed() - before);
  }
  growth.sort((a, b) => a - b);
  expect(growth[2]).toBeLessThan(100_000);
});

it('clears a pooled character facing when the next state omits it', () => {
  const buf = new CommandBuffer();
  buf.setCharacterState(1, 'walk', 0, 0, -2, true, Math.PI / 2);
  const first = buf.list[0];
  expect(first.tag).toBe('set-character-state');
  if (first.tag === 'set-character-state') expect(first.val.facing).toBeCloseTo(Math.PI / 2);
  buf.reset();
  buf.setCharacterState(1, 'walk', 0, 0, -2, true);
  const next = buf.list[0];
  if (next.tag === 'set-character-state') expect(next.val.facing).toBeUndefined();
});

it('a move from the seat, its target, a throw off the seat and a ride with the seat options carry their words and points, pooled', () => {
  const buf = new CommandBuffer();
  buf.seatedMove(5, 'kick', 'right', 1.5, 'follow', false, { x: 1, y: 2, z: 3 });
  const kick = only(buf.list, 'seated-move') as SeatedMoveCmd;
  expect(kick.entity).toBe(5);
  expect(kick.move).toBe('kick');
  expect(kick.side).toBe('right');
  expect(kick.rate).toBeCloseTo(1.5);
  expect(kick.hands).toBe('follow');
  expect(kick.target).toEqual({ x: 1, y: 2, z: 3 });
  const point = kick.target;
  buf.reset();
  buf.seatedMove(5, 'punch', 'either', 0, 'performed', true, null);
  const punch = only(buf.list, 'seated-move') as SeatedMoveCmd;
  expect(punch.target).toBeUndefined();
  expect(punch.hold).toBe(true);
  buf.reset();
  buf.seatedMove(5, 'kick', 'left', 0, 'performed', false, { x: 4, y: 5, z: 6 });
  const again = only(buf.list, 'seated-move') as SeatedMoveCmd;
  expect(again.target).toBe(point);
  expect(again.target).toEqual({ x: 4, y: 5, z: 6 });
  buf.reset();
  buf.stopSeatedMove(5);
  expect(only(buf.list, 'stop-seated-move')).toBe(5);
  buf.reset();
  buf.seatedTarget(5, { x: 7, y: 8, z: 9 });
  expect(only(buf.list, 'seated-target')).toEqual({ entity: 5, target: { x: 7, y: 8, z: 9 } });
  buf.reset();
  buf.ejectCharacter(5, { x: 0, y: 0.5, z: 22 }, { x: 0, y: 0.4, z: 0 }, { x: 0, y: 0.6, z: 0 });
  const eject = only(buf.list, 'eject-character') as EjectCharacterCmd;
  expect(eject.linear.z).toBeCloseTo(22);
  expect(eject.angular.y).toBeCloseTo(0.4);
  expect(eject.centre?.y).toBeCloseTo(0.6);
  buf.reset();
  buf.ejectCharacter(5, { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 0 }, null);
  expect((only(buf.list, 'eject-character') as EjectCharacterCmd).centre).toBeUndefined();
  buf.reset();
  buf.ride(2, 5, { x: 0, y: 0.02, z: -0.08 }, null, true);
  const ride = only(buf.list, 'ride') as RideCmd;
  expect(ride).toMatchObject({ thing: 2, entity: 5, fitKnees: true });
  expect(ride.seatShift?.y).toBeCloseTo(0.02);
  expect(ride.seatShift?.z).toBeCloseTo(-0.08);
  expect(ride.footRest).toBeUndefined();
  expect(TAG_ORDINAL['ride']).toBeGreaterThan(TAG_ORDINAL['seated-move']);
});
