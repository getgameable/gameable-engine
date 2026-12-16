/** The authority through packed body rows; these tests do not simulate Jolt. */
import { BODY_STRIDE, RigidBody } from 'gameable';
import { createFrameInput, createPlayersInput, press, simulatePlayers } from 'gameable/test';
import { describe, expect, it } from 'vitest';
import { gapJump } from '../bot/jump.mjs';
import { BOT_JUMP_LEAD, GAP_EDGES, MOVERS } from '../src/course';
import { obstaclePose } from '../src/obstacles';
import { match } from '../src/modules';
import { boot, hudOf, moves } from './authority';

const race = match.state;
function body(entity: number, x: number, y: number, z: number): Float32Array {
  const row = new Float32Array(BODY_STRIDE);
  row.set([RigidBody.handle[entity], x, y, z, 0, 0, 0, 1]);
  row[14] = 1;
  return row;
}
describe('race authority', () => {
  it('keeps an online room in the lobby with only one ready player', () => {
    const { guest } = boot();
    simulatePlayers(guest, {
      frames: 182,
      players: 12,
      script: (frame, tape) => {
        if (frame === 0) tape.join(0);
        if (frame === 1) tape.message(0, 'race-ready');
      },
    });
    expect(race.phase).toBe('lobby');
  });
  it('keeps an online room waiting for its second player', () => {
    const { guest } = boot();
    simulatePlayers(guest, {
      frames: 240,
      players: 12,
      script: (frame, tape) => {
        if (frame === 0) tape.join(0);
      },
    });
    expect(race.phase).toBe('lobby');
  });
  it('starts only after both ready, freezes countdown, then races', () => {
    const { guest } = boot();
    const result = simulatePlayers(guest, {
      frames: 490,
      players: 12,
      keepOutputs: true,
      script: (frame, tape) => {
        if (frame === 0) {
          tape.join(0);
          tape.join(1);
          tape.message(0, 'race-ready');
          tape.message(1, 'race-ready');
          press(tape.input(0), 'W');
        }
        if (frame === 180) {
          tape.message(0, 'race-loaded', '{"round":1}');
          tape.message(1, 'race-loaded', '{"round":1}');
        }
      },
    });
    const countdown = result.outputs[360].commands.filter((c) => c.tag === 'move-character');
    expect(countdown.length).toBeGreaterThan(0);
    for (const c of countdown)
      if (c.tag === 'move-character') {
        expect(c.val.desiredVelocity.x).toBe(0);
        expect(c.val.desiredVelocity.z).toBe(0);
      }
    expect(race.phase).toBe('racing');
  });
  it('awards places in order and ends when everyone finishes', () => {
    const { guest } = boot();
    simulatePlayers(guest, {
      frames: 495,
      players: 12,
      script: (frame, tape) => {
        if (frame === 0) {
          tape.join(0);
          tape.join(1);
          tape.message(0, 'race-ready');
          tape.message(1, 'race-ready');
        }
        if (frame === 180) {
          tape.message(0, 'race-loaded', '{"round":1}');
          tape.message(1, 'race-loaded', '{"round":1}');
        }
        if (frame === 490) return { bodies: body(tape.entityOf(0), 0, 3.15, -69) };
        if (frame === 491) return { bodies: body(tape.entityOf(1), 0, 3.15, -69) };
      },
    });
    expect([...race.place.slice(0, 2)]).toEqual([1, 2]);
    expect(race.phase).toBe('results');
  });
  it('respawns a falling player at the last checkpoint with a teleport', () => {
    const { guest } = boot();
    const result = simulatePlayers(guest, {
      frames: 493,
      players: 12,
      keepOutputs: true,
      script: (frame, tape) => {
        if (frame === 0) {
          tape.join(0);
          tape.join(1);
          tape.message(0, 'race-ready');
          tape.message(1, 'race-ready');
        }
        if (frame === 180) {
          tape.message(0, 'race-loaded', '{"round":1}');
          tape.message(1, 'race-loaded', '{"round":1}');
        }
        if (frame === 490) return { bodies: body(tape.entityOf(0), 0, 3.15, -24) };
        if (frame === 491) return { bodies: body(tape.entityOf(0), 0, -6, -25) };
      },
    });
    const teleports = moves(result.outputs[491], race.entity[0]);
    expect(teleports.some((m) => m.teleport && m.position.z === -23)).toBe(true);
  });
  it('ends ninety seconds after the first finish and resets after results', () => {
    const { guest } = boot();
    // simulatePlayers derives elapsed from frame / 60; script elapsed overrides are ignored.
    const finished = 9 * 60;
    const results = 99 * 60;
    const reset = 107 * 60;
    const result = simulatePlayers(guest, {
      frames: reset + 1,
      players: 12,
      keepOutputs: true,
      script: (frame, tape) => {
        if (frame === 0) {
          tape.join(0);
          tape.join(1);
          tape.message(0, 'race-ready');
          tape.message(1, 'race-ready');
        }
        if (frame === 180) {
          tape.message(0, 'race-loaded', '{"round":1}');
          tape.message(1, 'race-loaded', '{"round":1}');
        }
        if (frame === finished) return { bodies: body(tape.entityOf(0), 0, 3.15, -69) };
      },
    });
    expect(hudOf(result.views[results - 60][1]).race?.phase).toBe('racing');
    expect(hudOf(result.views[results][0]).race?.phase).toBe('results');
    expect(result.views[results][0].sends).toContainEqual({
      name: 'aos:phase',
      payload: '"results"',
      reliable: true,
      broadcast: true,
    });
    expect(hudOf(result.views[reset][0]).race?.phase).toBe('lobby');
    expect(race.phase).toBe('lobby');
    expect(race.place[0]).toBe(0);
    expect(moves(result.outputs[reset], race.entity[0]).some((m) => m.teleport)).toBe(true);
  }, 60_000);
  it('ends a race at three minutes even without a finisher', () => {
    const { guest } = boot();
    simulatePlayers(guest, {
      frames: 188 * 60 + 1,
      players: 12,
      script: (frame, tape) => {
        if (frame === 0) {
          tape.join(0);
          tape.join(1);
          tape.message(0, 'race-ready');
          tape.message(1, 'race-ready');
        }
        if (frame === 180) {
          tape.message(0, 'race-loaded', '{"round":1}');
          tape.message(1, 'race-loaded', '{"round":1}');
        }
        if (frame === 187 * 60) expect(race.phase).toBe('racing');
      },
    });
    expect([...race.entity.slice(0, 2)]).not.toContain(0);
    expect([...race.place.slice(0, 2)]).toEqual([0, 0]);
    expect(race.phase).toBe('results');
  }, 60_000);
  it('switches to results exactly at the 180-second racing limit', () => {
    const { guest } = boot();
    const tape = createPlayersInput(12);
    tape.join(0);
    tape.join(1);
    // Direct ticks preserve explicit elapsed, isolating the timer from a long simulation.
    tape.message(0, 'race-ready');
    tape.message(1, 'race-ready');
    const times = [0, 3, 7.5, 187.5 - 1 / 60, 187.5];
    const phases = ['loading', 'countdown', 'racing', 'racing', 'results'];
    times.forEach((elapsed, frame) => {
      if (frame === 1) {
        tape.message(0, 'race-loaded', '{"round":1}');
        tape.message(1, 'race-loaded', '{"round":1}');
      }
      const output = guest.tick(createFrameInput({ frame, elapsed, ...tape.frame() }));
      tape.observe(output.commands);
      tape.endFrame();
      expect(race.phase).toBe(phases[frame]);
      expect([...race.entity.slice(0, 2)]).not.toContain(0);
      expect([...race.place.slice(0, 2)]).toEqual([0, 0]);
    });
  });
  it('applies knockback to a player in the sweeper path', () => {
    const { guest } = boot();
    const pose = { x: 0, y: 0, z: 0, yaw: 0 };
    const result = simulatePlayers(guest, {
      frames: 492,
      players: 12,
      keepOutputs: true,
      script: (frame, tape) => {
        if (frame === 0) {
          tape.join(0);
          tape.join(1);
          tape.message(0, 'race-ready');
          tape.message(1, 'race-ready');
        }
        if (frame === 180) {
          tape.message(0, 'race-loaded', '{"round":1}');
          tape.message(1, 'race-loaded', '{"round":1}');
        }
        if (frame === 490) {
          obstaclePose(0, frame / 60, pose);
          return { bodies: body(tape.entityOf(0), pose.x, 3.15, pose.z) };
        }
      },
    });
    const commands = result.outputs[490].commands.filter(
      (c) => c.tag === 'move-character' && c.val.body === RigidBody.handle[race.entity[0]],
    );
    const last = commands.at(-1);
    expect(last?.tag).toBe('move-character');
    if (last?.tag === 'move-character')
      expect(Math.hypot(last.val.desiredVelocity.x, last.val.desiredVelocity.z)).toBeCloseTo(7);
    expect(race.knockUntil[0]).toBeGreaterThan(490 / 60);
    expect(Math.hypot(race.knockX[0], race.knockZ[0])).toBeCloseTo(7);
  });
});
it('computes every obstacle from time alone', () => {
  const a = { x: 0, y: 0, z: 0, yaw: 0 },
    b = { ...a };
  for (let i = 0; i < MOVERS.length; i += 1) {
    obstaclePose(i, 19, a);
    obstaclePose(i, 70, b);
    obstaclePose(i, 19, b);
    expect(a).toEqual(b);
  }
});
it('jumps approaching each gap, releases after crossing, and ignores safe floor', () => {
  for (const edge of GAP_EDGES) {
    expect(gapJump(edge + 0.5, GAP_EDGES, BOT_JUMP_LEAD)).toBe(true);
    expect(gapJump(edge - 0.1, GAP_EDGES, BOT_JUMP_LEAD)).toBe(false);
  }
  expect(gapJump(0, GAP_EDGES, BOT_JUMP_LEAD)).toBe(false);
});
