import { Bone, Group, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  createLifeLayer,
  SOMA_LIFE_JOINTS,
  type LifeLayer,
  type LifeUpdateContext,
} from './lifeLayer';
import { readLifeSetting } from './lifeSetting';

const DT = 1 / 60;

/**
 * A small SOMA-shaped rig at rest: the trunk, the neck and the head with two eyes, both
 * collar bones and arms, both legs with a thigh, a shin and a foot. Every rotation identity,
 * the hips a metre up, the ankles at 0.10 m.
 *
 * @returns The rig root and its bones by name.
 */
function rig(): { root: Group; bone: (name: string) => Bone } {
  const root = new Group();
  const bones = new Map<string, Bone>();
  const add = (name: string, parent: Object3D, x: number, y: number, z: number): Bone => {
    const b = new Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    bones.set(name, b);
    return b;
  };
  const rootBone = add('Root', root, 0, 0, 0);
  const hips = add('Hips', rootBone, 0, 1, 0);
  const spine1 = add('Spine1', hips, 0, 0.05, 0);
  const spine2 = add('Spine2', spine1, 0, 0.07, 0);
  const chest = add('Chest', spine2, 0, 0.2, 0);
  const neck1 = add('Neck1', chest, 0, 0.15, 0);
  const neck2 = add('Neck2', neck1, 0, 0.06, 0);
  const head = add('Head', neck2, 0, 0.05, 0);
  add('HeadEnd', head, 0, 0.17, 0);
  add('LeftEye', head, 0.03, 0.06, 0.1);
  add('RightEye', head, -0.03, 0.06, 0.1);
  for (const [side, s] of [
    ['Left', 1],
    ['Right', -1],
  ] as const) {
    const shoulder = add(`${side}Shoulder`, chest, s * 0.05, -0.03, 0);
    const arm = add(`${side}Arm`, shoulder, s * 0.1, 0, 0);
    add(`${side}ForeArm`, arm, s * 0.25, 0, 0);
    const leg = add(`${side}Leg`, hips, s * 0.1, -0.08, 0);
    const shin = add(`${side}Shin`, leg, 0, -0.4, 0);
    add(`${side}Foot`, shin, 0, -0.42, 0);
  }
  return { root, bone: (name) => bones.get(name) as Bone };
}

/**
 * A life on the rig, with a frame context whose idle has the body.
 *
 * @param life The package's `life`, or undefined for the default.
 * @param holds Held joints.
 * @returns The rig, the layer and a `frame` that updates it once.
 */
function harness(
  life?: unknown,
  holds?: readonly string[],
): {
  root: Group;
  bone: (name: string) => Bone;
  layer: LifeLayer;
  context: LifeUpdateContext;
  frame: () => void;
} {
  const r = rig();
  const layer = createLifeLayer({
    root: r.root,
    joints: SOMA_LIFE_JOINTS,
    setting: readLifeSetting(life),
    holds,
    seed: 5,
  });
  const context: LifeUpdateContext = {
    dt: DT,
    lookAt: null,
    camera: null,
    baseWeights: new Map([['idle', 1]]),
    gaze: new Float32Array(4),
    walking: false,
  };
  return {
    ...r,
    layer,
    context,
    frame: () => {
      layer.update(context);
    },
  };
}

const worldY = (b: Object3D): number => b.getWorldPosition(new Vector3()).y;

describe('createLifeLayer: standing on planted feet', () => {
  it('keeps the hips at the rest height within 1 cm, the feet where the rest puts them within 1 cm, the sway under 2 cm, over 20 s, and moves', () => {
    const h = harness();
    let hipsFromRest = 0;
    let feetFromRest = 0;
    let slip = 0;
    let sway = 0;
    let moved = 0;
    for (let f = 0; f < 20 * 60; f++) {
      h.frame();
      const m = h.layer.measures;
      hipsFromRest = Math.max(hipsFromRest, Math.abs(m.hipsY - 1));
      feetFromRest = Math.max(
        feetFromRest,
        Math.abs(m.leftFootY - 0.1),
        Math.abs(m.rightFootY - 0.1),
      );
      slip = Math.max(slip, m.footSlip);
      sway = Math.max(sway, Math.hypot(m.hipsX, m.hipsZ));
      moved = Math.max(moved, Math.abs(m.hipsX));
    }
    expect(hipsFromRest).toBeLessThan(0.01);
    expect(feetFromRest).toBeLessThan(0.01);
    expect(slip).toBeLessThan(0.01);
    expect(sway).toBeLessThan(0.02);
    // Alive: the weight went somewhere (a shift is 7 mm at the least).
    expect(moved).toBeGreaterThan(0.005);
    // And the world agrees with the measures: the ankles really stayed put.
    h.root.updateMatrixWorld(true);
    expect(Math.abs(worldY(h.bone('LeftFoot')) - 0.1)).toBeLessThan(0.01);
  });

  it('breathes: the chest turns a little every frame while the hips hold', () => {
    const h = harness();
    let chestTurn = 0;
    for (let f = 0; f < 600; f++) {
      h.frame();
      chestTurn = Math.max(
        chestTurn,
        2 * Math.acos(Math.min(1, Math.abs(h.bone('Spine2').quaternion.w))),
      );
    }
    // Up to 1.1 degrees of breath on each of the spine's joints, plus the postures' degree or two.
    expect(chestTurn).toBeGreaterThan(0.2 * (Math.PI / 180));
    expect(chestTurn).toBeLessThan(5 * (Math.PI / 180));
  });

  it('leaves the pelvis to a clip that has the body', () => {
    const h = harness();
    h.context.baseWeights = new Map([['walk', 1]]);
    for (let f = 0; f < 300; f++) h.frame();
    expect(Math.abs(h.layer.measures.hipsX)).toBeLessThan(1e-6);
    expect(h.layer.measures.hipsY).toBeCloseTo(1, 6);
  });

  it('writes nothing when switched off, and nothing when the setting is off', () => {
    const h = harness();
    h.layer.setOn(false);
    const before = h.bone('Spine2').quaternion.clone();
    for (let f = 0; f < 60; f++) h.frame();
    expect(h.bone('Spine2').quaternion.equals(before)).toBe(true);
    expect(h.layer.on).toBe(false);
    const off = harness({ on: false });
    for (let f = 0; f < 60; f++) off.frame();
    expect(off.bone('Spine2').quaternion.equals(before)).toBe(true);
    expect(Math.abs(off.layer.measures.hipsX)).toBe(0);
  });

  it('does not pile up: a bone the mixer did not write since gets last frame taken back first', () => {
    const h = harness();
    for (let f = 0; f < 3000; f++) h.frame();
    // Fifty seconds in, the chest is still within the breath's and the postures' few degrees.
    const turn = 2 * Math.acos(Math.min(1, Math.abs(h.bone('Spine2').quaternion.w)));
    expect(turn).toBeLessThan(6 * (Math.PI / 180));
    expect(Math.abs(h.layer.measures.hipsY - 1)).toBeLessThan(0.01);
  });
});

