import { describe, expect, it } from 'vitest';
import { TOUCH_PAD_INDEX } from '@gameable/sdk/keycodes';
import { createInputSnapshot } from '@gameable/wasm-host';

import { createGuest, defineGame, type InputState } from '@gameable/sdk';
import { createInputState, createMockHost } from '@gameable/test-harness';
import { INPUT_FRAME_BYTES } from '../protocol/constants';
import { InputCodec } from '../protocol/InputCodec';
import { RoomPlayer } from '../server/room/RoomPlayer';
import { prepareLookInput } from './prepareLookInput';

function wire(snapshot: ReturnType<typeof createInputSnapshot>) {
  const codec = new InputCodec();
  const buffer = new DataView(new ArrayBuffer(INPUT_FRAME_BYTES));
  const decoded = new RoomPlayer(0, 'test', 'test', 'test', 0).pending;
  codec.decode(new Uint8Array(buffer.buffer, 0, codec.encode(buffer, 1, snapshot)), decoded);
  return decoded;
}

function lookYaw(input: InputState): number {
  let yaw = 0;
  const guest = createGuest(
    createMockHost(),
    defineGame({
      player: { sensitivity: 1 },
      update: (ctx) => {
        yaw = ctx.camera.look.yaw;
      },
    }),
  );
  guest.init({ seed: 1, fixedHz: 60, viewportWidth: 1, viewportHeight: 1, devMode: true });
  guest.tick({
    frame: 0,
    dt: 1 / 60,
    elapsed: 0,
    input,
    bodies: new Float32Array(0),
    contacts: [],
    events: [],
    players: [],
  });
  guest.shutdown();
  return yaw;
}

describe('prepareLookInput', () => {
  it('drops unlocked desktop motion before coalescing it with a locked frame', () => {
    const snapshot = createInputSnapshot();
    const seat = new RoomPlayer(0, 'test', 'test', 'test', 0);
    snapshot.mouse.dx = 1000;
    prepareLookInput(snapshot);
    seat.absorb(1, wire(snapshot));
    snapshot.mouse.locked = true;
    snapshot.mouse.dx = 12;
    prepareLookInput(snapshot);
    seat.absorb(2, wire(snapshot));
    expect(seat.pending.mouse.dx).toBe(12);
    expect(snapshot.mouse.dx).toBe(12);
  });

  it('gives prediction and the wire identical fractional, clamped and non-finite deltas', () => {
    for (const delta of [0.49, 0.51, -0.51, 1e6, -1e6, Number.NaN, Infinity]) {
      const snapshot = createInputSnapshot();
      snapshot.mouse.locked = true;
      snapshot.mouse.dx = snapshot.mouse.dy = delta;
      prepareLookInput(snapshot);
      const remote = wire(snapshot);
      expect(snapshot.mouse.dx).toBe(remote.mouse.dx);
      expect(snapshot.mouse.dy).toBe(remote.mouse.dy);
    }
  });

  it('applies the SDK touch look gain once, leaving the host input unchanged', () => {
    const raw = createInputState();
    raw.mouse.locked = false;
    raw.mouse.buttons = 1;
    raw.mouse.dx = 12;
    raw.gamepads = [
      {
        index: TOUCH_PAD_INDEX,
        connected: true,
        buttons: 0,
        pressed: 0,
        released: 0,
        axes: new Float32Array(6),
      },
    ];
    const gain = -lookYaw(raw) / raw.mouse.dx;
    const snapshot = createInputSnapshot();
    Object.assign(snapshot.mouse, raw.mouse);
    snapshot.gamepads = raw.gamepads;
    prepareLookInput(snapshot);
    expect(snapshot.mouse.dx).toBe(Math.round(raw.mouse.dx * gain));
    expect(wire(snapshot).mouse.dx).toBe(snapshot.mouse.dx);
    expect(snapshot.mouse.locked).toBe(true);
    expect(raw.mouse.locked).toBe(false);
    expect(raw.mouse.dx).toBe(12);
    expect(lookYaw({ ...raw, mouse: snapshot.mouse })).toBe(-snapshot.mouse.dx);
  });
});
