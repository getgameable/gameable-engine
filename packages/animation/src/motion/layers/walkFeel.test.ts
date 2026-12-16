import { Bone, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { springRing, springTo } from '../../life/lifeModel';
import { WALK_BODY } from '../directedWalk';

import { createWalkFeelLayer, WALK_FEEL_BODY, WALK_FEEL_VALUES } from './walkFeel';

const DT = 1 / 60;

/**
 * A spine on a pelvis a metre up: the joints the layer turns, straight up one another.
 *
 * @returns The rig root and its bones by name.
 */
function spine(): { root: Object3D; bones: Map<string, Bone> } {
  const root = new Object3D();
  const bones = new Map<string, Bone>();
  let parent: Object3D = root;
  for (const [name, y] of [
    ['Hips', 1],
    ['Spine1', 0.1],
    ['Spine2', 0.1],
    ['Chest', 0.1],
    ['Neck1', 0.1],
    ['Neck2', 0.05],
    ['Head', 0.05],
  ] as const) {
    const b = new Bone();
    b.name = name;
    b.position.set(0, y, 0);
    parent.add(b);
    bones.set(name, b);
    parent = b;
  }
  return { root, bones };
}

/**
 * Which way a bone faces in the rig, about the up axis (radians, + to its left).
 *
 * @param root The rig.
 * @param bone The bone.
 * @returns The angle.
 */
function facing(root: Object3D, bone: Object3D): number {
  root.updateMatrixWorld(true);
  const f = new Vector3(0, 0, 1).applyQuaternion(bone.getWorldQuaternion(new Quaternion()));
  return Math.atan2(f.x, f.z);
}

describe('the ringing spring', () => {
  it('passes its target by the share its damping states, and rests on it', () => {
    for (const [damping, share] of [
      [0.5, 0.163],
      [0.6, 0.095],
      [0.7, 0.046],
    ]) {
      const s = { x: 1, v: 0 };
      let least = 0;
      for (let i = 0; i < 600; i++) least = Math.min(least, springRing(s, 0, DT, 1.3, damping));
      expect(-least, `damping ${String(damping)}`).toBeGreaterThan(share - 0.01);
      expect(-least).toBeLessThan(share + 0.01);
      expect(Math.abs(s.x)).toBeLessThan(1e-6);
    }
  });

  it("at a damping of 1 is the life layer's own spring, which never passes it", () => {
    const a = { x: 1, v: 0 };
    const b = { x: 1, v: 0 };
    const w = 2 * Math.PI * 1.3;
    for (let i = 0; i < 120; i++) {
      springRing(a, 0, DT, 1.3, 1);
      springTo(b, 0, DT, (2 * Math.LN2) / w);
      expect(a.x).toBe(b.x);
      expect(a.x).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('the feel pass on the body', () => {
  it('writes nothing while nothing is asked of it', () => {
    const { root, bones } = spine();
    const layer = createWalkFeelLayer({ root });
    layer.from = new Float32Array(WALK_BODY.numbers);
    for (let i = 0; i < 30; i++) layer.update(DT);
    for (const b of bones.values()) expect(b.quaternion.equals(new Quaternion())).toBe(true);
    expect((bones.get('Hips') as Bone).position.equals(new Vector3(0, 1, 0))).toBe(true);
    expect(Array.from(layer.values)).toEqual([0, 0, 0, 0, 0]);
  });

  it('turns the head first and the chest after it, brings both where they are asked, and takes it all off again', () => {
    const { root, bones } = spine();
    const layer = createWalkFeelLayer({ root });
    const asked = new Float32Array(WALK_BODY.numbers);
    asked[WALK_BODY.head] = 0.5;
    asked[WALK_BODY.chest] = 0.2;
    layer.from = asked;
    const head = bones.get('Head') as Bone;
    const chest = bones.get('Chest') as Bone;
    for (let i = 0; i < 6; i++) layer.update(DT);
    // a tenth of a second in: the head is further along its way than the chest along its own
    const headShare = facing(root, head) / 0.5;
    const chestShare = facing(root, chest) / 0.2;
    expect(chestShare).toBeGreaterThan(0.01);
    expect(headShare).toBeGreaterThan(chestShare * 1.5);
    expect(facing(root, bones.get('Hips') as Bone)).toBe(0);
    for (let i = 0; i < 240; i++) layer.update(DT);
    expect(facing(root, head)).toBeCloseTo(0.5, 3);
    expect(facing(root, chest)).toBeCloseTo(0.2, 3);
    expect(layer.values[WALK_FEEL_VALUES.head]).toBeCloseTo(0.5, 3);
    layer.restore();
    for (const b of bones.values()) expect(b.quaternion.equals(new Quaternion())).toBe(true);
    // asked nothing more, they come back and the layer writes nothing again
    asked.fill(0);
    for (let i = 0; i < 600; i++) layer.update(DT);
    for (const b of bones.values()) expect(b.quaternion.equals(new Quaternion())).toBe(true);
  });

  it('leans the whole body about the floor under it, and comes off a lean past upright by about a sixth', () => {
    const { root, bones } = spine();
    const layer = createWalkFeelLayer({ root });
    const asked = new Float32Array(WALK_BODY.numbers);
    asked[WALK_BODY.lean] = 0.2;
    layer.from = asked;
    const hips = bones.get('Hips') as Bone;
    for (let i = 0; i < 300; i++) layer.update(DT);
    expect(layer.values[WALK_FEEL_VALUES.lean]).toBeCloseTo(0.2, 4);
    // (to its left: the hips a metre up go to +x and a little down; the point on the floor stays)
    expect(hips.position.x).toBeCloseTo(Math.sin(0.2), 4);
    expect(hips.position.y).toBeCloseTo(Math.cos(0.2), 4);
    const down = new Vector3(0, -1, 0).applyQuaternion(hips.quaternion).add(hips.position);
    expect(down.length()).toBeLessThan(1e-4);
    asked[WALK_BODY.lean] = 0;
    let least = 0;
    for (let i = 0; i < 600; i++) {
      layer.update(DT);
      least = Math.min(least, layer.values[WALK_FEEL_VALUES.lean]);
    }
    expect(-least / 0.2).toBeGreaterThan(0.13);
    expect(-least / 0.2).toBeLessThan(0.2);
    expect(hips.position.equals(new Vector3(0, 1, 0))).toBe(true);
    expect(hips.quaternion.equals(new Quaternion())).toBe(true);
  });

  it('has the chest come after the hips as they settle: it stays ahead, passes them a little, and rests', () => {
    const { root, bones } = spine();
    const layer = createWalkFeelLayer({ root });
    const asked = new Float32Array(WALK_BODY.numbers);
    layer.from = asked;
    let ahead = 0;
    let behind = 0;
    // (the hips 10 cm ahead of where they will rest, coming back over a third of a second)
    for (let i = 0; i < 300; i++) {
      const left = Math.max(0, 1 - i / 20);
      asked[WALK_BODY.restZ] = 0.1 * left;
      asked[WALK_BODY.settling] = left > 0 ? 1 : 0;
      layer.update(DT);
      const pitch = layer.values[WALK_FEEL_VALUES.pitch];
      ahead = Math.max(ahead, pitch);
      behind = Math.min(behind, pitch);
      if (i === 0) expect(pitch).toBeLessThan(0.002);
    }
    expect(ahead).toBeGreaterThan(0.01);
    expect(ahead).toBeLessThanOrEqual(WALK_FEEL_BODY.restMost);
    expect(behind).toBeLessThan(-0.001);
    expect(-behind).toBeLessThan(ahead);
    // the feet's side of the body is not touched by it: only the spine tilts
    expect((bones.get('Hips') as Bone).quaternion.equals(new Quaternion())).toBe(true);
    expect((bones.get('Spine1') as Bone).quaternion.equals(new Quaternion())).toBe(true);
    expect(layer.values[WALK_FEEL_VALUES.pitch]).toBe(0);
  });
});
