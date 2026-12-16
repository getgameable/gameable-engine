import { describe, expect, it } from 'vitest';

import type { CharacterMeasures } from './characters';
import {
  FRAMINGS,
  framingFor,
  LENS_35MM_VFOV_DEG,
  lensVfovDeg,
  PLAY_CAMERA_RULE,
  playCameraFor,
  TURN_CURVE,
  turnSpeedDeg,
  wholeTurnSeconds,
} from './framing';

/** Ari's measures, as the bridge reads them (the rig's joints, the points' crown). */
const ARI: CharacterMeasures = {
  eyeY: 1.6,
  headY: 1.539,
  headTopY: 1.701,
  crownY: 1.77,
  hipsY: 1.001,
  hipsX: -0.002,
  hipsZ: 0.002,
  feetY: 0.151,
  stature: 1.77,
  width: 0.62,
};

/** A child: everything scaled by 0.65. */
const CHILD: CharacterMeasures = {
  eyeY: 1.04,
  headY: 1.0,
  headTopY: 1.1,
  crownY: 1.15,
  hipsY: 0.65,
  hipsX: 0,
  hipsZ: 0,
  feetY: 0.1,
  stature: 1.15,
  width: 0.4,
};

describe('the lens', () => {
  it("is the studio's 35 mm: 37.85 degrees top to bottom on a full frame", () => {
    expect(LENS_35MM_VFOV_DEG).toBeCloseTo(37.85, 2);
    expect(lensVfovDeg(50)).toBeCloseTo(26.99, 2);
    expect(lensVfovDeg(85)).toBeCloseTo(16.07, 2);
  });
});

describe('framingFor', () => {
  it("portrait stands at the studio's face distance, 1.02 m, at the eyes' height, looking a little over the eyes", () => {
    const v = framingFor('portrait', ARI, 16 / 9);
    expect(v.distance).toBeCloseTo(1.02, 2);
    expect(v.eye[1]).toBeCloseTo(ARI.eyeY, 6);
    expect(v.target[1]).toBeCloseTo(ARI.eyeY + 0.04, 6);
    expect(v.fovDeg).toBeCloseTo(37.85, 2);
  });

  it("half and body take in the studio's 1.39 and 2.55 m, standing 2.03 and 3.7 m back", () => {
    const half = framingFor('half', ARI, 16 / 9);
    expect(half.takesIn).toBeCloseTo(1.392, 2);
    expect(half.distance).toBeCloseTo(2.03, 2);
    expect(half.target[1]).toBeCloseTo(ARI.crownY / 2 + 0.3, 6);
    const body = framingFor('body', ARI, 16 / 9);
    expect(body.takesIn).toBeGreaterThanOrEqual(2.548 - 1e-6);
    expect(body.distance).toBeGreaterThan(3.7);
    // Ari's crown at 1.77 m over two thirds of the picture asks 2.68 m: 3.91 m back.
    expect(body.distance).toBeLessThan(4);
    expect(body.target[1]).toBeCloseTo(ARI.crownY / 2, 6);
  });

  it('frames from the character, not from a constant: a child is framed the same way at its own heights', () => {
    const grown = framingFor('portrait', ARI, 16 / 9);
    const small = framingFor('portrait', CHILD, 16 / 9);
    expect(small.eye[1]).toBeCloseTo(CHILD.eyeY, 6);
    expect(small.distance).toBeCloseTo(grown.distance, 6); // the same amount taken in
    expect(framingFor('body', CHILD, 16 / 9).distance).toBeLessThan(
      framingFor('body', ARI, 16 / 9).distance,
    );
  });

  it('body backs away for a character too tall to fit two thirds of the picture', () => {
    const tall: CharacterMeasures = { ...ARI, crownY: 2.4, stature: 2.4, eyeY: 2.2 };
    expect(framingFor('body', tall, 16 / 9).distance).toBeGreaterThan(
      framingFor('body', ARI, 16 / 9).distance,
    );
  });

  it('keeps the width in frame on a narrow screen', () => {
    const wide = framingFor('portrait', ARI, 16 / 9);
    const phone = framingFor('portrait', ARI, 9 / 19.5);
    expect(phone.distance).toBeGreaterThan(wide.distance);
  });

  it("room is the visit page's: a quarter head below the feet to 1.9 heads up, a 50 degree lens, looking down", () => {
    const room = framingFor('room', ARI, 16 / 9);
    expect(room.fovDeg).toBe(50);
    expect(room.takesIn).toBeCloseTo((1.9 + 0.25) * ARI.crownY, 6);
    expect(room.target[1]).toBeCloseTo(((1.9 - 0.25) / 2) * ARI.crownY, 6);
    expect(room.eye[1]).toBeGreaterThan(room.target[1]);
    expect(FRAMINGS.room.camera).toEqual({ pitch: 0.2 });
  });

  it('turns round the character by the yaw asked', () => {
    const front = framingFor('half', ARI, 1, 0);
    const left = framingFor('half', ARI, 1, 90);
    expect(front.eye[2]).toBeGreaterThan(0);
    expect(Math.abs(front.eye[0])).toBeLessThan(1e-9);
    expect(left.eye[0]).toBeCloseTo(front.eye[2], 6);
  });
});

