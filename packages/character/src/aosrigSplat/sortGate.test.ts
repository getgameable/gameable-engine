import { describe, expect, it } from 'vitest';

import { WEBGPU_SORT_GATE, createSortGate } from './sortGate.js';

const identity = (joints: number): Float32Array => {
  const m = new Float32Array(joints * 16);
  for (let j = 0; j < joints; j++) for (const k of [0, 5, 10, 15]) m[j * 16 + k] = 1;
  return m;
};

describe('the WebGPU sort gate', () => {
  it('sorts the first frame, then not again for a still pose until the order is old', () => {
    const gate = createSortGate();
    const bones = identity(3),
      controls = new Float32Array(4),
      open = new Float32Array(2);
    expect(gate.due(bones, controls, open, 0)).toBe(true);
    expect(gate.due(bones, controls, open, 16)).toBe(false);
    expect(gate.due(bones, controls, open, WEBGPU_SORT_GATE.maxAgeMs - 1)).toBe(false);
    expect(gate.due(bones, controls, open, WEBGPU_SORT_GATE.maxAgeMs + 1)).toBe(true);
  });

  it('sorts when a joint turns or moves past the gate, not for a sway under it or a whole-body move', () => {
    const gate = createSortGate();
    const controls = new Float32Array(4),
      open = new Float32Array(2);
    const rest = identity(3);
    gate.due(rest, controls, open, 0);
    const sway = rest.slice();
    sway[1] = WEBGPU_SORT_GATE.rotation / 2;
    sway[16 + 13] = WEBGPU_SORT_GATE.positionM / 2;
    expect(gate.due(sway, controls, open, 10)).toBe(false);
    const walked = rest.slice();
    for (let j = 0; j < 3; j++) walked[j * 16 + 12] = 0.5;
    expect(gate.due(walked, controls, open, 20)).toBe(false);
    const turned = rest.slice();
    turned[16 + 2] = WEBGPU_SORT_GATE.rotation * 1.5;
    expect(gate.due(turned, controls, open, 30)).toBe(true);
    const moved = turned.slice();
    moved[32 + 14] = WEBGPU_SORT_GATE.positionM * 2;
    expect(gate.due(moved, controls, open, 40)).toBe(true);
  });

  it('sorts when the face moves: an expression control or the lips opening', () => {
    const gate = createSortGate();
    const bones = identity(2),
      controls = new Float32Array(4),
      open = new Float32Array(2);
    gate.due(bones, controls, open, 0);
    const smile = controls.slice();
    smile[2] = WEBGPU_SORT_GATE.control * 2;
    expect(gate.due(bones, smile, open, 10)).toBe(true);
    const parted = open.slice();
    parted[0] = WEBGPU_SORT_GATE.openM * 2;
    expect(gate.due(bones, smile, parted, 20)).toBe(true);
    expect(gate.due(bones, smile, parted, 30)).toBe(false);
  });

  it('owes an order for a move under the gate until it is made, so a caller skipping still frames can pay it', () => {
    const gate = createSortGate();
    const controls = new Float32Array(4),
      open = new Float32Array(2);
    const rest = identity(2);
    gate.due(rest, controls, open, 0);
    expect(gate.pending).toBe(false);
    const sway = rest.slice();
    sway[1] = WEBGPU_SORT_GATE.rotation / 2;
    expect(gate.due(sway, controls, open, 10)).toBe(false);
    expect(gate.pending).toBe(true);
    // the pose then stands still: the caller asks again only while one is owed, and gets it at the max age
    expect(gate.due(sway, controls, open, WEBGPU_SORT_GATE.maxAgeMs + 1)).toBe(true);
    expect(gate.pending).toBe(false);
  });
});
