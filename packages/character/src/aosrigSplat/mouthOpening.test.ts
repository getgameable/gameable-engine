import { describe, expect, it } from 'vitest';
import {
  capAxisSize,
  inMouthOpening,
  openingFootprintHide,
  mouthNeighbourhood,
  buildMouthOpeningSheet,
  updateMouthOpening,
} from './mouthOpening.js';
import { bandShapes, hiddenLanes, HIDDEN_LANE, type MouthHidden } from './mouthHidden.js';
import type { FaceSplats } from './mouth.js';
import { mouthSheetSources } from './mouthSheetSources.js';

function hidden(rows: number[], kinds: number[]): MouthHidden {
  return {
    count: rows.length,
    plugs: kinds.filter((k) => k === 1).length,
    band: kinds.filter((k) => k === 3).length,
    row: Uint32Array.from(rows),
    kind: Uint8Array.from(kinds),
    upper: Uint32Array.from(rows, () => 0),
    lower: Uint32Array.from(rows, () => 1),
    up: [0, 1, 0],
    forward: [0, 0, 1],
  };
}
function face(positions: number[][], triangles: (number[] | null)[]): FaceSplats {
  const bindings = new Float32Array(positions.length * 28),
    u = new Uint32Array(bindings.buffer);
  triangles.forEach((tri, i) => {
    if (tri) {
      u.set(tri, i * 28 + 8);
      bindings[i * 28 + 11] = 1;
    }
  });
  return {
    count: positions.length,
    bindings,
    position(i, out) {
      out[0] = positions[i][0];
      out[1] = positions[i][1];
      out[2] = positions[i][2];
    },
    opacity() {
      return 1;
    },
  };
}

describe('studio mouth sets reconstructed at load', () => {
  it('keeps fade pairs and adds wide membership only to bound triangles touching the lip region', () => {
    const h = hidden([0, 1, 2], [1, 2, 3]);
    const f = face(
      Array.from({ length: 6 }, () => [0, 0, 0]),
      [[0, 2, 3], [0, 2, 3], [0, 2, 3], [2, 3, 4], [5, 6, 7], null],
    );
    const n = mouthNeighbourhood(h, f, new Float32Array(8 * 3), {
      rim: [2, 3],
      lip: [0, 1],
      vertices: [2, 3],
    });
    expect([...n.row]).toEqual([0, 1, 2, 3]);
    expect([...n.kind]).toEqual([1, 2, 3, 4]);
    expect([...n.wide!]).toEqual([0, 1, 0, 1]);
    expect([...n.upper]).toEqual([0, 0, 0, 2]);
    expect([...n.lower]).toEqual([1, 1, 1, 3]);
    expect(n.capUpper![1]).toBe(2);
    expect(n.capLower![1]).toBe(3);
    expect([...h.kind]).toEqual([1, 2, 3]);
    const records = new Float32Array(6 * 44);
    hiddenLanes(records, 0, 6, n);
    const bits = new Uint32Array(records.buffer);
    expect([0, 1, 2, 3].map((i) => bits[i * 44 + HIDDEN_LANE.band])).toEqual([0, 1, 2, 3]);
    const shapes = bandShapes(
      n,
      (_r, out) => {
        out.set([1, 0, 0, 0]);
      },
      (_r, out) => {
        out.set([0.01, 0.02, 0.03]);
      },
    );
    expect(shapes).toHaveLength(3 * 12);
    const pairAt = shapes[7] * 4;
    expect([...shapes.subarray(pairAt, pairAt + 2)]).toEqual([2, 3]);
  });
});

describe('studio post-J axis cap', () => {
  it('caps projected head-up contribution after a 1.5x deformation and preserves width', () => {
    expect(capAxisSize(0.003 * 1.5, 1, 0.02)).toBeCloseTo(0.001, 12);
    expect(capAxisSize(0.015, 0, 0.02)).toBeCloseTo(0.015, 12);
    expect(capAxisSize(0.04, 0.01, 0.02)).toBeCloseTo(0.02, 12); // share floor .05
    expect(capAxisSize(0.003, -0.5, 0.02)).toBeCloseTo(0.002, 12);
  });
  it('uses the exact 0.5..2 mm smoothstep and sequential band then head-up caps', () => {
    expect(capAxisSize(0.01, 1, 0)).toBe(0.01);
    expect(capAxisSize(0.01, 1, 0.0005)).toBe(0.01);
    expect(capAxisSize(0.01, 1, 0.00125)).toBeCloseTo(0.0055, 12);
    expect(capAxisSize(0.01, 1, 0.002)).toBeCloseTo(0.001, 12);
    expect(capAxisSize(0.01, 1, 0.00125, true)).toBeCloseTo(0.003625, 12);
    expect(capAxisSize(0.01, 0, 0.02, true)).toBeCloseTo(0.0025, 12);
  });
});