describe('the turntable', () => {
  it('is slow at the front and fast round the back, on a smooth curve', () => {
    expect(turnSpeedDeg(TURN_CURVE, 0)).toBe(38);
    expect(turnSpeedDeg(TURN_CURVE, 15)).toBe(38);
    expect(turnSpeedDeg(TURN_CURVE, 180)).toBe(200);
    expect(turnSpeedDeg(TURN_CURVE, -180)).toBe(200);
    expect(turnSpeedDeg(TURN_CURVE, 540)).toBe(200);
    let last = turnSpeedDeg(TURN_CURVE, 0);
    for (let a = 1; a <= 180; a++) {
      const s = turnSpeedDeg(TURN_CURVE, a);
      expect(s).toBeGreaterThanOrEqual(last);
      expect(s - last).toBeLessThan(2.5);
      last = s;
    }
  });

  it('takes about four seconds round', () => {
    expect(wholeTurnSeconds(TURN_CURVE)).toBeGreaterThan(3.5);
    expect(wholeTurnSeconds(TURN_CURVE)).toBeLessThan(4.5);
  });
});

describe('the play camera', () => {
  it('faces forward 12 degrees down, the chest at 42 %, a 52 degree lens, 15 m ahead in frame with room above', () => {
    const cam = playCameraFor(ARI);
    expect(cam.pitchDeg).toBe(PLAY_CAMERA_RULE.pitchDeg);
    expect(cam.chestUp).toBeCloseTo(PLAY_CAMERA_RULE.chestUp, 6);
    expect(cam.fovDeg).toBe(52);
    expect(Math.hypot(cam.up - cam.chestY, cam.back)).toBeCloseTo(9.5, 6);
    expect(cam.aheadInFrame).toBe(true);
    // 15 m ahead a little above the middle, the horizon above it, a quarter of the picture past it.
    expect(cam.aheadUp).toBeGreaterThan(0.5);
    expect(cam.aheadUp).toBeLessThan(0.75);
    expect(cam.horizonUp).toBeGreaterThan(cam.aheadUp);
    // Lower and farther than Hollow Reign's near view (4.2 m up, 7.8 m back, 17.5 down, a 50 degree lens: there
    // 15 m ahead sat at 63 % of the picture's height and the chest at 43 %).
    expect(cam.up).toBeLessThan(4.2);
    expect(cam.back).toBeGreaterThan(7.8);
    expect(cam.pitchDeg).toBeLessThan(17.5);
  });

  it("says when a view is too top-down to see ahead: Hollow Reign's far view at 28 degrees", () => {
    const cam = playCameraFor(ARI, { ...PLAY_CAMERA_RULE, pitchDeg: 40, distance: 8.6 });
    expect(cam.aheadUp).toBeGreaterThan(0.75);
    expect(cam.aheadInFrame).toBe(false);
  });

  it('follows the character: a child gets its own chest height and a lower camera', () => {
    const grown = playCameraFor(ARI);
    const small = playCameraFor(CHILD);
    expect(small.chestY).toBeLessThan(grown.chestY);
    expect(small.up).toBeLessThan(grown.up);
    expect(small.chestUp).toBeCloseTo(0.42, 6);
    expect(small.aheadInFrame).toBe(true);
  });
});
