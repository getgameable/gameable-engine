import { Bone, Group, type Object3D } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  characterMeasures,
  characterMeasuresSliced,
  pointMeasures,
  rigMeasures,
  SOMA_MEASURE_JOINTS,
} from './measures';

/**
 * A small SOMA-shaped rig at rest, its heights known: hips 1.0, head 1.54, head end 1.71,
 * eyes 1.6, ankles 0.10.
 *
 * @returns The rig root.
 */
function rig(): Group {
  const root = new Group();
  const add = (name: string, parent: Object3D, x: number, y: number, z: number): Bone => {
    const b = new Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const rootBone = add('Root', root, 0, 0, 0);
  const hips = add('Hips', rootBone, 0, 1, 0);
  const chest = add('Chest', hips, 0, 0.35, 0);
  const head = add('Head', chest, 0, 0.19, 0);
  add('HeadEnd', head, 0, 0.17, 0);
  add('LeftEye', head, 0.03, 0.06, 0.1);
  add('RightEye', head, -0.03, 0.06, 0.1);
  for (const [side, s] of [
    ['Left', 1],
    ['Right', -1],
  ] as const) {
    const leg = add(`${side}Leg`, hips, s * 0.1, -0.08, 0);
    const shin = add(`${side}Shin`, leg, 0, -0.4, 0);
    add(`${side}Foot`, shin, 0, -0.42, 0);
  }
  return root;
}

/**
 * A plain float PLY of points on a stick figure: a body from the floor to `top`, a stray
 * point far above, and half-transparent points higher still.
 *
 * @param top The crown, metres.
 * @param halfWidth Half the body's width, metres.
 * @param opaque The body's opaque points.
 * @returns The file's bytes.
 */
function ply(top: number, halfWidth: number, opaque = 40000): Uint8Array {
  const props = ['x', 'y', 'z', 'opacity', 'f_dc_0'];
  const rows: number[][] = [];
  // 40,000 opaque points spread over the height and the width (a real character has
  // hundreds of thousands, thousands of them in the top two centimetres).
  for (let i = 0; i < opaque; i++) {
    const t = i / (opaque - 1);
    rows.push([(t * 2 - 1) * halfWidth, t * top, 0, 2, 0.5]);
  }
  // One stray opaque point 40 cm above, and 300 see-through ones above that.
  rows.push([0, top + 0.4, 0, 2, 0.5]);
  for (let i = 0; i < 300; i++) rows.push([0, top + 0.6 + i * 0.001, 0, -3, 0.5]);
  const header = `ply\nformat binary_little_endian 1.0\nelement vertex ${String(rows.length)}\n${props
    .map((p) => `property float ${p}`)
    .join('\n')}\nend_header\n`;
  const head = new TextEncoder().encode(header);
  const body = new Float32Array(rows.flat());
  const out = new Uint8Array(head.length + body.byteLength);
  out.set(head, 0);
  out.set(new Uint8Array(body.buffer), head.length);
  return out;
}

describe('rigMeasures', () => {
  it('reads the eyes, the head, its top, the hips and the feet off the joints', () => {
    const m = rigMeasures(rig(), SOMA_MEASURE_JOINTS);
    expect(m).not.toBeNull();
    expect(m?.eyeY).toBeCloseTo(1.6, 6);
    expect(m?.headY).toBeCloseTo(1.54, 6);
    expect(m?.headTopY).toBeCloseTo(1.71, 6);
    expect(m?.hipsY).toBeCloseTo(1, 6);
    expect(m?.feetY).toBeCloseTo(0.1, 6);
  });

  it('is null without a head, and fills in the eyes and the top from the head when the rig lacks them', () => {
    expect(rigMeasures(new Group(), SOMA_MEASURE_JOINTS)).toBeNull();
    const m = rigMeasures(rig(), {
      ...SOMA_MEASURE_JOINTS,
      headTop: 'NoSuchJoint',
      eyes: undefined,
    });
    expect(m?.eyeY).toBeCloseTo(1.54 + 0.07, 6);
    expect(m?.headTopY).toBeCloseTo(1.54 + 0.17, 6);
  });
});

describe('pointMeasures', () => {
  it('finds the crown below the stray and the see-through points, and the width, to the bin', () => {
    const m = pointMeasures(ply(1.77, 0.31), [0, 0, 0]);
    expect(m).not.toBeNull();
    expect(m?.crownY).toBeGreaterThan(1.58);
    expect(m?.crownY).toBeLessThanOrEqual(1.78);
    expect(m?.width).toBeGreaterThan(0.5);
    expect(m?.width).toBeLessThanOrEqual(0.63);
    expect(m?.count).toBe(40001);
  });

  it("takes the package's translation into account", () => {
    const m = pointMeasures(ply(1.77, 0.31), [0, 0.5, 0]);
    expect(m?.crownY).toBeGreaterThan(2.08);
  });

  it('is null for bytes that are not a PLY', () => {
    expect(pointMeasures(new TextEncoder().encode('not a ply'), [0, 0, 0])).toBeNull();
  });
});

describe('characterMeasures', () => {
  it('joins the rig and the points: the crown from the points when they reach higher than the joints', () => {
    const m = characterMeasures(rig(), SOMA_MEASURE_JOINTS, {
      ply: ply(1.77, 0.31),
      translate: [0, 0, 0],
    });
    expect(m?.headTopY).toBeCloseTo(1.71, 6);
    expect(m?.crownY).toBeGreaterThan(1.71);
    expect(m?.stature).toBe(m?.crownY);
    expect(m?.width).toBeGreaterThan(0.5);
  });

  it('falls back to the joints for a rig alone', () => {
    const m = characterMeasures(rig(), SOMA_MEASURE_JOINTS);
    expect(m?.crownY).toBeCloseTo(1.71, 6);
  });

  it('reads the same measures in slices, the page given back between blocks of the points', async () => {
    const points = { ply: ply(1.77, 0.31, 200000), translate: [0, 0.02, 0] as const };
    let pauses = 0;
    const sliced = await characterMeasuresSliced(rig(), SOMA_MEASURE_JOINTS, points, () => {
      pauses += 1;
      return Promise.resolve();
    });
    expect(sliced).toEqual(characterMeasures(rig(), SOMA_MEASURE_JOINTS, points));
    expect(pauses).toBeGreaterThanOrEqual(3);
    // a rig alone: no pause, the joints' measures
    expect(
      await characterMeasuresSliced(rig(), SOMA_MEASURE_JOINTS, undefined, () =>
        Promise.reject(new Error('no')),
      ),
    ).toEqual(characterMeasures(rig(), SOMA_MEASURE_JOINTS));
  });
});
