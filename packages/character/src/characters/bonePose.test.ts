/**
 * A game's own body pose on a skeleton: the named bones take the rotations and the hips their place (in the rig's
 * own metres), a name the skeleton lacks is said once and skipped, and letting go puts the bones back as the clips
 * had them.
 */
import { Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { BonePoseWriter, type BonePose } from './bonePose.js';

function skeleton(): { root: Object3D; hips: Object3D; spine: Object3D } {
  const root = new Object3D();
  const hips = new Object3D();
  hips.name = 'hips';
  hips.position.set(0, 1, 0);
  const spine = new Object3D();
  spine.name = 'spine_01';
  spine.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 0.2);
  root.add(hips);
  hips.add(spine);
  return { root, hips, spine };
}

describe('a body pose on the bones', () => {
  it('writes the rotations and the hips, and puts the clips back when let go', () => {
    const { root, hips, spine } = skeleton();
    const said: string[] = [];
    const writer = new BonePoseWriter(root, (m) => said.push(m));
    const turned = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1);
    const pose: BonePose = {
      names: ['', 'hips', 'spine_01', 'no_such_bone'],
      rotations: [new Quaternion(), turned, turned, turned],
      hips: { joint: 'hips', x: 0.2, y: 2.4, z: -0.4 },
    };
    const spineWas = spine.quaternion.clone();
    expect(writer.driven).toBe(false);
    writer.write(pose, 2);
    expect(writer.driven).toBe(true);
    expect(hips.quaternion.angleTo(turned)).toBeLessThan(1e-6);
    expect(spine.quaternion.angleTo(turned)).toBeLessThan(1e-6);
    // the hips in the rig's own metres: the drawn place over the scale
    expect(hips.position.x).toBeCloseTo(0.1, 6);
    expect(hips.position.y).toBeCloseTo(1.2, 6);
    expect(hips.position.z).toBeCloseTo(-0.2, 6);
    expect(writer.missing).toEqual(['no_such_bone']);
    expect(said).toHaveLength(1);
    // a second frame binds nothing again and says nothing more
    writer.write(pose, 2);
    expect(said).toHaveLength(1);
    writer.release();
    expect(writer.driven).toBe(false);
    expect(spine.quaternion.angleTo(spineWas)).toBeLessThan(1e-6);
    expect(hips.quaternion.w).toBe(1);
    expect(hips.position.y).toBe(1);
    // let go twice is nothing
    writer.release();
    expect(hips.position.y).toBe(1);
  });

  it('restores hips first overridden after the first write', () => {
    const { root, hips } = skeleton();
    const writer = new BonePoseWriter(root);
    const pose: BonePose = { names: ['hips'], rotations: [new Quaternion()] };
    writer.write(pose, 1);
    writer.write({ ...pose, hips: { joint: 'hips', x: 0, y: 2, z: 0 } }, 1);
    expect(hips.position.y).toBe(2);
    writer.release();
    expect(hips.position.y).toBe(1);
  });

  it('restores a bone first rotated after the first write', () => {
    const { root, spine } = skeleton();
    const writer = new BonePoseWriter(root);
    const names = ['hips', 'spine_01'];
    const turned = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1);
    writer.write({ names, rotations: [turned] }, 1);
    spine.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 0.4);
    const spineWas = spine.quaternion.clone();
    writer.write({ names, rotations: [turned, turned] }, 1);
    writer.release();
    expect(spine.quaternion.angleTo(spineWas)).toBeLessThan(1e-6);
  });

  it('a new names array binds again, from the clips', () => {
    const { root, spine } = skeleton();
    const writer = new BonePoseWriter(root);
    const turned = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1);
    const spineWas = spine.quaternion.clone();
    writer.write({ names: ['spine_01'], rotations: [turned] }, 1);
    // the second array keeps what the clips had, not what the first pose wrote
    writer.write({ names: ['hips', 'spine_01'], rotations: [turned, turned] }, 1);
    writer.release();
    expect(spine.quaternion.angleTo(spineWas)).toBeLessThan(1e-6);
  });
});
