/**
 * The SOG reader against PlayCanvas's own decode of a real file. Opt-in: the real file is a cut of a
 * CC BY-SA scene and stays out of the repository, so this runs only when `GAMEABLE_SOG_CUT` names a folder
 * holding:
 *
 * - `cut.sog`: the cut (made by a script outside the repository: the first gaussians of one tile,
 *   its higher bands' centroids reduced to the ones used);
 * - `playcanvas-expected.json`: PlayCanvas 2.22.2's `GSplatSogIterator` run in node on the cut's
 *   texels as libwebp decodes them.
 *
 * The cut's webp files go through the engine's own decoder (`webp.ts`) here, so this proves the
 * image decode and the SOG decode together.
 *
 * ```sh
 * GAMEABLE_SOG_CUT=/path/to/cut4096 npx vitest run packages/splat/src/sog/sog.playcanvas.test.ts
 * ```
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { writeCovariance } from 'three/addons/utils/GaussianSplatUtils.js';

import { parseSplat } from '../static.js';

const folder = process.env.GAMEABLE_SOG_CUT;

interface Expected {
  count: number;
  shBands: number;
  position: number[];
  rotationXYZW: number[];
  logScale: number[];
  color: number[];
  sh: number[];
}

describe.skipIf(folder === undefined || folder === '')('SOG decode against PlayCanvas', () => {
  it('decodes every gaussian of the cut as PlayCanvas does', async () => {
    const root = folder ?? '';
    const expected = JSON.parse(
      readFileSync(join(root, 'playcanvas-expected.json'), 'utf8'),
    ) as Expected;
    const meta = JSON.parse(readFileSync(join(root, 'cut', 'meta.json'), 'utf8')) as {
      means: { files: string[] };
    };
    const bytes = readFileSync(join(root, 'cut.sog'));
    const asset = await parseSplat(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      'cut.sog',
      'auto',
    );
    expect(meta.means.files.length).toBe(2);
    expect(asset.count).toBe(expected.count);
    expect(asset.shDegree).toBe(expected.shBands);

    const position = asset.geometry.getAttribute('position');
    const covariance = asset.geometry.getAttribute('covariance');
    const color = asset.geometry.getAttribute('color').array as Uint8Array;
    const bands = [1, 2, 3].map(
      (b) => asset.geometry.getAttribute(`sphericalHarmonics${String(b)}`).array as Uint32Array,
    );
    const cov = new Float32Array(6);
    const clamp = new Uint8ClampedArray(1);
    let worstPosition = 0;
    for (let i = 0; i < expected.count; i += 1) {
      for (let a = 0; a < 3; a += 1) {
        worstPosition = Math.max(
          worstPosition,
          Math.abs(position.getComponent(i, a) - expected.position[i * 3 + a]),
        );
      }
      const q = expected.rotationXYZW.slice(i * 4, i * 4 + 4);
      const s = expected.logScale.slice(i * 3, i * 3 + 3).map(Math.exp);
      writeCovariance(cov, 0, s[0], s[1], s[2], q[0], q[1], q[2], q[3]);
      for (let k = 0; k < 6; k += 1) expect(covariance.getComponent(i, k)).toBe(cov[k]);
      for (let a = 0; a < 4; a += 1) {
        clamp[0] = expected.color[i * 4 + a] * 255;
        expect(color[i * 4 + a]).toBe(clamp[0]);
      }
      // PlayCanvas's sh[channel * 15 + k] against three's band words, coefficient-major, rgb inside
      for (let k = 0; k < 15; k += 1) {
        const band = k < 3 ? 0 : k < 8 ? 1 : 2;
        const kb = band === 0 ? k : band === 1 ? k - 3 : k - 8;
        const words = [3, 4, 6][band];
        const packed = new Uint8Array(bands[band].buffer, i * words * 4, words * 4);
        for (let j = 0; j < 3; j += 1) {
          clamp[0] = expected.sh[i * 45 + j * 15 + k] * 128 + 128;
          expect(packed[kb * 3 + j]).toBe(clamp[0]);
        }
      }
    }
    // the same float: both store the same double into a Float32Array
    expect(worstPosition).toBe(0);
  });
});
