/**
 * The lossless WebP decoder against libwebp: synthetic images that exercise every part of the
 * format (fixtures/README.md), byte for byte; and, opt-in, real SOG images against libwebp's own
 * decode of them (`GAMEABLE_WEBP_DIR` = a folder of `.webp`, `GAMEABLE_WEBP_TRUTH` = the same names as raw
 * `.rgba`).
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { decodeWebpLossless, isLosslessWebp } from './webp.js';

interface Fixture {
  width: number;
  height: number;
  sha256: string;
  webp: string;
}

const fixtures = JSON.parse(
  readFileSync(new URL('./fixtures/webp-lossless.json', import.meta.url), 'utf8'),
) as Record<string, Fixture>;

describe('decodeWebpLossless', () => {
  for (const [name, fixture] of Object.entries(fixtures)) {
    it(`decodes "${name}" exactly as libwebp does`, () => {
      const bytes = new Uint8Array(Buffer.from(fixture.webp, 'base64'));
      expect(isLosslessWebp(bytes)).toBe(true);
      const image = decodeWebpLossless(bytes);
      expect(image.width).toBe(fixture.width);
      expect(image.height).toBe(fixture.height);
      expect(createHash('sha256').update(image.data).digest('hex')).toBe(fixture.sha256);
    });
  }

  it('refuses what is not a lossless WebP', () => {
    expect(isLosslessWebp(new Uint8Array(32))).toBe(false);
    expect(() => decodeWebpLossless(new Uint8Array(32))).toThrow(/not a RIFF/);
    const bytes = new Uint8Array(Buffer.from(fixtures.noise.webp, 'base64'));
    expect(() => decodeWebpLossless(bytes.subarray(0, 60))).toThrow();
  });
});

const dir = process.env.GAMEABLE_WEBP_DIR ?? '';
const truth = process.env.GAMEABLE_WEBP_TRUTH ?? '';
describe.skipIf(dir === '' || truth === '')('decodeWebpLossless on real SOG images', () => {
  it('matches libwebp on every image of the folder', () => {
    const names = readdirSync(dir).filter((n) => n.endsWith('.webp'));
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      const rgba = join(truth, name.replace(/\.webp$/, '.rgba'));
      if (!existsSync(rgba)) continue;
      const started = performance.now();
      const image = decodeWebpLossless(new Uint8Array(readFileSync(join(dir, name))));
      const ms = performance.now() - started;
      const want = new Uint8Array(readFileSync(rgba));
      expect(image.data.length).toBe(want.length);
      let mismatched = 0;
      for (let i = 0; i < want.length; i += 1) if (image.data[i] !== want[i]) mismatched += 1;
      console.log(
        `${name}: ${String(image.width)} x ${String(image.height)} in ${ms.toFixed(0)} ms, ${String(mismatched)} bytes differ`,
      );
      expect(mismatched).toBe(0);
    }
  });
});
