import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  evaluateUvAttachment,
  parseUvAttachment,
  parseUvAttachmentSliced,
  prepareUvAttachment,
  prepareUvAttachmentSliced,
  uvAttachmentAntialiased,
  uvAttachmentFrame,
  uvAttachmentNormals,
  type PreparedUvAttachment,
  type UvAttachment,
} from './uvAttachment.js';

/** One stretching, tilting triangle, with an off-surface row in the trainer's class. */
function synthetic(): UvAttachment {
  const rows = Array.from({ length: 8 }, () => new Float32Array(4));
  rows[0].set([0, 1, 2, 0.25]);
  rows[1].set([0.25, 1, 0, 2]);
  rows[2].set([0, 0, 0.01, 0]);
  rows[3][3] = 1;
  return {
    antialiased: false,
    count: 1,
    vertices: 3,
    outward: 1,
    rows,
    rest: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
    triangles: Uint32Array.of(0, 1, 2),
    first: 0,
    ids: Uint32Array.of(0, 1, 2),
  };
}

describe('trained UV expression attachments', () => {
  it('uses the trained Jacobian for stretch, tilt and sqrt(area) normal depth', () => {
    const b = synthetic(),
      p = prepareUvAttachment(b, 3);
    const posed = Float32Array.of(0, 0, 0, 2, 0, 1, 0, 1, 0);
    const result = evaluateUvAttachment(p, 0, posed, uvAttachmentNormals(b, posed))!;
    const area = Math.sqrt(5),
      n = [-1 / area, 0, 2 / area];
    const expected = [0.25, 0, 0.25].map(
      (x, c) => x + 0.01 * (n[c] * Math.sqrt(area) - (c === 2 ? 1 : 0)),
    );
    result.delta.forEach((x, c) => {
      expect(x).toBeCloseTo(expected[c], 8);
    });
    expect(result.jacobian[0]).toEqual([2, 0, 1]);
    expect(result.jacobian[1]).toEqual([0, 1, 0]);
    result.jacobian[2].forEach((x, c) => {
      expect(x).toBeCloseTo(n[c] * Math.sqrt(area), 10);
    });
    // C'=J C J^T has xz shear and a larger trace, before the shader's 1.5 extent cap.
    const J = result.jacobian;
    const cov = [0, 1, 2].map((r) =>
      [0, 1, 2].map((c) => J.reduce((s, col) => s + col[r] * col[c], 0)),
    );
    expect(cov[0][2]).not.toBe(0);
    const trace = cov[0][0] + cov[1][1] + cov[2][2];
    const cap = Math.min(1, 1.5 * Math.sqrt(3 / trace));
    expect(trace * cap * cap).toBeCloseTo(Math.min(trace, 3 * 1.5 ** 2), 10);
    const neutral = evaluateUvAttachment(p, 0, b.rest, p.normals)!;
    neutral.delta.forEach((x) => {
      expect(x).toBeCloseTo(0, 10);
    });
    neutral.jacobian.forEach((col, k) => {
      col.forEach((x, c) => {
        expect(x).toBeCloseTo(k === c ? 1 : 0, 10);
      });
    });
  });

  it('retains class-0 sampled-frame motion instead of treating the mouth interior as texels', () => {
    const b = synthetic();
    b.rows[1][3] = 0;
    const p = prepareUvAttachment(b, 3),
      posed = Float32Array.of(0, 0, 0, 2, 0, 1, 0, 1, 0);
    const result = evaluateUvAttachment(p, 0, posed, uvAttachmentNormals(b, posed))!;
    expect(result.trained).toBe(false);
    // The studio's ordinary rows turn without stretch by default; surfels are the exception.
    result.jacobian.forEach((col) => {
      expect(Math.hypot(...col)).toBeCloseTo(1, 10);
    });
    const n = [-1 / Math.sqrt(5), 0, 2 / Math.sqrt(5)];
    result.delta.forEach((x, c) => {
      expect(x).toBeCloseTo([0.25, 0, 0.25][c] + 0.01 * (n[c] - (c === 2 ? 1 : 0)), 8);
    });
    b.rows[7][0] = 1;
    const surfel = prepareUvAttachment(b, 3);
    const stretched = evaluateUvAttachment(surfel, 0, posed, uvAttachmentNormals(b, posed))!;
    const reach = Math.max(
      ...[0, 1, 2].map((k) =>
        Math.hypot(
          ...[0, 1, 2].map(
            (c) =>
              stretched.jacobian[0][c] * result.jacobian[0][k] +
              stretched.jacobian[1][c] * result.jacobian[1][k] +
              stretched.jacobian[2][c] * result.jacobian[2][k],
          ),
        ),
      ),
    );
    expect(reach).toBeCloseTo(1.5, 10);
    b.rows[7][0] = 2;
    expect(prepareUvAttachment(b, 3).map[0]).toBe(0);
  });

  it('refuses truncated files and incompatible head correspondence', () => {
    expect(() => parseUvAttachment(new ArrayBuffer(8))).toThrow(/setUvAttachment/);
    expect(() => prepareUvAttachment(synthetic(), 2)).toThrow(/absent head vertex/);
  });

  it('reads and prepares a real binding in slices to the same tables, bit for bit; its antialiasing from 32 bytes', async () => {
    const fixture = JSON.parse(
      gunzipSync(
        readFileSync(
          new URL('../../test/fixtures/uv-attachment/clara-smile.json.gz', import.meta.url),
        ),
      ).toString(),
    ) as { uvbind: string };
    const bytes = () => Uint8Array.from(Buffer.from(fixture.uvbind, 'base64')).buffer;
    const whole = parseUvAttachment(bytes());
    const tables = prepareUvAttachment(whole, whole.vertices);
    let pauses = 0;
    const pause = () => {
      pauses++;
      return Promise.resolve();
    };
    const sliced = await parseUvAttachmentSliced(bytes(), pause);
    const slicedTables = await prepareUvAttachmentSliced(sliced, sliced.vertices, pause);
    expect(pauses).toBeGreaterThan(0);
    expect(sliced).toEqual(whole);
    for (const k of ['normals', 'triangles', 'rows', 'map'] as const)
      expect(Buffer.from(slicedTables[k].buffer).equals(Buffer.from(tables[k].buffer))).toBe(true);
    expect(uvAttachmentAntialiased(new Uint8Array(bytes(), 0, 32))).toBe(whole.antialiased);
    const off = new Uint8Array(bytes().slice(0, 32));
    new DataView(off.buffer).setUint32(24, 2, true);
    expect(uvAttachmentAntialiased(off)).toBe(false);
    expect(uvAttachmentAntialiased(new Uint8Array(16))).toBeNull();
    expect(
      uvAttachmentAntialiased(new TextEncoder().encode('AOSRIG01'.padEnd(32, ' '))),
    ).toBeNull();
  });

  it('matches independent studio Smile deltas on 256 real near-lip rows, including 128 class-0 rows', () => {
    const fixture = JSON.parse(
      gunzipSync(
        readFileSync(
          new URL('../../test/fixtures/uv-attachment/clara-smile.json.gz', import.meta.url),
        ),
      ).toString(),
    ) as {
      uvbind: string;
      native: string;
      studio: string;
      expectedMm: string;
      rows: number[];
    };
    const bytes = (s: string) => Uint8Array.from(Buffer.from(s, 'base64')).buffer;
    expect(new TextDecoder().decode(new Uint8Array(bytes(fixture.uvbind), 0, 4))).toBe('GUVZ');
    const b = parseUvAttachment(bytes(fixture.uvbind)),
      p = prepareUvAttachment(b, b.vertices);
    expect(new DataView(bytes(fixture.uvbind)).getUint32(24, true) & 1).toBe(1);
    expect(b.antialiased).toBe(true);
    const unflagged = bytes(fixture.uvbind);
    new DataView(unflagged).setUint32(24, 2, true); // unrelated flag is not AA
    expect(parseUvAttachment(unflagged).antialiased).toBe(false);
    const expectedMm = new Float32Array(bytes(fixture.expectedMm));
    const native = new Float32Array(bytes(fixture.native)),
      studio = new Float32Array(bytes(fixture.studio));
    const bent = b.rest.slice(),
      reference = b.rest.slice();
    for (let i = 0; i < bent.length; i++) {
      bent[i] += native[i];
      reference[i] += studio[i];
    }
    const normals = uvAttachmentNormals(b, bent),
      referenceNormals = uvAttachmentNormals(b, reference);
    expect(fixture.rows).toHaveLength(256);
    expect(
      Array.from({ length: 256 }, (_, r) => b.rows[1][r * 4 + 3]).filter((c) => c === 0),
    ).toHaveLength(128);
    for (let r = 0; r < 256; r++) {
      const actual = evaluateUvAttachment(p, r, bent, normals)!;
      const sameCage = evaluateUvAttachment(p, r, reference, referenceNormals)!;
      const expected = expectedMm.subarray(r * 3, r * 3 + 3);
      expect(Math.hypot(...actual.delta.map((x, c) => x * 1000 - expected[c]))).toBeLessThan(0.1);
      // Independent expected values were cut from round-1's uvBindGlsl CPU evaluation, not this helper.
      expect(Math.hypot(...sameCage.delta.map((x, c) => x * 1000 - expected[c]))).toBeLessThan(
        0.00001,
      );
    }
  });
});

