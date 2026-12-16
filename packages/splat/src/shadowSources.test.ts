import { Object3D } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  checkShadowSources,
  readShadowSources,
  setShadowSourcesOf,
  shadowSourcesOf,
  shadowSourceTiles,
  writeShadowSources,
  type SplatShadowSource,
} from './shadowSources.js';

const SPOT: SplatShadowSource = {
  type: 'spot',
  position: [1, 3, -2],
  direction: [0, -1, 0],
  angle: 0.5,
  range: 10,
  softness: 0.3,
  strength: 0.6,
};
const SUN: SplatShadowSource = { type: 'sun', direction: [0, -1, 0], softness: 0, strength: 1 };
const POINT: SplatShadowSource = {
  type: 'point',
  position: [0, 2, 0],
  range: 4,
  softness: 1,
  strength: 0.4,
};

describe('shadow sources files', () => {
  it('writes and reads back every kind', () => {
    const file = readShadowSources(writeShadowSources([SPOT, SUN, POINT]));
    expect(file).toEqual({ version: 1, sources: [SPOT, SUN, POINT] });
  });

  it('normalises directions and drops unknown fields', () => {
    const [spot] = checkShadowSources([{ ...SPOT, direction: [0, -4, 0], extra: 1 }]);
    expect(spot).toEqual(SPOT);
  });

  it('counts a point as six tiles, a spot or sun as one', () => {
    expect([SPOT, SUN, POINT].map(shadowSourceTiles)).toEqual([1, 1, 6]);
  });

  it.each([
    [{ ...SPOT, angle: 0 }, 'sources[0].angle'],
    [{ ...SPOT, angle: Math.PI / 2 }, 'sources[0].angle'],
    [{ ...SPOT, range: 0 }, 'sources[0].range'],
    [{ ...SPOT, direction: [0, 0, 0] }, 'sources[0].direction'],
    [{ ...SPOT, position: [0, Number.NaN, 0] }, 'sources[0].position'],
    [{ ...SUN, strength: 1.5 }, 'sources[0].strength'],
    [{ ...SUN, softness: -0.1 }, 'sources[0].softness'],
    [{ ...POINT, type: 'area' }, 'sources[0].type'],
    [null, 'sources[0]'],
  ])('refuses a source out of range (%#), naming where', (source, path) => {
    expect(() => checkShadowSources([source])).toThrow(path);
  });

  it('refuses more than sixteen tiles or eight sources', () => {
    expect(() => checkShadowSources([POINT, POINT, SPOT, SPOT, SPOT, SPOT])).not.toThrow();
    expect(() => checkShadowSources([POINT, POINT, POINT])).toThrow('18 depth-map tiles');
    expect(() => checkShadowSources(Array.from({ length: 9 }, () => SUN))).toThrow('at most 8');
  });

  it('refuses a file that is not JSON, or not version 1', () => {
    expect(() => readShadowSources('{')).toThrow(RangeError);
    expect(() => readShadowSources({ version: 2, sources: [] })).toThrow('version');
    expect(() => readShadowSources({ version: 1 })).toThrow('sources must be an array');
  });

  it('keeps sources on a splat object for whoever runs the shadows', () => {
    const object = new Object3D();
    expect(shadowSourcesOf(object)).toEqual([]);
    setShadowSourcesOf(object, [SPOT]);
    expect(shadowSourcesOf(object)).toEqual([SPOT]);
    setShadowSourcesOf(object, []);
    expect(shadowSourcesOf(object)).toEqual([]);
  });
});
