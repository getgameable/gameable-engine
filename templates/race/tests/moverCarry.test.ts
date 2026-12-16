/** Preserve the authority's carry commands while sharing its supported-foot check. */
import { BODY_STRIDE, RigidBody } from 'gameable';
import { createFrameInput, createPlayersInput } from 'gameable/test';
import { describe, expect, it } from 'vitest';
import { BODY_Y, CONTACT, MOVERS } from '../src/course';
import { moverCarry } from '../src/moverCarry';
import { obstaclePose } from '../src/obstacles';
import { boot, moves } from './authority';

describe('shared mover carry', () => {
  it('requires strict support bounds, the foot tolerance and grounded feet', () => {
    const p = MOVERS[1];
    const carry = (x = 0, y = BODY_Y, z: number = p[2], grounded = true) =>
      moverCarry(0, 0.1, p, x, y, z, grounded);
    expect(carry()).toBe(0.1);
    expect(carry(2.99)).toBe(0.1);
    expect(carry(3)).toBeUndefined();
    expect(carry(-3)).toBeUndefined();
    expect(carry(0, BODY_Y, p[2] + 2)).toBeUndefined();
    expect(carry(0, BODY_Y + 0.13)).toBeUndefined();
    expect(carry(0, BODY_Y - 0.13)).toBeUndefined();
    expect(carry(0, BODY_Y, p[2], false)).toBeUndefined();
    expect(moverCarry(0, 0, p, 0, BODY_Y, p[2], true)).toBe(0);
    expect(moverCarry(1, 1.1, p, 1, BODY_Y, p[2], true)).toBeCloseTo(0.1);
  });

  it.each([1, 2])(
    'keeps mover %i authority command positions and stationary writes unchanged',
    (i) => {
      const { guest } = boot();
      const tape = createPlayersInput(12);
      tape.join(0);
      tape.join(1);
      tape.message(0, 'race-ready');
      tape.message(1, 'race-ready');
      for (const [frame, elapsed] of [0, 3, 7.5].entries()) {
        if (frame === 1) {
          tape.message(0, 'race-loaded', '{"round":1}');
          tape.message(1, 'race-loaded', '{"round":1}');
        }
        const out = guest.tick(createFrameInput({ frame, elapsed, ...tape.frame() }));
        tape.observe(out.commands);
        tape.endFrame();
      }
      const player = tape.entityOf(0);
      const p = MOVERS[i];
      const previous = { x: 0, y: 0, z: 0, yaw: 0 };
      const current = { ...previous };
      const scenarios = [
        [0, 0, 0, 1, 1 / 60],
        [2.9, 0, 0, 1, 1 / 60],
        [3.01, 0, 0, 1, 1 / 60],
        [0, 0, 2.01, 1, 1 / 60],
        [0, 0.13, 0, 1, 1 / 60],
        [0, 0, 0, 0, 1 / 60],
        [0, 0, 0, 1, 0],
      ];
      scenarios.forEach(([x, y, z, grounded, dt], index) => {
        const elapsed = 8 + index / 60;
        obstaclePose(i, elapsed - dt, previous);
        obstaclePose(i, elapsed, current);
        const bodies = new Float32Array(BODY_STRIDE);
        bodies.set([RigidBody.handle[player], previous.x + x, BODY_Y + y, p[2] + z, 0, 0, 0, 1]);
        bodies[14] = grounded;
        const output = guest.tick(
          createFrameInput({ frame: 3 + index, elapsed, dt, bodies, ...tape.frame() }),
        );
        tape.endFrame();
        // The predicate and addition order here are the pre-extraction authority contract.
        const supported =
          Math.abs(bodies[1] - previous.x) < p[3] &&
          Math.abs(bodies[3] - p[2]) < p[5] &&
          Math.abs(bodies[2] - CONTACT.foot - (p[1] + p[4])) < CONTACT.carryTolerance &&
          grounded === 1;
        const carried = moves(output, player).filter((command) => !command.teleport);
        expect(carried).toHaveLength(supported ? 1 : 0);
        if (supported)
          expect(carried[0].position).toEqual({
            x: Math.fround(bodies[1] + current.x - previous.x),
            y: bodies[2],
            z: bodies[3],
          });
      });
    },
  );
});
