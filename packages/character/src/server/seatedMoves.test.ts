import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  createSeatedMoveTimer,
  readRidingHeader,
  readRidingTakes,
  type SeatedMoveSaid,
} from './seatedMoves';

const RIDING = new URL('../../../animation/assets/riding-v1.motion.bin', import.meta.url);

describe('moves from the seat on the authority', () => {
  it("reads the riding set's takes from the file's header: the strike's second, the reach, the strike from the hips", () => {
    const header = readRidingHeader(new Uint8Array(readFileSync(RIDING)));
    expect(header.fps).toBe(30);
    const takes = readRidingTakes(header);
    expect(takes.length).toBeGreaterThan(20);
    const kick = takes.find((t) => t.take === 'kick_long_left');
    expect(kick).toBeDefined();
    if (kick === undefined) return;
    expect(kick.move).toBe('kick_long');
    expect(kick.limb).toBe(2);
    expect(kick.toward).toBe('left');
    expect(kick.strikeAt).toBeCloseTo(25 / 30, 5);
    expect(kick.releaseAt).toBeNull();
    expect(kick.doneAt).toBeCloseTo(62 / 30, 5);
    expect(kick.reach).toBe(0.35);
    expect(kick.strikeFromHips).toEqual([-0.707, -0.026, -0.501]);
    expect(kick.free).toBe(false);
    expect(takes.find((t) => t.take === 'kick_long_free_left')?.free).toBe(true);
    expect(() => readRidingHeader(new Uint8Array(20))).toThrow('not a binary motion set');
  });

  it('plays a move as moments on a clock from the hips in the seat frame, bends to a target within reach, says out of range beyond it, and gives up a replaced or unseated move', () => {
    const takes = readRidingTakes(readRidingHeader(new Uint8Array(readFileSync(RIDING))));
    let seated = true;
    const timer = createSeatedMoveTimer({
      takes,
      stepSeconds: 1 / 60,
      seats: {
        riderHips: (entity, out) => {
          if (entity !== 5 || !seated) return false;
          // The hips 1 m up at (10, _, 20), the seat facing +x (a quarter turn about y).
          out.set([10, 1, 20, 0, Math.SQRT1_2, 0, Math.SQRT1_2]);
          return true;
        },
        riderVelocity: (entity, out) => {
          if (entity !== 5 || !seated) return false;
          out.set([12, 0, 0]);
          return true;
        },
      },
    });
    const said: { entity: number; said: SeatedMoveSaid }[] = [];
    const tell = (entity: number, s: SeatedMoveSaid): void => {
      said.push({ entity, said: s });
    };
    // No seat: failed, not seated. An unknown move: failed too.
    expect(
      timer.play(6, { move: 'kick_long', side: 'left', hands: 'hold', rate: 1, hold: false }),
    ).toBe(false);
    expect(
      timer.play(5, { move: 'moonwalk', side: 'left', hands: 'hold', rate: 1, hold: false }),
    ).toBe(false);
    timer.step(tell);
    expect(
      said.map((s) => `${String(s.entity)} ${s.said.kind} ${s.said.name} ${s.said.reason}`),
    ).toEqual(['6 failed kick_long not-seated', '5 failed moonwalk unknown-move']);
    said.length = 0;
    // The long kick to the left, aimed 0.2 m past where the take's strike lands: within reach, the contact is the target.
    // The strike from the hips (right -0.707, up -0.026, ahead -0.501) in a seat facing +x (a quarter turn about y
    // takes +z to +x and +x, the seat's left, to -z): right is +z, ahead is +x: the strike at
    // (10 - 0.501, 0.974, 20 + 0.707)... no: right (-0.707) along +z is -0.707: (10 - 0.501, 0.974, 20 - 0.707).
    const strike = [10 - 0.501, 1 - 0.026, 20 - 0.707];
    const target: [number, number, number] = [strike[0], strike[1], strike[2] + 0.2];
    expect(
      timer.play(5, {
        move: 'kick_long',
        side: 'left',
        hands: 'hold',
        rate: 1,
        hold: false,
        target,
      }),
    ).toBe(true);
    expect(timer.playing(5)).toBe('kick_long');
    for (let i = 0; i < 24; i += 1) timer.step(tell);
    expect(said.map((s) => s.said.kind)).toEqual(['started']);
    expect(said[0].said.limb).toBe(2);
    expect(said[0].said.velocity).toEqual([12, 0, 0]);
    expect(said[0].said.facing).toBeCloseTo(Math.PI / 2, 5);
    for (let i = 0; i < 27; i += 1) timer.step(tell);
    expect(said.map((s) => s.said.kind)).toEqual(['started', 'contact']);
    const contact = said[1].said;
    expect(contact.reason).toBe('');
    expect(contact.amount).toBe(0);
    expect(contact.point.map((v) => Math.round(v * 1000) / 1000)).toEqual(
      target.map((v) => Math.round(v * 1000) / 1000),
    );
    for (let i = 0; i < 80; i += 1) timer.step(tell);
    expect(said.map((s) => s.said.kind)).toEqual(['started', 'contact', 'done']);
    expect(timer.playing(5)).toBeNull();
    said.length = 0;
    // Aimed a metre past the strike (the same take, twice as quick): out of range by 0.65, the limb bent its 0.35 toward it.
    const far: [number, number, number] = [strike[0], strike[1], strike[2] + 1];
    timer.play(5, {
      move: 'kick_long',
      side: 'left',
      hands: 'hold',
      rate: 2,
      hold: false,
      target: far,
    });
    for (let i = 0; i < 30; i += 1) timer.step(tell);
    const out = said.find((s) => s.said.kind === 'contact')?.said;
    expect(out?.reason).toBe('out-of-range');
    expect(out?.amount).toBeCloseTo(0.65, 3);
    expect(out?.point[2]).toBeCloseTo(strike[2] + 0.35, 3);
    // (at twice the rate the strike came by 15 steps)
    expect(said.map((s) => s.said.kind)).toEqual(['started', 'contact']);
    said.length = 0;
    for (const next of [null, target]) {
      expect(
        timer.play(5, {
          move: 'kick_long',
          side: 'left',
          hands: 'hold',
          rate: 1,
          hold: false,
          target: far,
        }),
      ).toBe(true);
      for (let i = 0; i < 30; i += 1) timer.step(tell);
      timer.target(5, null);
      if (next !== null) timer.target(5, next);
      for (let i = 0; i < 30; i += 1) timer.step(tell);
      const updated = said.find((s) => s.said.kind === 'contact')?.said;
      expect(updated).toMatchObject({ reason: '', amount: 0 });
      const expectedPoint = next ?? strike;
      for (const axis of [0, 1, 2] as const) {
        expect(updated?.point[axis]).toBeCloseTo(expectedPoint[axis], 5);
      }
      said.length = 0;
    }
    // Replaced by a punch, then the rider off its seat: both said.
    expect(
      timer.play(5, { move: 'punch', side: 'right', hands: 'hold', rate: 1, hold: false }),
    ).toBe(true);
    seated = false;
    timer.unseated(5);
    timer.step(tell);
    expect(said.map((s) => `${s.said.kind} ${s.said.name} ${s.said.reason}`)).toEqual([
      'failed kick_long replaced',
      'started punch ',
      'failed punch unseated',
    ]);
    expect(timer.stop(5)).toBe(false);
  });
});
