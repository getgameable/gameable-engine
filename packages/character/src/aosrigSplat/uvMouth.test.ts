/** Run the production TSL graph numerically: UV coverage must defeat every legacy mouth rule. */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { Matrix4, StorageInstancedBufferAttribute, Vector3, Vector4 } from 'three/webgpu';
import { createChunkedInputs, sharedBoundProgram, type BoundTarget } from './boundSplatNode.js';
import { createUvAttachmentGpu } from './uvAttachmentNode.js';
import {
  prepareUvAttachment,
  parseUvAttachment,
  uvAttachmentNormals,
  type UvAttachment,
} from './uvAttachment.js';
import { NO_LIP_SHADE } from './lipShade.js';

vi.mock('three/tsl', () => import('./tslCpu.test-support.js'));

/**
 * A row with deliberately broad covariance and nonopaque colour beside an opening.
 *
 * @param kind Legacy mouth kind.
 * @param covered Whether this row has a UV map entry in the active table.
 * @param centerY Rest height, metres.
 * @returns The numerical production pass and its inputs.
 */
async function setup(kind: number, covered: boolean, centerY = 0) {
  const records = new Float32Array(44),
    bits = new Uint32Array(records.buffer);
  records.set([0.0005, centerY, 0, 1]);
  records.set([0.0001, 0, 0, 0.0001], 4);
  records[9] = 0.0001;
  records.set([0.7, 0.4, 0.3, 0.4], 12);
  records[20] = 1;
  bits[31] = kind;
  bits[35] = 0;
  bits[39] = 1;
  bits[43] = kind === 5 ? 0 : 1;
  // One sheet column, cap quaternion/sizes, and placement metadata all share this test table.
  const aux = Float32Array.of(0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0.01, 0.01, 0.01, 0);
  if (kind === 1) aux.set([0, 0.5, 5, 0], 9);
  const withShade = new Float32Array(64);
  withShade.set(aux);
  // A lip seam and body-contact row, independently enabled by the tests below.
  withShade.set([2, 0, 0.8, 10, 0, 1, 0.1, 0.2, 0.9], 17);
  const shadeBits = new Uint32Array(withShade.buffer);
  shadeBits.set([0, 1], 29);
  withShade.set([100, 0.6, 10, 0, 0, 0, 1, 0], 33);
  shadeBits[41] = 0;
  withShade.set([0, 0, 0, 0], 45);
  shadeBits[48] = 0xffffffff;
  withShade[53] = 1;
  const inputs = createChunkedInputs(1, 0, withShade);
  await inputs.add(records, new Float32Array(), 0, 1, 0);
  const rows = Array.from({ length: 8 }, () => new Float32Array(4));
  rows[0].set([0, 1, 2, 0.25]);
  rows[1].set([0.25, 1, 0, 2]);
  rows[3][3] = 1;
  const binding: UvAttachment = {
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
  const head = new StorageInstancedBufferAttribute(
    Float32Array.of(0, 0.003, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1),
    4,
  );
  const gpu = createUvAttachmentGpu({
    prepared: prepareUvAttachment(binding, 3),
    chunks: inputs.chunks,
    head,
    headRest: new Float32Array(9),
    device: {
      createCommandEncoder: () => ({
        copyBufferToBuffer() {},
        finish() {
          return {};
        },
      }),
      queue: { submit() {} },
    } as unknown as GPUDevice,
    acquireBuffer: () => ({}) as GPUBuffer,
  });
  const chunk = gpu.chunks[0];
  if (chunk.uvAt) {
    const words = chunk.attributes[2].array as Uint32Array,
      f = new Float32Array(words.buffer);
    words.set(inputs.chunks[0].attributes[2].array);
    // Keep the attachment active for an uncovered row, as in a mixed-coverage chunk.
    // A character-wide bypass would incorrectly change this row too.
    if (!covered) words[words[chunk.uvAt + 3]] = 0;
    const restAt = words[chunk.uvAt],
      posedAt = words[chunk.uvAt + 1];
    f.set(f.subarray(restAt, restAt + binding.vertices * 8), posedAt); // Hold UV cage neutral: only legacy rules could change appearance.
  }
  const attr = (size: number, integer = false) =>
    new StorageInstancedBufferAttribute(
      integer ? new Uint32Array(size) : new Float32Array(size),
      size,
    );
  const outputs = {
    center: attr(4),
    covarianceA: attr(4),
    covarianceB: attr(4),
    color: attr(1, true),
  };
  const target: BoundTarget = {
    head,
    outputs,
    offset: 0,
    bandAt: 9,
    shAt: inputs.shAt,
    shCount: 0,
    camera: new Vector4(),
    weights: new Vector4(),
    up: new Vector4(0, 1, 0, 1),
    forward: new Vector4(0, 0, 1, 1),
    open: new Vector4(),
    bones: Float32Array.from(new Matrix4().elements),
    shade: NO_LIP_SHADE,
    mouthData: [new Vector4(0, 1, 1, 0), new Vector4(0.003, -0.003, 0, 0)],
  };
  const program = sharedBoundProgram({}, 1, 0, 2);
  const run = (clear = false) => {
    program.bind(target, { ...(clear ? inputs.chunks[0] : chunk), shadeAt: 17 });
    (program.compute as unknown as { run(): void }).run();
    return Object.fromEntries(Object.entries(outputs).map(([k, v]) => [k, Array.from(v.array)]));
  };
  return { run, target, dispose: gpu.dispose };
}

describe('UV mouth appearance', () => {
  it('matches studio Smile within 0.1 mm with all 108 real plugs and representative mouth rows', async () => {
    const fixture = JSON.parse(
      gunzipSync(
        readFileSync(
          new URL('../../test/fixtures/uv-attachment/clara-mouth-smile.json.gz', import.meta.url),
        ),
      ).toString(),
    ) as {
      uvbind: string;
      native: string;
      studio: string;
      expectedMm: string;
      records: string;
      rows: number[];
      kinds: number[];
    };
    const bytes = (s: string) => Uint8Array.from(Buffer.from(s, 'base64')).buffer;
    const binding = parseUvAttachment(bytes(fixture.uvbind)),
      prepared = prepareUvAttachment(binding, binding.vertices);
    const records = new Float32Array(bytes(fixture.records)),
      native = new Float32Array(bytes(fixture.native)),
      studio = new Float32Array(bytes(fixture.studio));
    const posed = binding.rest.slice(),
      reference = binding.rest.slice();
    for (let i = 0; i < posed.length; i++) {
      posed[i] += native[i];
      reference[i] += studio[i];
    }
    const inputs = createChunkedInputs(binding.count, 0, Float32Array.of(0));
    await inputs.add(records, new Float32Array(), 0, binding.count, 0);
    const head = new StorageInstancedBufferAttribute(new Float32Array(4), 4);
    const gpu = createUvAttachmentGpu({
      prepared,
      chunks: inputs.chunks,
      head,
      headRest: new Float32Array(binding.vertices * 3),
      device: {
        createCommandEncoder: () => ({
          copyBufferToBuffer() {},
          finish() {
            return {};
          },
        }),
        queue: { submit() {} },
      } as unknown as GPUDevice,
      acquireBuffer: () => ({}) as GPUBuffer,
    });
    const chunk = gpu.chunks[0],
      words = chunk.attributes[2].array as Uint32Array,
      floats = new Float32Array(words.buffer),
      posedAt = words[chunk.uvAt! + 1];
    words.set(inputs.chunks[0].attributes[2].array);
    const attr = (size: number, integer = false) =>
      new StorageInstancedBufferAttribute(
        integer ? new Uint32Array(binding.count * size) : new Float32Array(binding.count * size),
        size,
      );
    const outputs = {
      center: attr(4),
      covarianceA: attr(4),
      covarianceB: attr(4),
      color: attr(1, true),
    };
    const target: BoundTarget = {
      head,
      outputs,
      offset: 0,
      bandAt: 0,
      shAt: inputs.shAt,
      shCount: 0,
      camera: new Vector4(),
      weights: new Vector4(),
      up: new Vector4(0, 1, 0, 1),
      forward: new Vector4(0, 0, 1, 1),
      open: new Vector4(),
      bones: Float32Array.from(new Matrix4().elements),
      shade: NO_LIP_SHADE,
      mouthData: [new Vector4(-1, 2000, 1, 0)],
    };
    const program = sharedBoundProgram({}, 1, 0, 1),
      expected = new Float32Array(bytes(fixture.expectedMm));
    expect(fixture.kinds.filter((k) => k === 1)).toHaveLength(108);
    expect(binding.count).toBe(380);
    for (const cage of [posed, reference, binding.rest]) {
      const normals = uvAttachmentNormals(binding, cage);
      for (let v = 0; v < binding.vertices; v++) {
        floats.set(cage.subarray(v * 3, v * 3 + 3), posedAt + v * 8);
        floats.set(normals.subarray(v * 3, v * 3 + 3), posedAt + v * 8 + 4);
      }
      program.bind(target, chunk);
      (program.compute as unknown as { run(): void }).run();
      for (let r = 0; r < binding.count; r++) {
        const delta = [0, 1, 2].map(
          (c) => 1000 * (outputs.center.array[r * 4 + c] - records[r * 44 + c]),
        );
        const expectedDelta = [0, 1, 2].map((c) =>
          cage === binding.rest ? 0 : expected[r * 3 + c],
        );
        const tolerance = cage === posed ? 0.1 : 0.001;
        expect(
          Math.hypot(...delta.map((x, c) => x - expectedDelta[c])),
          `row ${String(fixture.rows[r])}, kind ${String(fixture.kinds[r])}`,
        ).toBeLessThan(tolerance);
        const alpha = (outputs.color.array[r] >>> 24) / 255;
        expect(alpha).toBeCloseTo(records[r * 44 + 15], 2);
      }
    }
    gpu.dispose();
  });

  // The lip seam is the one shade a covered row keeps: PlayCanvas shades a texel character's lip band from the binding
  // (uvShade.ts) whatever moves the rows; studio 3bf0260f took away only the mouth's inside light by the opening
  it('shades the lip seam on covered rows as on uncovered ones', async () => {
    const covered = await setup(0, true),
      uncovered = await setup(0, false);
    for (const test of [covered, uncovered]) {
      Object.assign(test.target, {
        shade: { ...NO_LIP_SHADE, nSeam: 1, nLip0: 1, nLip1: 1, nContact: 0, contactStart: 0, candPerRow: 1,
          seamAt: 0, lipsAt: 12, contactAt: 16, candAt: 24, cageAt: 28 },
      });
    }
    expect(covered.run().color).not.toEqual([0x664d66b2]);
    covered.dispose();
    uncovered.dispose();
  });

  it.each(['contact'])(
    'bypasses %s shade and donor colour only on covered rows',
    async (rule) => {
      const covered = await setup(0, true),
        uncovered = await setup(0, false);
      for (const test of [covered, uncovered]) {
        Object.assign(test.target, {
          shade: {
            ...NO_LIP_SHADE,
            nSeam: rule === 'seam' ? 1 : 0,
            nLip0: 1,
            nLip1: 1,
            nContact: rule === 'contact' ? 1 : 0,
            contactStart: 0,
            candPerRow: 1,
            seamAt: 0,
            lipsAt: 12,
            contactAt: 16,
            candAt: 24,
            cageAt: 28,
          },
        });
      }
      const file = covered.run(),
        legacy = uncovered.run();
      expect(file.color).toEqual([0x664d66b2]);
      expect(legacy.color).not.toEqual(file.color);
      expect(covered.run(true)).toEqual(legacy);
      covered.dispose();
      uncovered.dispose();
    },
  );

  it.each([1, 2])('bypasses kind %i pair fade and plug push with no sheet', async (kind) => {
    const covered = await setup(kind, true),
      uncovered = await setup(kind, false);
    for (const test of [covered, uncovered]) test.target.mouthData?.[0]?.set(0, 0, 0, 0);
    const file = covered.run(),
      legacy = uncovered.run();
    expect(file.color).toEqual([0x664d66b2]);
    expect(legacy.color[0] >>> 24).toBe(0);
    if (kind === 1) expect(legacy.center[2]).toBeLessThan(file.center[2]);
    expect(covered.run(true)).toEqual(legacy);
    covered.dispose();
    uncovered.dispose();
  });

  it('bypasses footprint hiding outside the centre opening only on covered rows', async () => {
    for (const kind of [3, 4]) {
      const covered = await setup(kind, true, 0.006),
        uncovered = await setup(kind, false, 0.006);
      // Centre above the 5 mm lip; the capped three-sigma footprint still overlaps it.
      for (const test of [covered, uncovered]) test.target.mouthData?.[1]?.set(0.005, -0.005, 0, 0);
      expect(covered.run().color).toEqual([0x664d66b2]);
      const legacy = uncovered.run();
      expect(legacy.color[0] >>> 24).toBe(0);
      expect(covered.run(true)).toEqual(legacy);
      covered.dispose();
      uncovered.dispose();
    }
  });

  it('preserves the file covariance while uncovered band and wide rows still cap each axis', async () => {
    for (const kind of [3, 4]) {
      const covered = await setup(kind, true),
        uncovered = await setup(kind, false);
      // Put the opening behind the points so this isolates size caps from opacity hides.
      for (const test of [covered, uncovered])
        test.target.mouthData?.[1]?.set(0.003, -0.003, -1, -1);
      const file = covered.run(),
        legacy = uncovered.run();
      expect(file.covarianceA[0]).toBeCloseTo(0.0001, 10);
      expect(legacy.covarianceA[3]).toBeLessThan(file.covarianceA[3]);
      expect(legacy.color).toEqual(file.color);
      expect(covered.run(true)).toEqual(legacy);
      covered.dispose();
      uncovered.dispose();
    }
  });

  it.each([1, 2, 3, 4, 5])(
    'bypasses kind %i hide, plug sheet, opening and size caps only on covered rows',
    async (kind) => {
      const covered = await setup(kind, true),
        uncovered = await setup(kind, false);
      const file = covered.run(),
        legacy = uncovered.run(),
        cleared = covered.run(true);
      expect(file.center.slice(0, 3)).toEqual([expect.closeTo(0.0005, 8), 0, 0]);
      expect(file.color).toEqual([0x664d66b2]);
      expect(file.covarianceA).toEqual([
        expect.closeTo(0.0001, 10),
        0,
        0,
        expect.closeTo(0.0001, 10),
      ]);
      expect(file.covarianceB.slice(0, 2)).toEqual([0, expect.closeTo(0.0001, 10)]);
      expect(legacy).not.toEqual(file);
      expect(cleared).toEqual(legacy);
      covered.dispose();
      uncovered.dispose();
    },
  );
});

describe('mouth sheet root motion without UV attachment', () => {
  it.each([0, 1, 2, 3, 4, 5])('carries kind %i with the head within 0.1 mm', async (kind) => {
    const test = await setup(kind, false);
    try {
      const origin = test.run(true);
      const root = new Matrix4().makeRotationY(Math.PI / 2).setPosition(1, 0, 0.5);
      test.target.bones.set(root.elements);
      const walked = test.run(true);
      const expected = new Vector3().fromArray(origin.center).applyMatrix4(root);
      expect(new Vector3().fromArray(walked.center).distanceTo(expected)).toBeLessThan(0.0001);
      expect(walked.color).toEqual(origin.color);
    } finally {
      test.dispose();
    }
  });
});