// --- the reference: the earlier prepareUvAttachment (vector helpers, string keys), kept to prove the
// scalar one builds the same tables to the bit
type V3 = ArrayLike<number>;
const refSub = (a: V3, b: V3) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const refCross = (a: V3, b: V3) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const refDot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const refUnit = (a: number[]) => {
  const n = Math.hypot(...a) || 1;
  return a.map((x) => x / n);
};
const refPoint = (a: Float32Array, i: number) => Array.from(a.subarray(i * 3, i * 3 + 3));
function prepareUvAttachmentReference(b: UvAttachment, headVertices: number): PreparedUvAttachment {
  if (b.ids.some((id) => id >= headVertices))
    throw new Error('setUvAttachment: GNM1 names an absent head vertex');
  const normals = uvAttachmentNormals(b, b.rest);
  const triangles = new Float32Array((b.triangles.length / 3) * 16);
  const byTriangle = new Map<string, number>();
  for (let t = 0; t < b.triangles.length / 3; t++) {
    const ids = b.triangles.subarray(t * 3, t * 3 + 3);
    const e1 = refSub(refPoint(b.rest, ids[1]), refPoint(b.rest, ids[0])),
      e2 = refSub(refPoint(b.rest, ids[2]), refPoint(b.rest, ids[0]));
    const n = refCross(e1, e2),
      area = Math.hypot(...n),
      nn = refUnit(n).map((x) => x * b.outward);
    if (area < 1e-12) continue;
    const det = refDot(e1, refCross(e2, nn));
    const inv = [refCross(e2, nn), refCross(nn, e1), refCross(e1, e2)].map((r) =>
      r.map((x) => x / det),
    );
    triangles.set([...ids, area], t * 16);
    inv.forEach((r, k) => {
      triangles.set(r, t * 16 + 4 + k * 4);
    });
    byTriangle.set(Array.from(ids).join(','), t);
  }
  const map = new Uint32Array(b.count);
  const [A, B, C, D] = b.rows;
  const covered: number[] = [];
  for (let r = 0; r < b.count; r++) {
    const at = r * 4,
      ids = [A[at], A[at + 1], A[at + 2]];
    if (b.rows[7][at] > 1.5 || !ids.some((i) => i >= b.first && i < b.first + b.ids.length))
      continue;
    if (ids.some((i) => !Number.isInteger(i) || i < 0 || i >= b.vertices))
      throw new Error('setUvAttachment: invalid row vertex');
    const tri = byTriangle.get(ids.join(','));
    if (tri === undefined)
      throw new Error('setUvAttachment: head row is not on a nondegenerate TRI1 triangle');
    const b1 = A[at + 3],
      b2 = B[at],
      cls = B[at + 3];
    const e1 = refSub(refPoint(b.rest, ids[1]), refPoint(b.rest, ids[0])),
      e2 = refSub(refPoint(b.rest, ids[2]), refPoint(b.rest, ids[0]));
    let n = refUnit(refCross(e1, e2)).map((x) => x * b.outward);
    if (cls !== 1) {
      const sampled = [0, 1, 2].map(
        (c) =>
          (1 - b1 - b2) * normals[ids[0] * 3 + c] +
          b1 * normals[ids[1] * 3 + c] +
          b2 * normals[ids[2] * 3 + c],
      );
      if (Math.hypot(...sampled) > 1e-8) n = refUnit(sampled);
    }
    const frame = uvAttachmentFrame(e1, e2, n, B[at + 1], B[at + 2]);
    const off = Array.from(C.subarray(at, at + 3)),
      q = Array.from(D.subarray(at, at + 4));
    const twice = refCross(q, off).map((x) => 2 * x),
      extra = refCross(q, twice);
    const world = off.map((x, c) => x + q[3] * twice[c] + extra[c]);
    const local = frame.map((f) => refDot(f, world));
    map[r] = covered.length / 12 + 1;
    covered.push(
      tri,
      b1,
      b2,
      cls + (b.rows[7][at] > 0.5 ? 4 : 0),
      B[at + 1],
      B[at + 2],
      local[0],
      local[1],
      ...world,
      local[2],
    );
  }
  return { binding: b, normals, triangles, rows: Float32Array.from(covered), map };
}

