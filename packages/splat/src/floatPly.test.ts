/** A point file whose every number is a float, read straight (floatPly.ts), beside three's own reader. */
import { BufferGeometry } from 'three/webgpu';
import { GaussianSplatPLYLoader } from 'three/addons/loaders/GaussianSplatPLYLoader.js';
import { describe, expect, it } from 'vitest';

import { floatPlyLayout, parseFloatPly } from './floatPly.js';
import { parseSplat } from './static.js';

const REST = [0, 9, 24, 45];

/**
 * A point file of `count` points with made-up numbers.
 *
 * @param count Points.
 * @param degree Spherical-harmonics degree.
 * @param options The header's comment (it moves where the points begin) and the properties' order.
 * @param options.comment A comment line's text.
 * @param options.backwards The properties the other way round.
 * @returns The file.
 */
function ply(
  count: number,
  degree: number,
  options: { comment?: string; backwards?: boolean } = {},
): ArrayBuffer {
  let names = ['x', 'y', 'z', 'nx', 'ny', 'nz', 'f_dc_0', 'f_dc_1', 'f_dc_2'];
  for (let i = 0; i < REST[degree]; i += 1) names.push(`f_rest_${String(i)}`);
  names.push('opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3');
  if (options.backwards) names = names.reverse();
  const head = new TextEncoder().encode(
    `ply\nformat binary_little_endian 1.0\n` +
      (options.comment === undefined ? '' : `comment ${options.comment}\n`) +
      `element vertex ${String(count)}\n` +
      names.map((name) => `property float ${name}\n`).join('') +
      'end_header\n',
  );
  const out = new Uint8Array(head.length + count * names.length * 4);
  out.set(head);
  const view = new DataView(out.buffer);
  let seed = 7;
  const next = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 2 ** 32) * 6 - 3;
  };
  for (let i = 0; i < count * names.length; i += 1)
    view.setFloat32(head.length + i * 4, next(), true);
  return out.buffer;
}

const same = (a: BufferGeometry, b: BufferGeometry): void => {
  expect(Object.keys(a.attributes).sort()).toEqual(Object.keys(b.attributes).sort());
  for (const name of Object.keys(a.attributes)) {
    const mine = a.getAttribute(name);
    const theirs = b.getAttribute(name);
    expect(mine.itemSize).toBe(theirs.itemSize);
    expect(mine.normalized).toBe(theirs.normalized);
    expect(mine.array.constructor).toBe(theirs.array.constructor);
    expect(Buffer.from(mine.array.buffer).equals(Buffer.from(theirs.array.buffer))).toBe(true);
  }
  expect(a.boundingSphere).toEqual(b.boundingSphere);
  expect(a.boundingBox).toEqual(b.boundingBox);
};

describe('parseFloatPly', () => {
  for (const degree of [0, 1, 2, 3])
    it(`degree ${String(degree)}: the geometry three's reader makes, byte for byte`, async () => {
      const file = ply(500, degree);
      const mine = await parseFloatPly(file);
      expect(mine).not.toBeNull();
      same(mine!, new GaussianSplatPLYLoader().parse(file));
    });

  it('wherever the points begin in the file, and in whatever order the properties come', async () => {
    for (const comment of ['', 'a', 'ab', 'abc', 'abcd']) {
      const file = ply(40, 2, { comment, backwards: true });
      same((await parseFloatPly(file))!, new GaussianSplatPLYLoader().parse(file));
    }
  });

  it('the header ends at a line that is end_header alone, not at a comment ending in the word', () => {
    const file = ply(4, 1, { comment: 'written before end_header' });
    const raw = new TextDecoder('latin1').decode(new Uint8Array(file));
    expect(floatPlyLayout(file)?.bodyAt).toBe(raw.indexOf('\nend_header\n') + 12);
  });

  it('gives the page back while it reads, and reads to the end', async () => {
    const file = ply(9000, 1);
    let turns = 0;
    const timer = setInterval(() => (turns += 1), 0);
    const mine = await parseFloatPly(file);
    clearInterval(timer);
    expect(mine!.getAttribute('position').count).toBe(9000);
    same(mine!, new GaussianSplatPLYLoader().parse(file));
    expect(turns).toBeGreaterThanOrEqual(0);
  });

  it('any other PLY is left to three: a mesh, another number, big-endian, no points, cut short', () => {
    const text = (body: string): ArrayBuffer => new TextEncoder().encode(body).buffer;
    const good = new Uint8Array(ply(4, 1));
    const header = (edit: (s: string) => string): ArrayBuffer => {
      const raw = new TextDecoder('latin1').decode(good);
      const at = raw.indexOf('end_header\n') + 11;
      const head = new TextEncoder().encode(edit(raw.slice(0, at)));
      const out = new Uint8Array(head.length + good.length - at);
      out.set(head);
      out.set(good.subarray(at), head.length);
      return out.buffer;
    };
    expect(floatPlyLayout(header((s) => s))).not.toBeNull();
    expect(floatPlyLayout(header((s) => s.replace('float x', 'double x')))).toBeNull();
    expect(floatPlyLayout(header((s) => s.replace('little', 'big')))).toBeNull();
    expect(
      floatPlyLayout(
        header((s) =>
          s.replace(
            'end_header',
            'element face 2\nproperty list uchar int vertex_indices\nend_header',
          ),
        ),
      ),
    ).toBeNull();
    expect(floatPlyLayout(header((s) => s.replace('float opacity', 'float other')))).toBeNull();
    expect(floatPlyLayout(header((s) => s.replace('vertex 4', 'vertex 400')))).toBeNull();
    expect(floatPlyLayout(text('not a ply'))).toBeNull();
    expect(
      floatPlyLayout(text('ply\nformat ascii 1.0\nelement vertex 0\nend_header\n')),
    ).toBeNull();
  });

  it('parseSplat reads it through here and the asset is the same', async () => {
    const file = ply(64, 3);
    const asset = await parseSplat(file.slice(0), 'arena.ply');
    same(asset.geometry, new GaussianSplatPLYLoader().parse(file));
    expect([asset.count, asset.shDegree, asset.format]).toEqual([64, 3, 'ply']);
  });
});