describe('createLifeLayer: the holds', () => {
  it('holds a held joint at its rest under a clip that turns it, and leaves the others to the clip', () => {
    const h = harness(undefined, ['LeftShoulder', 'LeftArm', 'LeftForeArm']);
    const turned = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1);
    for (let f = 0; f < 30; f++) {
      // The mixer's work this frame: a clip that lifts both arms.
      h.bone('LeftArm').quaternion.copy(turned);
      h.bone('RightArm').quaternion.copy(turned);
      h.frame();
    }
    expect(h.bone('LeftArm').quaternion.angleTo(new Quaternion())).toBeLessThan(1e-6);
    expect(h.bone('RightArm').quaternion.angleTo(turned)).toBeLessThan(1e-6);
  });

  it('holds even with the life switched off', () => {
    const h = harness({ on: false }, ['LeftArm']);
    h.bone('LeftArm').quaternion.setFromAxisAngle(new Vector3(0, 0, 1), 1);
    h.frame();
    expect(h.bone('LeftArm').quaternion.angleTo(new Quaternion())).toBeLessThan(1e-6);
  });
});

describe('createLifeLayer: the look and the blinks', () => {
  it('turns the face 55 % of the way to the camera, shared down the neck, and owns the aim', () => {
    const h = harness();
    const camera = new Object3D();
    // 45 degrees to the character's left, at eye height.
    camera.position.set(3, 1.58, 3);
    camera.updateMatrixWorld(true);
    h.context.camera = camera;
    for (let f = 0; f < 240; f++) h.frame();
    expect(h.layer.ownsAim()).toBe(true);
    // The head's world yaw: the sum of the neck's and the chest's turns toward +x.
    h.root.updateMatrixWorld(true);
    const forward = new Vector3(0, 0, 1).applyQuaternion(
      h.bone('Head').getWorldQuaternion(new Quaternion()),
    );
    const yaw = (Math.atan2(forward.x, forward.z) * 180) / Math.PI;
    // 0.55 of 45 is 24.75, less a glance's moment: the face is well toward the camera, never all the way.
    expect(yaw).toBeGreaterThan(15);
    expect(yaw).toBeLessThan(35);
    // The eyes rest while the setting's eyes are off.
    expect(h.context.gaze[1]).toBe(0);
  });

  it('levels a face tipped down at rest and lets the eyes settle on a level camera', () => {
    const h = harness({ eyes: true, restPitch: 15 });
    const deg = Math.PI / 180;
    const head = h.bone('Head');
    head.rotateX(15 * deg);
    const eye = h.bone('LeftEye').getWorldPosition(new Vector3());
    eye.lerp(h.bone('RightEye').getWorldPosition(new Vector3()), 0.5);
    const camera = new Object3D();
    camera.position.copy(eye).add(new Vector3(0, 0, 3));
    h.context.camera = camera;

    h.frame();
    expect(h.context.gaze[0] / deg).toBeGreaterThan(12);
    for (let f = 1; f < 180; f++) h.frame();

    expect(h.layer.ownsAim()).toBe(true);
    expect(h.context.gaze[0] / deg).toBeCloseTo(0, 2);
    expect(h.context.gaze[2]).toBe(h.context.gaze[0]);
    const forward = new Vector3(0, 0, 1).applyQuaternion(head.getWorldQuaternion(new Quaternion()));
    const pitch = Math.atan2(forward.y, Math.hypot(forward.x, forward.z)) / deg;
    expect(Math.abs(pitch)).toBeLessThan(2);
  });

  it('gates the blink by the setting: closed when the package says the character does not blink', () => {
    expect(harness({ blink: false }).layer.blinkGate()).toBe(0);
    expect(harness({ blink: true }).layer.blinkGate()).toBe(1);
    const off = harness({ blink: true, on: false });
    expect(off.layer.blinkGate()).toBe(0);
  });

  it('takes a new setting at once', () => {
    const h = harness();
    h.layer.setSetting(readLifeSetting({ on: false }));
    expect(h.layer.on).toBe(false);
    h.layer.setSetting(readLifeSetting({ level: 'lively', blink: true }));
    expect(h.layer.on).toBe(true);
    expect(h.layer.setting.level).toBe('lively');
    expect(h.layer.blinkGate()).toBe(1);
  });
});