describe('prepareUvAttachment, scalar', () => {
  it('finds a row its own triangle on a cage too large for an exact number key', () => {
    // 250,000 vertices: (200000, 100, 200) and (200000, 100, 201) are one number as (a * V + c) * V + d
    const vertices = 250000;
    const rest = new Float32Array(vertices * 3);
    rest.set([1, 0, 0], 100 * 3);
    rest.set([0, 1, 0], 200 * 3);
    rest.set([0, 0, 1], 201 * 3);
    const rows = Array.from({ length: 8 }, () => new Float32Array(4));
    rows[0].set([200000, 100, 200, 0.25]);
    rows[1].set([0.25, 0, 0, 1]);
    rows[3][3] = 1;
    const p = prepareUvAttachment(
      {
        antialiased: false,
        count: 1,
        vertices,
        outward: 1,
        rows,
        rest,
        triangles: Uint32Array.of(200000, 100, 200, 200000, 100, 201),
        first: 100,
        ids: Uint32Array.of(100),
      },
      vertices,
    );
    expect(p.map[0]).toBe(1);
    expect(p.rows[0]).toBe(0);
  });

  it('builds the same tables to the bit as the vector reference, on a randomized binding', () => {
    const binding = randomBinding(4000, 12345);
    const a = prepareUvAttachment(binding, binding.vertices);
    const r = prepareUvAttachmentReference(binding, binding.vertices);
    expect(Array.from(new Uint32Array(a.triangles.buffer))).toEqual(
      Array.from(new Uint32Array(r.triangles.buffer)),
    );
    expect(Array.from(new Uint32Array(a.rows.buffer, a.rows.byteOffset, a.rows.length))).toEqual(
      Array.from(new Uint32Array(r.rows.buffer, r.rows.byteOffset, r.rows.length)),
    );
    expect(Array.from(a.map)).toEqual(Array.from(r.map));
    expect(a.rows.length).toBeGreaterThan(0);
  });

  const real = process.env.UVBIND_FILE;
  it.skipIf(!real)(
    'builds the same tables to the bit on a real binding (UVBIND_FILE)',
    async () => {
      const { readFileSync } = await import('node:fs');
      const buf = readFileSync(real!);
      const binding = parseUvAttachment(
        buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      );
      const heads = Math.max(...Array.from(binding.ids)) + 1;
      let t0 = performance.now();
      const r = prepareUvAttachmentReference(binding, heads);
      const tRef = performance.now() - t0;
      t0 = performance.now();
      const a = prepareUvAttachment(binding, heads);
      const tNew = performance.now() - t0;
      console.info(
        `prepareUvAttachment on ${String(binding.count)} rows: reference ${tRef.toFixed(0)} ms, scalar ${tNew.toFixed(0)} ms`,
      );
      const same = (x: Float32Array, y: Float32Array) =>
        x.length === y.length &&
        new Uint32Array(x.buffer, x.byteOffset, x.length).every(
          (w, i) => w === new Uint32Array(y.buffer, y.byteOffset, y.length)[i],
        );
      expect(same(a.triangles, r.triangles)).toBe(true);
      expect(same(a.rows, r.rows)).toBe(true);
      expect(a.map.every((m, i) => m === r.map[i])).toBe(true);
    },
    120000,
  );
});

