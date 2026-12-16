import { KEY_WORDS } from '@gameable/sdk/keycodes';
import { describe, expect, it } from 'vitest';

import { FrameKind, INPUT_FRAME_BYTES } from './constants.js';
import { decodeInput, encodeInput } from './InputCodec.js';
import type { InputSnapshotLike, MutableInputSnapshot } from './types.js';

function blank(): MutableInputSnapshot {
  return {
    down: new Uint32Array(KEY_WORDS),
    pressed: new Uint32Array(KEY_WORDS),
    released: new Uint32Array(KEY_WORDS),
    mods: { shift: false, ctrl: false, alt: false, meta: false, capsLock: false, numLock: false },
    mouse: { dx: 0, dy: 0, wheel: 0, buttons: 0, pressed: 0, released: 0 },
    control: { yaw: 0, pitch: 0, moveX: 0, moveY: 0, spawn: 0 },
    focused: false,
  };
}

function sample(): InputSnapshotLike {
  const s = blank();
  s.down.fill(0xffffffff);
  for (let i = 0; i < KEY_WORDS; i += 1) {
    s.pressed[i] = (0x80000001 + i) >>> 0;
    s.released[i] = (0x12345678 * (i + 1)) >>> 0;
  }
  Object.assign(s.mods, { shift: true, ctrl: false, alt: true, meta: true, numLock: true });
  Object.assign(s.mouse, { dx: -120, dy: 37, wheel: -3, buttons: 5, pressed: 4, released: 2 });
  s.focused = true;
  return s;
}

const buffer = new ArrayBuffer(256);
const view = new DataView(buffer);

describe('encodeInput / decodeInput', () => {
  it('writes the documented frame size, little-endian, kind first', () => {
    const written = encodeInput(view, 0x01020304, sample());
    expect(written).toBe(INPUT_FRAME_BYTES);
    const bytes = new Uint8Array(buffer, 0, written);
    expect(bytes[0]).toBe(FrameKind.INPUT);
    expect(Array.from(bytes.subarray(1, 5))).toEqual([4, 3, 2, 1]);
  });

  it('round-trips every key bit, negative dx and a wheel of -3', () => {
    const source = sample();
    const written = encodeInput(view, 77, source);
    const into = blank();
    const header = decodeInput(new Uint8Array(buffer, 0, written), into);
    expect(header).toEqual({ seq: 77 });
    expect(Array.from(into.down)).toEqual(Array.from(source.down));
    expect(Array.from(into.pressed)).toEqual(Array.from(source.pressed));
    expect(Array.from(into.released)).toEqual(Array.from(source.released));
    expect(into.mods).toEqual({ ...source.mods, capsLock: false });
    expect(into.mouse).toEqual(source.mouse);
    expect(into.focused).toBe(true);
  });

  it('rounds and clamps the mouse to its wire widths', () => {
    const source = blank();
    Object.assign(source.mouse, { dx: 1e6, dy: -1e6, wheel: -999, buttons: 0x1ff });
    const into = blank();
    decodeInput(new Uint8Array(buffer, 0, encodeInput(view, 1, source)), into);
    expect(into.mouse).toMatchObject({ dx: 32767, dy: -32768, wheel: -128, buttons: 0xff });
  });

  it('returns 0 and writes nothing when the buffer is too small', () => {
    const small = new DataView(new ArrayBuffer(INPUT_FRAME_BYTES - 1));
    expect(encodeInput(small, 1, sample())).toBe(0);
    expect(new Uint8Array(small.buffer).every((b) => b === 0)).toBe(true);
  });

  it('returns null for a truncated frame, a long one and an unknown kind', () => {
    const written = encodeInput(view, 9, sample());
    const into = blank();
    expect(decodeInput(new Uint8Array(buffer, 0, written - 1), into)).toBeNull();
    expect(decodeInput(new Uint8Array(buffer, 0, written + 1), into)).toBeNull();
    expect(decodeInput(new Uint8Array(0), into)).toBeNull();
    const wrongKind = new Uint8Array(buffer.slice(0, written));
    wrongKind[0] = 7;
    expect(decodeInput(wrongKind, into)).toBeNull();
    wrongKind[0] = FrameKind.ROWS;
    expect(decodeInput(wrongKind, into)).toBeNull();
  });

  it('returns null rather than write into key arrays that are too short', () => {
    const written = encodeInput(view, 9, sample());
    const into = { ...blank(), down: new Uint32Array(KEY_WORDS - 1) };
    expect(decodeInput(new Uint8Array(buffer, 0, written), into)).toBeNull();
  });

  it('reads a frame that does not start at its buffer offset 0', () => {
    const written = encodeInput(new DataView(buffer, 3), 5, sample());
    const into = blank();
    expect(decodeInput(new Uint8Array(buffer, 3, written), into)?.seq).toBe(5);
  });
});

describe('control wire contract', () => {
  it('round trips control and seq at the specified little-endian offsets', () => {
    const src = blank();
    Object.assign(src.control, { yaw: 1.25, pitch: -0.5, moveX: 0.5, moveY: -1, spawn: 65535 });
    expect(encodeInput(view, 123, src)).toBe(125);
    expect(view.getFloat32(111, true)).toBe(1.25);
    expect(view.getFloat32(115, true)).toBe(-0.5);
    expect(view.getInt16(119, true)).toBe(16384);
    expect(view.getInt16(121, true)).toBe(-32767);
    expect(view.getUint16(123, true)).toBe(65535);
    const got = blank();
    expect(decodeInput(new Uint8Array(buffer, 0, 125), got)).toEqual({ seq: 123 });
    expect(got.control).toEqual({ ...src.control, moveX: 16384 / 32767 });
  });

  it.each([
    [-Math.PI, 10, 2, -2, 65537, Math.fround(Math.PI), Math.fround(Math.PI / 2), 1, -1, 1],
    [
      5 * Math.PI,
      -10,
      -0.5,
      0.5,
      -1,
      Math.fround(Math.PI),
      Math.fround(-Math.PI / 2),
      -16383 / 32767,
      16384 / 32767,
      65535,
    ],
    [NaN, Infinity, -Infinity, NaN, NaN, 0, 0, 0, 0, 0],
    [Infinity, NaN, Infinity, -Infinity, 0, 0, 0, 0, 0, 0],
    [-Math.PI / 2, 0, 0, 0, 0, Math.fround(-Math.PI / 2), 0, 0, 0, 0],
  ])(
    'normalizes control (%s, %s, %s, %s, %s)',
    (yaw, pitch, moveX, moveY, spawn, y, p, x, m, g) => {
      const src = blank();
      Object.assign(src.control, { yaw, pitch, moveX, moveY, spawn });
      const got = blank();
      decodeInput(new Uint8Array(buffer, 0, encodeInput(view, 1, src)), got);
      expect(got.control).toEqual({ yaw: y, pitch: p, moveX: x, moveY: m, spawn: g });
    },
  );

  it('defaults absent control to zeros and rejects the old 111-byte frame without writes', () => {
    const src: InputSnapshotLike = { ...blank(), control: undefined };
    const got = blank();
    got.control.yaw = 2;
    encodeInput(view, 1, src);
    expect(decodeInput(new Uint8Array(buffer, 0, 111), got)).toBeNull();
    expect(got.control.yaw).toBe(2);
    decodeInput(new Uint8Array(buffer, 0, 125), got);
    expect(got.control).toEqual({ yaw: 0, pitch: 0, moveX: 0, moveY: 0, spawn: 0 });
  });
});
