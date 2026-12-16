import { describe, expect, it } from 'vitest';

import { FLOOR_REACH, rayFloorHit, rayNearStanding, tapAction } from './floor';

describe('tapAction: a tap on the floor after placing walks, before placing places, on the character nothing', () => {
  it('places the content when nothing is placed yet', () => {
    expect(tapAction({ placed: false, hitFresh: true, listening: true, onCharacter: false })).toBe(
      'place',
    );
    expect(tapAction({ placed: false, hitFresh: true, listening: false, onCharacter: false })).toBe(
      'place',
    );
  });

  it('sends the character once placed, when a game listens for the floor', () => {
    expect(tapAction({ placed: true, hitFresh: true, listening: true, onCharacter: false })).toBe(
      'send',
    );
  });

  it('places again once placed when no game listens (a page without the rule is as before)', () => {
    expect(tapAction({ placed: true, hitFresh: true, listening: false, onCharacter: false })).toBe(
      'place',
    );
  });

  it('does nothing for a tap on the character, placed or not', () => {
    expect(tapAction({ placed: true, hitFresh: true, listening: true, onCharacter: true })).toBe(
      'nothing',
    );
    expect(tapAction({ placed: false, hitFresh: true, listening: true, onCharacter: true })).toBe(
      'nothing',
    );
  });

  it('does nothing without a floor spot under the ring', () => {
    expect(tapAction({ placed: true, hitFresh: false, listening: true, onCharacter: false })).toBe(
      'nothing',
    );
  });
});

describe('rayFloorHit: where a controller points on the real floor', () => {
  it('meets the floor ahead and below', () => {
    const hit = rayFloorHit([0, 1.2, 0], [0, -1, -1]);
    expect(hit).not.toBeNull();
    expect(hit![0]).toBeCloseTo(0);
    expect(hit![1]).toBe(0);
    expect(hit![2]).toBeCloseTo(-1.2);
  });

  it('is null when the ray points up, runs level, or starts under the floor', () => {
    expect(rayFloorHit([0, 1.2, 0], [0, 1, -1])).toBeNull();
    expect(rayFloorHit([0, 1.2, 0], [0, 0, -1])).toBeNull();
    expect(rayFloorHit([0, -0.1, 0], [0, -1, -1])).toBeNull();
  });

  it('is null beyond the reach, so a ray grazing the floor far away does not count', () => {
    expect(rayFloorHit([0, 1, 0], [0, -0.05, -1])).toBeNull();
    expect(rayFloorHit([0, 1, 0], [0, -0.05, -1], 25)).not.toBeNull();
    expect(FLOOR_REACH).toBe(10);
  });
});

describe('rayNearStanding: a tap through the character', () => {
  const feet: [number, number, number] = [0, 0, -2];

  it('is true for a ray through the body and false for one past it', () => {
    expect(rayNearStanding([0, 1.4, 0], [0, 0, -1], feet, 1.7, 0.35)).toBe(true);
    expect(rayNearStanding([0, 1.4, 0], [0.5, 0, -1], feet, 1.7, 0.35)).toBe(false);
  });

  it('is true through the head and false above it', () => {
    expect(rayNearStanding([0, 1.4, 0], [0, 0.1, -1], feet, 1.7, 0.35)).toBe(true);
    expect(rayNearStanding([0, 1.4, 0], [0, 0.4, -1], feet, 1.7, 0.35)).toBe(false);
  });

  it('is false for the floor beside the feet (a phone pointed a little down at the floor past her)', () => {
    // From 1.4 m up, aimed at the floor 1 m past her feet: the ray passes her at about 0.5 m up... but 0 m aside
    // only if aimed straight; aimed 0.6 m to the side it misses.
    expect(rayNearStanding([0, 1.4, 0], [0.6, -1.4, -3], feet, 1.7, 0.35)).toBe(false);
    // Aimed straight down her line to the floor behind her, it crosses her legs.
    expect(rayNearStanding([0, 1.4, 0], [0, -1.4, -3], feet, 1.7, 0.35)).toBe(true);
  });

  it("never looks behind the ray's start", () => {
    expect(rayNearStanding([0, 1.4, -4], [0, 0, -1], feet, 1.7, 0.35)).toBe(false);
  });
});