describe('studio opening-aware hide', () => {
  it('uses strict 0.5 mm insets, 1 mm minimum gap and interpolated 5 mm front allowance', () => {
    const test = (h: number, d: number) => inMouthOpening(h, d, 0.01, 0, 0.02, 0);
    expect(test(0.005, 0.014)).toBe(true);
    expect(test(0.005, 0.016)).toBe(false);
    expect(test(0.0005, -1)).toBe(false);
    expect(test(0.0095, -1)).toBe(false);
    expect(test(0.000501, -1)).toBe(true);
    expect(test(0.009499, -1)).toBe(true);
    expect(inMouthOpening(0.0004, 0, 0.0008, 0, 0, 0)).toBe(false);
    expect(test(0.005, 0.015)).toBe(true);
  });
  it('builds column pairs, smooths moves, tapers corners, closes at rest and reuses the frame buffer', () => {
    const positions: number[][] = [];
    for (let k = 0; k < 9; k++)
      for (let j = 0; j < 3; j++) positions.push([k * 0.001, 0, 0.01 + j * 0.0001]);
    const h = hidden(
      positions.map((_p, i) => i),
      positions.map(() => 1),
    );
    const s = buildMouthOpeningSheet(
      h,
      face(
        positions,
        positions.map(() => null),
      ),
    );
    expect(s.n).toBe(9);
    const u = new Float32Array(s.upper.length * 3),
      l = new Float32Array(u.length);
    const before = updateMouthOpening(s, u, l);
    expect(before[4]).toBe(before[5]);
    for (let i = 0; i < s.upper.length; i++) {
      u[i * 3 + 1] = 0.005;
      l[i * 3 + 1] = -0.005;
    }
    const after = updateMouthOpening(s, u, l);
    expect(after).toBe(before);
    expect(after[4 + 4 * 4]).toBeCloseTo(0.005, 7);
    expect(after[4 + 4 * 4 + 1]).toBeCloseTo(-0.005, 7);
    expect(after[4] - after[5]).toBeLessThan(after[4 + 4 * 4] - after[4 + 4 * 4 + 1]);
    expect(inMouthOpening(0, 0.01, after[20], after[21], after[22], after[23])).toBe(true);
    u.fill(0);
    l.fill(0);
    updateMouthOpening(s, u, l);
    expect(inMouthOpening(0, 0.01, after[20], after[21], after[22], after[23])).toBe(false);
  });
});

