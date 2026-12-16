import { describe, expect, it, vi } from 'vitest';
import { createBundleFaceMapper } from '../aosrigSplat/faceMapper.js';
import { ARKIT_NAMES } from '../rig/arkit/arkitNames.js';
import type { HeadExtLayout } from '../rig/gnm/gnmPack.js';
import { createArkitToGnmMap } from './arkitToGnmDefault.js';
import { DEFAULT_BLINK_ROWS } from './defaultBlinkRows.js';

const layout: HeadExtLayout = {
  dim: 387,
  exprDim: 383,
  gazeDim: 4,
  regions: [
    ['left_eye', 100],
    ['right_eye', 100],
    ['lower_face', 150],
    ['tongue', 32],
    ['pupils', 1],
  ],
  reduced: {},
};
const blinkRows = {
  left: Float32Array.from({ length: layout.exprDim }, (_, i) => (i % 31) - 15),
  right: Float32Array.from({ length: layout.exprDim }, (_, i) => (i % 17) - 8),
};

function weights(...entries: [string, number][]): Float32Array {
  const out = new Float32Array(ARKIT_NAMES.length);
  for (const [name, weight] of entries) out[ARKIT_NAMES.indexOf(name)] = weight;
  return out;
}

function mapFace(
  { dim, map }: ReturnType<typeof createArkitToGnmMap>,
  face: Float32Array,
): Float32Array {
  const out = new Float32Array(dim);
  map(face, out);
  return out;
}

describe('dense fallback blink rows', () => {
  it.each([
    ['EyeBlinkLeft', blinkRows.left],
    ['EyeBlinkRight', blinkRows.right],
  ] as const)('maps %s at full weight to its clamped row', (channel, row) => {
    const mapper = createBundleFaceMapper({ blinkRows }, layout);
    const out = mapFace(mapper, weights([channel, 1]));
    const expected = new Float32Array(layout.dim);
    expected.set(row.map((coefficient) => Math.min(4, Math.max(-4, coefficient))));
    expect(out).toEqual(expected);
  });

  it('keeps other channels and adds weighted rows to them', () => {
    const other = weights(['JawOpen', 0.5], ['EyeSquintLeft', 0.25], ['EyeLookUpRight', 0.5]);
    const fallback = mapFace(createArkitToGnmMap(layout), other);
    const left = new Float32Array(layout.exprDim);
    const right = new Float32Array(layout.exprDim);
    left[209] = 1;
    right[209] = -2;
    const mapper = createBundleFaceMapper({ blinkRows: { left, right } }, layout);
    expect(mapFace(mapper, other)).toEqual(fallback);
    other[ARKIT_NAMES.indexOf('EyeBlinkLeft')] = 0.25;
    other[ARKIT_NAMES.indexOf('EyeBlinkRight')] = 0.5;
    fallback[209] += 0.25 - 1;
    expect(mapFace(mapper, other)).toEqual(fallback);
  });

  it('prefers a package face table', () => {
    const row = new Float32Array(layout.exprDim);
    row[9] = 5;
    const mapper = createBundleFaceMapper(
      {
        blinkRows,
        faceArkit: {
          bytes: new Uint8Array(row.buffer),
          info: {
            src: 'arkit_to_gnm.bin',
            sha256: '0'.repeat(64),
            bytes: row.byteLength,
            version: 1,
            coeffs: row.length,
            channels: ['eyeBlinkLeft'],
            pairs: [],
            gaze: {},
          },
        },
      },
      layout,
    );
    const expected = new Float32Array(layout.dim);
    expected.set(row);
    expect(mapFace(mapper, weights(['EyeBlinkLeft', 1]))).toEqual(expected);
  });

  it('warns once and keeps the fallback for both eyes if either width is wrong', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const mapper = createBundleFaceMapper(
        { blinkRows: { left: blinkRows.left, right: [0] } },
        layout,
      );
      const face = weights(['EyeBlinkLeft', 1], ['EyeBlinkRight', 1]);
      const expected = mapFace(createArkitToGnmMap(layout), face);
      expect(mapFace(mapper, face)).toEqual(expected);
      expect(mapFace(mapper, face)).toEqual(expected);
      expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('383 coefficients'));
    } finally {
      warn.mockRestore();
    }
  });

  it('closes the eyes with the studio rows when the host passes none (a game, an embed)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const mapper = createBundleFaceMapper({}, layout);
      for (const [channel, row] of [
        ['EyeBlinkLeft', DEFAULT_BLINK_ROWS.left],
        ['EyeBlinkRight', DEFAULT_BLINK_ROWS.right],
      ] as const) {
        const expected = new Float32Array(layout.dim);
        expected.set(row.map((coefficient) => Math.min(4, Math.max(-4, coefficient))));
        expect(mapFace(mapper, weights([channel, 1]))).toEqual(expected);
      }
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it('keeps the stopgap, silently, for a head of another width', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const narrow: HeadExtLayout = {
        ...layout,
        dim: 14,
        exprDim: 10,
        regions: [['left_eye', 10]],
      };
      const face = weights(['EyeBlinkLeft', 1], ['EyeBlinkRight', 1]);
      expect(mapFace(createBundleFaceMapper({}, narrow), face)).toEqual(
        mapFace(createArkitToGnmMap(narrow), face),
      );
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});
