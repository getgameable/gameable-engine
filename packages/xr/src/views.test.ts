import { describe, expect, it } from 'vitest';

import {
  applyGesture,
  fingers,
  followRig,
  headsetTarget,
  placedTarget,
  rigFor,
  SHOULDER_DEFAULTS,
  shoulderPoint,
  VIEW_DEFAULTS,
  VIEW_WORDS,
  yawOf,
  type RigPose,
  type Vec3,
} from './views';

/** Where a real point lands in the scene through a rig: anchor + R(yaw) (r) * scale + position. */
function realToScene(rig: RigPose, r: Vec3): [number, number, number] {
  const c = Math.cos(rig.yaw);
  const s = Math.sin(rig.yaw);
  const x = r[0] * c + r[2] * s;
  const z = -r[0] * s + r[2] * c;
  return [
    rig.position[0] + x * rig.scale,
    rig.position[1] + r[1] * rig.scale,
    rig.position[2] + z * rig.scale,
  ];
}

const close = (a: readonly number[], b: readonly number[]): void => {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i += 1) expect(a[i]).toBeCloseTo(b[i], 9);
};

describe('rigFor', () => {
  it('lands the content anchor on the real point, life-size', () => {
    const rig = rigFor({ anchor: [5, 0, -3], facing: 0 }, { point: [0, 0, -2], yaw: 0, size: 1 });
    close(realToScene(rig, [0, 0, -2]), [5, 0, -3]);
    expect(rig.scale).toBe(1);
    // The viewer at the real origin stands 2 m on the +z side of the anchor, which faces +z: facing the viewer.
    close(realToScene(rig, [0, 1.6, 0]), [5, 1.6, -1]);
  });

  it('turns the content so its facing lands on the real yaw', () => {
    // Content facing +x in the scene; it should face +z in the room (towards the viewer).
    const rig = rigFor({ anchor: [0, 0, 0], facing: Math.PI / 2 }, { point: [0, 0, -2], yaw: 0, size: 1 });
    // The viewer (real origin) is on the content's +x side in the scene.
    close(realToScene(rig, [0, 0, 0]), [2, 0, 0]);
  });

  it('scales the rig up for a small content (a tenth of the size on a table)', () => {
    const rig = rigFor({ anchor: [0, 0, 0], facing: 0 }, { point: [0, 0.75, -1], yaw: 0, size: 0.1 });
    expect(rig.scale).toBeCloseTo(10);
    close(realToScene(rig, [0, 0.75, -1]), [0, 0, 0]);
    // One real metre up from the table is ten scene units up.
    close(realToScene(rig, [0, 1.75, -1]), [0, 10, 0]);
  });

  it('refuses a zero size (keeps life-size)', () => {
    expect(rigFor({ anchor: [0, 0, 0], facing: 0 }, { point: [0, 0, 0], yaw: 0, size: 0 }).scale).toBe(1);
  });
});