describe('mouth skin motion and dark sheet', () => {
  function setup() {
    const positions: number[][] = [];
    for (let k = 0; k < 9; k++)
      for (let j = 0; j < 3; j++) positions.push([k * 0.001, 0, 0.01 + j * 0.0001]);
    const h = hidden(
      positions.map((_p, i) => i),
      positions.map(() => 1),
    );
    // A skin point above the lips on an unrelated triangle, and a corner point.
    positions.push([0.004, 0.006, 0.01], [-0.003, 0.004, 0.01], [0.004, 0.025, 0.01]);
    const f = face(
      positions,
      positions.map(() => [2, 3, 4]),
    );
    const rest = new Float32Array([
      0.004, 0.001, 0.01, 0.004, -0.001, 0.01, 0.004, 0.006, 0.01, 0.005, 0.006, 0.01, 0.003, 0.006,
      0.01, 0.004, -0.006, 0.01,
    ]);
    const sheet = buildMouthOpeningSheet(h, f);
    const n = mouthNeighbourhood(h, f, rest);
    return { h, f, rest, sheet, n };
  }
  it('finds skin and corners spatially, with same-side displacement weights and a separate hide neighbourhood', () => {
    const { n, rest } = setup();
    const a = [...n.row].indexOf(27),
      b = [...n.row].indexOf(28),
      c = [...n.row].indexOf(29);
    expect([n.kind[a], n.kind[b], n.kind[c]]).toEqual([4, 4, 5]);
    expect([n.wide![a], n.wide![b], n.wide![c]]).toEqual([1, 1, 0]);
    // Hide-only rows keep their original binding.
    expect([...n.motionWeights!.subarray(c * 4, c * 4 + 4)]).toEqual([0, 0, 0, 0]);
    const weights = n.motionWeights!.subarray(a * 4, a * 4 + 4);
    expect(weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    for (let k = 0; k < 4; k++) {
      if (weights[k] > 0) expect(rest[n.motionVertices![a * 4 + k] * 3 + 1]).toBeGreaterThan(0);
    }
    // A rigid 5 mm translation is exactly reproduced; no triangle extrapolation or stretch.
    expect(weights.reduce((sum, w) => sum + w * 0.005, 0)).toBeCloseTo(0.005, 8);
  });
  it('fades motion between 8 and 20 mm from the head, leaving distant points still', () => {
    const { h, rest } = setup();
    const positions: number[][] = [];
    for (let k = 0; k < 9; k++)
      for (let j = 0; j < 3; j++) positions.push([k * 0.001, 0, 0.01 + j * 0.0001]);
    positions.push([0.004, 0.006, 0.026], [0.004, 0.006, 0.035]);
    const f = face(
      positions,
      positions.map(() => [2, 3, 4]),
    );
    const n = mouthNeighbourhood(h, f, rest);
    const a = [...n.row].indexOf(27),
      b = [...n.row].indexOf(28);
    const sum = (i: number) =>
      n.motionWeights!.subarray(i * 4, i * 4 + 4).reduce((a, b) => a + b, 0);
    const t = (0.016 - 0.008) / 0.012;
    expect(sum(a)).toBeCloseTo(1 - t * t * (3 - 2 * t), 5);
    expect(sum(b)).toBe(0);
  });
  it('deals every plug evenly down its column and packs plugs, cap pairs and motion without overlap', () => {
    const { h, sheet, n } = setup();
    n.fill = new Float32Array(n.count * 2);
    n.fillCount = new Uint32Array(n.count);
    for (let i = 0; i < h.count; i++) {
      n.fill[i * 2] = sheet.plugColumn[i];
      n.fill[i * 2 + 1] = sheet.plugFraction[i];
      n.fillCount[i] = sheet.plugCount[i];
      expect(sheet.plugColumn[i]).toBeLessThan(sheet.n);
      expect(sheet.plugFraction[i]).toBeGreaterThan(0);
      expect(sheet.plugFraction[i]).toBeLessThan(1);
    }
    const records = new Float32Array(30 * 44);
    hiddenLanes(records, 0, 30, n);
    const bits = new Uint32Array(records.buffer);
    const table = bandShapes(
      n,
      (_row, out) => {
        out.set([1, 0, 0, 0]);
      },
      (_row, out) => {
        out.set([0.001, 0.002, 0.003]);
      },
    );
    expect(bits[29 * 44 + HIDDEN_LANE.band]).toBe(0);
    const plugAt = (bits[HIDDEN_LANE.band] - 1) * 8;
    expect(table[plugAt + 2]).toBe(sheet.plugCount[0]);
    expect([...table.subarray(plugAt, plugAt + 2)]).toEqual([...n.fill.subarray(0, 2)]);
    const shapeAt = (bits[27 * 44 + HIDDEN_LANE.band] - 1) * 8;
    const pairAt = table[shapeAt + 7] * 4;
    const moveAt = table[pairAt + 2] * 4;
    expect(moveAt).toBeGreaterThan(pairAt);
    expect([...table.subarray(moveAt, moveAt + 4)]).toEqual([
      ...n.motionVertices!.subarray(27 * 4, 28 * 4),
    ]);
    expect([...table.subarray(moveAt + 4, moveAt + 8)]).toEqual([
      ...n.motionWeights!.subarray(27 * 4, 28 * 4),
    ]);
    expect(table.every(Number.isFinite)).toBe(true);
  });
});

describe('sparse sheet columns', () => {
  it('keeps upper/lower identities when pair numbers alternate, smoothing a shared vertical motion across columns', () => {
    const positions: number[][] = [];
    for (let k = 0; k < 12; k++)
      for (let j = 0; j < 5 + (k % 2); j++) positions.push([k * 0.001, j * 0.00001, 0.01]);
    const h = hidden(
      positions.map((_, i) => i),
      positions.map(() => 1),
    );
    for (let i = 0; i < h.count; i++) {
      h.upper[i] = i % 2 ? 11 : 7;
      h.lower[i] = i % 2 ? 3 : 9;
    }
    const s = buildMouthOpeningSheet(
      h,
      face(
        positions,
        positions.map(() => null),
      ),
    );
    const upper = new Float32Array(s.upper.length * 3),
      lower = new Float32Array(upper.length);
    for (let i = 0; i < s.upper.length; i++) {
      upper[i * 3 + 1] = 0.004;
      lower[i * 3 + 1] = -0.012;
    }
    const data = updateMouthOpening(s, upper, lower);
    for (let k = 3; k < 9; k++) {
      expect(data[(k + 1) * 4] - data[(k + 1) * 4 + 1]).toBeCloseTo(0.016, 6);
      expect(data[(k + 1) * 4]).toBeGreaterThan(data[(k + 1) * 4 + 1]);
    }
    for (let i = 0; i < h.count; i++) expect(s.plugCount[i]).toBeGreaterThanOrEqual(5);
  });
});

describe('isolated dark-sheet evidence', () => {
  it('includes a rotated seam needle in sheet pairs without reclassifying live skin', () => {
    const positions: number[][] = [];
    for (let k = 0; k < 9; k++) for (let j = 0; j < 3; j++) positions.push([k * 0.001, 0, 0.01]);
    positions.push([0.004, -0.004, 0.01], [0.004, -0.007, 0.01]);
    const h = hidden(
      positions.map((_, i) => i),
      positions.map((_, i) => (i < 27 ? 1 : 3)),
    );
    const f = face(
      positions,
      positions.map(() => null),
    );
    f.shape = (_row, q, sizes) => {
      // The long local X axis stands vertically, crossing the lip line from below.
      q.set([Math.SQRT1_2, 0, 0, Math.SQRT1_2]);
      sizes.set([0.001, 0.0002, 0.0001]);
    };
    const n = mouthSheetSources(h, f, new Float32Array([0.004, 0.001, 0.01, 0.004, -0.001, 0.01]));
    expect(n.kind[27]).toBe(2);
    expect(n.kind[28]).toBe(3);
    expect(n.band).toBe(1);
    expect(h.kind[27]).toBe(3);
    expect(n.row).toBe(h.row);
    expect([...h.kind.slice(27)]).toEqual([3, 3]);
    expect(h.band).toBe(2);
    expect(n.upper).toBe(h.upper);
    expect(n.lower).toBe(h.lower);
  });
  it('preserves the original list when shapes are unavailable', () => {
    const h = hidden([0, 1], [1, 3]);
    const f = face(
      [
        [0, 0, 0],
        [0, -0.001, 0],
      ],
      [null, null],
    );
    expect(mouthSheetSources(h, f, new Float32Array(6))).toBe(h);
  });
});

describe('opening-only footprint hide', () => {
  it('preserves the 4.4 mm pout and stays off through the studio 6 mm opening pace', () => {
    for (const gap of [0, 0.0044, 0.00599, 0.006]) {
      expect(openingFootprintHide(0, 0, 0.01, gap / 2, -gap / 2, 0, 0)).toBe(0);
    }
    expect(openingFootprintHide(0, 0, 0.001, 0.0035, -0.0035, 0, 0)).toBeCloseTo(0.5, 12);
    expect(openingFootprintHide(0, 0, 0.001, 0.004, -0.004, 0, 0)).toBe(1);
  });
  it('hides only a footprint reaching inside the inset, symmetrically at both lip edges', () => {
    const test = (h: number, radius = 0.001) =>
      openingFootprintHide(h, 0, radius, 0.005, -0.005, 0, 0);
    expect(test(0.006)).toBe(0);
    expect(test(-0.006)).toBe(0);
    expect(test(0.00525)).toBeCloseTo(0.5, 12);
    expect(test(-0.00525)).toBeCloseTo(0.5, 12);
    expect(test(0.005)).toBe(1);
    expect(test(-0.005)).toBe(1);
    expect(test(-0.02)).toBe(0); // lower surface rows outside the footprint keep their opacity
    expect(test(0.02)).toBe(0); // philtrum surface rows outside the footprint also stay
  });
  it('smooths the interpolated front allowance and has no threshold jump', () => {
    const test = (depth: number) => openingFootprintHide(0, depth, 0.001, 0.005, -0.005, 0.002, 0);
    expect(test(0.006)).toBe(0);
    expect(test(0.0055)).toBeCloseTo(0.5, 12);
    expect(test(0.0049)).toBe(1);
    expect(openingFootprintHide(0, 0, 0.001, 0.003000001, -0.003000001, 0, 0)).toBeLessThan(1e-10);
    expect(openingFootprintHide(0.005499999, 0, 0.001, 0.005, -0.005, 0, 0)).toBeLessThan(1e-10);
  });
});