/** A binding with every row kind: own-frame rows, sampled rows, trained rows, skipped rows, degenerate fallbacks. */
function randomBinding(count: number, seed: number): UvAttachment {
  let s = seed;
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const side = 24,
    vertices = side * side;
  const rest = new Float32Array(vertices * 3);
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const i = y * side + x;
      rest[i * 3] = x * 0.01 + (rnd() - 0.5) * 0.002;
      rest[i * 3 + 1] = y * 0.01 + (rnd() - 0.5) * 0.002;
      rest[i * 3 + 2] = Math.sin(x * 0.3) * 0.01 + (rnd() - 0.5) * 0.002;
    }
  const tris: number[] = [];
  for (let y = 0; y < side - 1; y++)
    for (let x = 0; x < side - 1; x++) {
      const i = y * side + x;
      tris.push(i, i + 1, i + side, i + 1, i + side + 1, i + side);
    }
  const triangles = Uint32Array.from(tris);
  const rows = Array.from({ length: 8 }, () => new Float32Array(count * 4));
  for (let r = 0; r < count; r++) {
    const t = Math.floor(rnd() * (triangles.length / 3)),
      at = r * 4;
    rows[0].set([triangles[t * 3], triangles[t * 3 + 1], triangles[t * 3 + 2], rnd() * 0.5], at);
    const kind = [0, 1, 2, 4][Math.floor(rnd() * 4)];
    // the tangent's uv: sometimes 0 so the first-edge fallback runs
    const u = rnd() < 0.1 ? 0 : rnd() - 0.5,
      v = rnd() < 0.1 ? 0 : rnd() - 0.5;
    rows[1].set([rnd() * 0.5, u, v, kind], at);
    rows[2].set([(rnd() - 0.5) * 0.01, (rnd() - 0.5) * 0.01, (rnd() - 0.5) * 0.01, 0], at);
    const q = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5, rnd() - 0.5],
      ql = Math.hypot(...q);
    rows[3].set(
      q.map((x) => x / ql),
      at,
    );
    rows[7].set([rnd() < 0.05 ? 2 : rnd() < 0.3 ? 1 : 0, 0, 0, 0], at);
  }
  return {
    antialiased: false,
    count,
    vertices,
    outward: 1,
    rows,
    rest,
    triangles,
    first: 0,
    ids: Uint32Array.from({ length: vertices }, (_, i) => i),
  };
}