describe('the fixed views', () => {
  it('puts life-size content standBack metres ahead of the viewer on the floor, the tabletop on the table', () => {
    expect(headsetTarget('lifeSize')).toEqual({ point: [0, 0, -VIEW_DEFAULTS.standBack], yaw: 0, size: 1 });
    expect(headsetTarget('tabletop', { standBack: 1, tableHeight: 0.7, tabletopScale: 0.05 })).toEqual({
      point: [0, 0.7, -1],
      yaw: 0,
      size: 0.05,
    });
  });

  it('a placed content faces the phone', () => {
    const t = placedTarget('lifeSize', [1, 0, -1], [0, 1.4, 0]);
    expect(t.point).toEqual([1, 0, -1]);
    expect(t.yaw).toBeCloseTo(yawOf(-1, 1));
    expect(t.size).toBe(1);
    expect(placedTarget('tabletop', [0, 0.7, -1], [0, 0.7, -1]).yaw).toBe(0);
    expect(placedTarget('tabletop', [0, 0.7, -1], [0, 1.4, 0]).size).toBe(VIEW_DEFAULTS.tabletopScale);
  });

  it('a followed floor point lands under the head on the real floor, its forward the room forward', () => {
    const rig = followRig([3, 0.5, -4], 0, [0.1, 1.5, 0.2]);
    // The real floor under the head is the hero's floor; the head itself is the person's own height above it.
    close(realToScene(rig, [0.1, 0, 0.2]), [3, 0.5, -4]);
    close(realToScene(rig, [0.1, 1.5, 0.2]), [3, 2, -4]);
    expect(rig.scale).toBe(1);
    // The scene's facing +z maps to the real forward -z (yaw pi).
    const ahead = realToScene(rig, [0.1, 1.5, 0.2 - 1]);
    close(ahead, [3, 2, -3]);
  });

  it('the shoulder point stands behind and to the right of the hero', () => {
    // Facing -z (yaw pi): behind is +z, right is -x.
    close(shoulderPoint([0, 0, 0], Math.PI), [-SHOULDER_DEFAULTS.right, 0, SHOULDER_DEFAULTS.back]);
    // Facing +x (yaw pi/2): behind is -x, right is +z... the hero's right when facing +x is -z? Check: forward (1, 0),
    // right = (cos, -sin) = (0, -1): -z.
    close(shoulderPoint([2, 0, 1], Math.PI / 2, { back: 1, right: 0.5 }), [1, 0, 0.5]);
    close(shoulderPoint([0, 0, 0], 0, { back: 2, right: 0 }), [0, 0, -2]);
  });

  it('names every view in plain words', () => {
    expect(Object.keys(VIEW_WORDS).sort()).toEqual(['lifeSize', 'overShoulder', 'tabletop', 'throughEyes']);
    for (const w of Object.values(VIEW_WORDS)) expect(w).toMatch(/^[A-Z][a-z ]+$/);
  });

  it('an offset stands the viewer off the followed point, in the view frame, the real floor still the floor', () => {
    // Facing +z: right is +x, back is -z. The head (1.6 m up) lands 0.35 right and 1.6 behind the hero's feet, at
    // its own height above the hero's floor.
    const rig = followRig([3, 0, -4], 0, [0, 1.6, 0], [0.35, 0, 1.6]);
    close(realToScene(rig, [0, 1.6, 0]), [3.35, 1.6, -5.6]);
    // Facing +x (a quarter turn): right is -z, back is -x.
    const turned = followRig([3, 0, -4], Math.PI / 2, [0, 1.6, 0], [0.35, 0, 1.6]);
    close(realToScene(turned, [0, 1.6, 0]), [1.4, 1.6, -4.35]);
    // An `up` raises the floor the viewer stands on.
    const raised = followRig([3, 0, -4], 0, [0, 1.6, 0], [0, 0.5, 0]);
    close(realToScene(raised, [0, 1.6, 0]), [3, 2.1, -4]);
    // The shoulder defaults as an offset give the point `shoulderPoint` gives.
    const byOffset = followRig([3, 0, -4], Math.PI, [0, 1.6, 0], [0.45, 0, 1.6]);
    const byPoint = followRig(shoulderPoint([3, 0, -4], Math.PI), Math.PI, [0, 1.6, 0]);
    close(realToScene(byOffset, [0, 1.6, 0]), realToScene(byPoint, [0, 1.6, 0]));
  });
});

describe('gestures', () => {
  it('pinch scales within bounds and twist turns', () => {
    expect(applyGesture({ size: 0.1, yaw: 0 }, { ratio: 2, turn: 0.5 })).toEqual({ size: 0.2, yaw: 0.5 });
    expect(applyGesture({ size: 1.5, yaw: 1 }, { ratio: 10, turn: 0 }).size).toBe(2);
    expect(applyGesture({ size: 0.03, yaw: 1 }, { ratio: 0.1, turn: 0 }).size).toBe(0.02);
    expect(applyGesture({ size: 1, yaw: 1 }, { ratio: NaN, turn: NaN })).toEqual({ size: 1, yaw: 1 });
  });

  it('two fingers give a distance and an angle', () => {
    const f = fingers([0, 0], [3, 4]);
    expect(f.distance).toBe(5);
    expect(f.angle).toBeCloseTo(Math.atan2(4, 3));
  });
});
