import { Bone, Group, Object3D, Quaternion, Skeleton, SkinnedMesh, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { createAnimator, type Animator } from '../Animator';
import { ARKIT_COUNT } from '../face/arkitNames';
import { createLifeLayer, SOMA_LIFE_JOINTS, type LifeLayer } from './lifeLayer';
import { readLifeSetting } from './lifeSetting';

/**
 * A small SOMA-shaped rig bound to a skinned mesh, at rest.
 *
 * @returns The rig root and its bones by name.
 */
function rig(): { root: Group; bones: Bone[]; bone: (name: string) => Bone } {
  const root = new Group();
  const bones: Bone[] = [];
  const byName = new Map<string, Bone>();
  const add = (name: string, parent: Object3D, x: number, y: number, z: number): Bone => {
    const b = new Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    bones.push(b);
    byName.set(name, b);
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
  add('LeftEye', head, 0.03, 0.06, 0.1);
  add('RightEye', head, -0.03, 0.06, 0.1);
  for (const [side, s] of [
    ['Left', 1],
    ['Right', -1],
  ] as const) {
    add(`${side}Shoulder`, chest, s * 0.05, -0.03, 0);
    const leg = add(`${side}Leg`, hips, s * 0.1, -0.08, 0);
    const shin = add(`${side}Shin`, leg, 0, -0.4, 0);
    add(`${side}Foot`, shin, 0, -0.42, 0);
  }
  const mesh = new SkinnedMesh();
  root.add(mesh);
  mesh.bind(new Skeleton(bones));
  root.updateMatrixWorld(true);
  return { root, bones, bone: (name) => byName.get(name) as Bone };
}

/**
 * An animator with a life layer on the rig.
 *
 * @param life The package's `life`, or undefined for the default.
 * @returns The animator, the layer and the rig.
 */
function harness(life?: unknown): {
  animator: Animator;
  layer: LifeLayer;
  r: ReturnType<typeof rig>;
} {
  const r = rig();
  const layer = createLifeLayer({
    root: r.root,
    joints: SOMA_LIFE_JOINTS,
    setting: readLifeSetting(life),
    seed: 3,
  });
  const animator = createAnimator({
    root: r.root,
    expressionSpace: { kind: 'arkit52', dim: ARKIT_COUNT },
    bones: { root: 'Hips', head: 'Head' },
    headAim: {
      joints: [
        ['Neck1', 0.2],
        ['Neck2', 0.3],
        ['Head', 0.5],
      ],
    },
    // Blinks due at once, whenever the gate lets them through.
    blink: { minInterval: 0, maxInterval: 0 },
    random: () => 0,
    life: layer,
  });
  animator.setState({ velocity: [0, 0, 0], grounded: true, lookAt: null });
  return { animator, layer, r };
}

const PACKAGE_LIFE = { on: true, level: 'natural', blink: false, blinkRate: 1 };

describe('createAnimator with a life layer', () => {
  it("never blinks when the package's setting says not to, blink runtime or no", () => {
    const { animator } = harness(PACKAGE_LIFE);
    let lids = 0;
    for (let i = 0; i < 1200; i++) {
      animator.update(1 / 60);
      lids = Math.max(lids, animator.expression[0], animator.expression[7]);
    }
    expect(lids).toBe(0);
    animator.dispose();
  });

  it("blinks at the setting's rate when it says so, and follows a new setting at once", () => {
    const { animator, layer } = harness({ ...PACKAGE_LIFE, blink: true, blinkRate: 2 });
    animator.update(1 / 60);
    expect(animator.blink?.config.minInterval).toBe(1);
    expect(animator.blink?.config.maxInterval).toBe(3);
    let lids = 0;
    for (let i = 0; i < 600; i++) {
      animator.update(1 / 60);
      lids = Math.max(lids, animator.expression[0]);
    }
    expect(lids).toBeGreaterThan(0.9);
    layer.setSetting(readLifeSetting({ ...PACKAGE_LIFE, blink: false }));
    lids = 0;
    for (let i = 0; i < 600; i++) {
      animator.update(1 / 60);
      lids = Math.max(lids, animator.expression[0]);
    }
    expect(lids).toBe(0);
    animator.dispose();
  });

  it('owns the look while on: the head aim parks, the life turns the neck by its share', () => {
    const { animator, layer, r } = harness(PACKAGE_LIFE);
    const camera = new Object3D();
    camera.position.set(3, 1.6, 3);
    camera.updateMatrixWorld(true);
    for (let i = 0; i < 240; i++) animator.update(1 / 60, { camera });
    expect(layer.ownsAim()).toBe(true);
    const override = animator.jointOverrides.get('Head') as Float32Array;
    expect(Math.abs(override[1])).toBeLessThan(1e-9); // parked: identity
    r.root.updateMatrixWorld(true);
    const forward = new Vector3(0, 0, 1).applyQuaternion(
      r.bone('Head').getWorldQuaternion(new Quaternion()),
    );
    const yaw = (Math.atan2(forward.x, forward.z) * 180) / Math.PI;
    expect(yaw).toBeGreaterThan(12);
    expect(yaw).toBeLessThan(35);
    expect(animator.gaze[1]).toBe(0);
    animator.dispose();
  });

  it("hands the look back to the animator's own head aim when switched off", () => {
    const { animator, layer } = harness(PACKAGE_LIFE);
    layer.setOn(false);
    const camera = new Object3D();
    camera.position.set(3, 1.6, 3);
    camera.updateMatrixWorld(true);
    for (let i = 0; i < 240; i++) animator.update(1 / 60, { camera });
    expect(layer.ownsAim()).toBe(false);
    const override = animator.jointOverrides.get('Head') as Float32Array;
    expect(Math.abs(override[1])).toBeGreaterThan(0.05); // the aim's own turn toward the camera
    animator.dispose();
  });

  it('exposes the layer on the animator', () => {
    const { animator, layer } = harness();
    expect(animator.life).toBe(layer);
    animator.dispose();
  });
});
