import { describe, expect, it } from 'vitest';

import { defineGame } from './defineGame';
import { Transform } from './ecs';
import { faceToward, setYaw, yawRotation, yawToward } from './facing';
import { prefab } from './prefab';
import { createGuest } from './runtime';
import { createStubHost, stubConfig, stubFrame } from './testing';

describe('facing', () => {
  it('measures yaw with 0 facing +Z', () => {
    expect(yawToward({ x: 0, z: 0 }, { x: 0, z: 5 })).toBeCloseTo(0);
    expect(yawToward({ x: 0, z: 0 }, { x: 3, z: 0 })).toBeCloseTo(Math.PI / 2);
    expect(Math.abs(yawToward({ x: 0, z: 0 }, { x: 0, z: -2 }))).toBeCloseTo(Math.PI);
    expect(yawToward({ x: 1, z: 1 }, { x: 1, z: 1 })).toBe(0);
  });

  it('turns an entity upright to face another inside a system, as the declared rotation would', () => {
    const Thing = prefab({});
    const q = yawRotation(Math.PI);
    const seen: number[][] = [];
    const game = defineGame({
      spawns: [
        { prefab: Thing, position: [0, 0, 3], rotation: [0.5, 0, 0, 0.5] },
        { prefab: Thing, position: [0, 0, 12] },
      ],
      systems: [
        (ctx) => {
          if (ctx.frame !== 1) return;
          faceToward(1, 2);
          seen.push([Transform.qx[1], Transform.qy[1], Transform.qz[1], Transform.qw[1]]);
          setYaw(1, Math.PI);
          seen.push([Transform.qx[1], Transform.qy[1], Transform.qz[1], Transform.qw[1]]);
        },
      ],
    });
    const guest = createGuest(createStubHost(), game);
    guest.init(stubConfig());
    guest.tick(stubFrame(0));
    guest.tick(stubFrame(1));
    expect(seen[0]).toEqual([0, 0, 0, 1]);
    expect(seen[1][1]).toBeCloseTo(q[1]);
    expect(seen[1][3]).toBeCloseTo(q[3]);
    expect([q[0], q[2]]).toEqual([0, 0]);
  });
});
