import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { FaceSplats } from './mouth.js';
import { bandShapes, hiddenLanes, type MouthHidden } from './mouthHidden.js';
import { mouthNeighbourhood } from './mouthOpening.js';
import { mouthMotionAux, mouthMotionAuxSliced, studioMouthDonors } from './mouthMotion.js';

describe('studio mouth displacement donors', () => {
  it('normalizes four inverse squared distances, retaining neutral skin on either side', () => {
    const { vertices, weights } = studioMouthDonors(
      [0, 0, 0],
      [0.001, 0, 0, 0.002, 0, 0, 0.003, 0, 0, 0.004, 0, 0, 0.005, 0, 0],
      [1, 5, 1, 5, 5],
      4,
    );
    expect([...vertices]).toEqual([0, 1, 2, 3]);
    const raw = [1, 2, 3, 4].map((mm) => 1 / ((mm / 1000) ** 2 + 1e-6));
    const sum = raw.reduce((a, b) => a + b, 0);
    expect(weights).toEqual(Float32Array.from(raw, (w) => w / sum));
    expect([...weights].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });

  it.each([4, 8])(
    'rejects the opposite lip after selecting twelve candidates (side %s)',
    (side) => {
      const rest = Array.from({ length: 13 }, (_, k) => [(k + 1) / 1000, 0, 0]).flat();
      const opposite = side === 4 ? 9 : 5;
      const kinds = Array.from({ length: 13 }, (_, k) => (k < 12 ? opposite : side | 1));
      const { weights } = studioMouthDonors([0, 0, 0], rest, kinds, side);
      // The thirteenth is legal but never pulled in to replace rejected candidates.
      expect([...weights]).toEqual([0, 0, 0, 0]);
      kinds[10] = side | 1;
      const donors = studioMouthDonors([0, 0, 0], rest, kinds, side);
      expect(donors.vertices[0]).toBe(10);
      expect(donors.weights[0]).toBe(1); // Fade reads the original 1 mm nearest distance.
    },
  );

  it.each([
    [0.008, 1],
    [0.014, 0.5],
    [0.02, 0],
    [0.025, 0],
  ])(
    'fades displacement at %s metres to %s, without renormalizing away the fade',
    (distance, fade) => {
      const { weights } = studioMouthDonors([0, 0, 0], [distance, 0, 0], [1], 4);
      expect(weights[0]).toBeCloseTo(fade, 6);
      expect([...weights].slice(1)).toEqual([0, 0, 0]);
    },
  );

  it('keeps both lips eligible outside the spatial mouth region', () => {
    const { vertices, weights } = studioMouthDonors(
      [0, 0, 0],
      [0.001, 0, 0, 0.002, 0, 0],
      [5, 9],
      0,
    );
    expect([...vertices].slice(0, 2)).toEqual([0, 1]);
    expect(weights[0]).toBeCloseTo(5 / 7);
    expect(weights[1]).toBeCloseTo(2 / 7);
  });

  it('excludes interior and mismatched eye donors, and returns finite zeros when none survive', () => {
    const donors = studioMouthDonors([0, 0, 0], [0, 0, 0, 0.001, 0, 0, 0.002, 0, 0], [0, 1, 2], 4);
    expect(donors.vertices[0]).toBe(1);
    expect([...donors.weights]).toEqual([1, 0, 0, 0]);
    expect([...studioMouthDonors([0, 0, 0], [0, 0, 0], [0], 4).weights]).toEqual([0, 0, 0, 0]);
  });
});

function fixture() {
  const positions = [
    [0, 0, 0],
    [0.003, 0, 0],
    [0.001, 0.002, 0],
    [0.002, -0.002, 0],
    [0.001, 0.016, 0],
    [0.001, 0.06, 0],
    [0, 0, 0],
    [0, 0, 0],
    [0.003, 0, 0],
    [0.003, 0, 0],
  ];
  const rest = new Float32Array([
    0, 0.001, 0, 0, -0.001, 0, 0.003, 0.001, 0, 0.003, -0.001, 0, 0.001, 0.016, 0, 0.001, 0.06, 0,
  ]);
  const bindings = new Float32Array(positions.length * 28);
  const words = new Uint32Array(bindings.buffer);
  for (let i = 0; i < positions.length; i++) {
    bindings[i * 28 + 11] = 0.5;
    words.set(i < 4 ? [0, 1, 2] : [4, 4, 4], i * 28 + 8);
  }
  const face: FaceSplats = {
    count: positions.length,
    bindings,
    position(i, out) {
      for (let k = 0; k < 3; k++) out[k] = positions[i][k];
    },
    opacity: () => 1,
  };
  const original: MouthHidden = {
    count: 8,
    plugs: 6,
    band: 1,
    up: [0, 1, 0],
    forward: [0, 0, 1],
    row: new Uint32Array([0, 1, 6, 7, 8, 9, 2, 3]),
    kind: new Uint8Array([1, 1, 1, 1, 1, 1, 2, 3]),
    upper: new Uint32Array([0, 2, 0, 0, 2, 2, 0, 2]),
    lower: new Uint32Array([1, 3, 1, 1, 3, 3, 1, 3]),
  };
  const hidden = mouthNeighbourhood(original, face, rest);
  const shapes = bandShapes(
    hidden,
    (_row, out) => {
      out.set([1, 0, 0, 0]);
    },
    (_row, out) => {
      out.set([0.002, 0.003, 0.001]);
    },
  );
  const aux = new Float32Array(rest.length + shapes.length);
  aux.set(rest);
  aux.set(shapes, rest.length);
  return { hidden, face, rest, aux };
}

describe('mouth motion experiment isolation', () => {
  it.each([undefined, 'frame'] as const)(
    'keeps round-6 aux and packed skin bytes for %s',
    (mode) => {
      const { hidden, face, rest, aux } = fixture();
      const records = new Float32Array(face.count * 44);
      hiddenLanes(records, 0, face.count, hidden);
      const before = records.slice();
      const result = mouthMotionAux(aux, mode, hidden, face, rest);
      expect(result.at).toBe(0);
      expect(result.data).toBe(aux);
      hiddenLanes(records, 0, face.count, hidden);
      expect(new Uint8Array(records.buffer)).toEqual(new Uint8Array(before.buffer));
      // Frozen from the round-6 helpers, covering rest, kinds, pairs, caps and old motion tables.
      expect(createHash('sha256').update(aux).update(records).digest('hex')).toBe(
        'bde15d20c199b4f0ff4fed8421616ab3e5975577469f65a2bd74af746bff0c24',
      );
    },
  );

  it('adds motion for uncapped surfaces without changing any existing skin/visibility/cap metadata', () => {
    const { hidden, face, rest, aux } = fixture();
    expect(hidden.row).toContain(4);
    const i = hidden.row.indexOf(4);
    expect(hidden.kind[i]).toBe(5);
    expect(hidden.wide![i]).toBe(0);
    const snapshot = structuredClone(hidden);
    const records = new Float32Array(face.count * 44);
    hiddenLanes(records, 0, face.count, hidden);
    const before = records.slice();
    const result = mouthMotionAux(aux, 'studio', hidden, face, rest, new Uint8Array(6).fill(1));
    expect(result.at).toBe(aux.length);
    expect(result.data.subarray(0, aux.length)).toEqual(aux);
    const lookup = result.data.subarray(result.at + 1, result.at + 1 + face.count);
    expect(lookup[0]).toBe(0);
    expect(lookup[1]).toBe(0); // Plugs keep their sheet motion.
    for (const row of [2, 3, 4]) expect(lookup[row]).toBeGreaterThan(0);
    expect(lookup[5]).toBe(0); // Outside the mouth neighbourhood.
    expect(hidden).toEqual(snapshot);
    hiddenLanes(records, 0, face.count, hidden);
    expect(records).toEqual(before);
    const donorAt = result.at + lookup[4];
    expect(result.data.subarray(donorAt + 4, donorAt + 8).reduce((a, b) => a + b, 0)).toBeCloseTo(
      1,
    );
  });
});

describe('mouth motion in slices', () => {
  it('gives the same floats as in one go', async () => {
    const { hidden, face, rest, aux } = fixture();
    const kinds = new Uint8Array(6).fill(1);
    const whole = mouthMotionAux(aux, 'studio', hidden, face, rest, kinds);
    const sliced = await mouthMotionAuxSliced(
      async () => {},
      aux,
      'studio',
      hidden,
      face,
      rest,
      kinds,
    );
    expect(sliced.at).toBe(whole.at);
    expect(sliced.data).toEqual(whole.data);
  });
});
