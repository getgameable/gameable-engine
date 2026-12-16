/** DEC1 on the UV attachment, numerically (the production TSL graph on the CPU): a decoder row's answer and the
 * physical cage, against the same row without them. */
import { describe, expect, it, vi } from 'vitest';
import { Matrix4, StorageInstancedBufferAttribute, Vector4 } from 'three/webgpu';
import { createChunkedInputs, sharedBoundProgram, type BoundTarget } from './boundSplatNode.js';
import { FACE_DECODER_FLOATS, createUvAttachmentGpu } from './uvAttachmentNode.js';
import { prepareUvAttachment, type UvAttachment } from './uvAttachment.js';
import { NO_LIP_SHADE } from './lipShade.js';

/** the storage bindings a program is made with, and the reads of each while it runs */
const tracked = vi.hoisted(() => ({ made: [] as object[], reads: new Map<object, number>() }));
vi.mock('three/tsl', async () => {
  const cpu = await import('./tslCpu.test-support.js');
  return {
    ...cpu,
    storage(attribute: Parameters<typeof cpu.storage>[0]) {
      tracked.made.push(attribute);
      const node = cpu.storage(attribute),
        element = node.element;
      node.element = (i) => {
        tracked.reads.set(attribute, (tracked.reads.get(attribute) ?? 0) + 1);
        return element(i);
      };
      return node;
    },
  };
});

/** One trained (texel) row on one triangle; `decoderRows` given to the attachment or not. */
async function setup(decoder: boolean | Uint32Array) {
  const records = new Float32Array(44),
    bits = new Uint32Array(records.buffer);
  records.set([0.25, 0.25, 0, 1]);
  records.set([1e-6, 0, 0, 1e-6], 4);
  records[9] = 1e-6;
  records.set([0.5, 0.4, 0.3, 0.8], 12);
  records[20] = 1;
  bits[39] = 1;
  bits[43] = 1;
  const inputs = createChunkedInputs(1, 0, new Float32Array(64));
  await inputs.add(records, new Float32Array(), 0, 1, 0);
  const rows = Array.from({ length: 8 }, () => new Float32Array(4));
  rows[0].set([0, 1, 2, 0.25]);
  rows[1].set([0.25, 0.25, 0.25, 2]); // class 2: a trained (texel) row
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
  const head = new StorageInstancedBufferAttribute(new Float32Array(12), 4);
  // a GPU buffer here is its attribute: the queue's writes land in its array
  const writes: number[] = [];
  const acquired: object[] = [];
  tracked.made.length = 0;
  const gpu = createUvAttachmentGpu({
    prepared: prepareUvAttachment(binding, 3),
    chunks: inputs.chunks,
    head,
    headRest: new Float32Array(9),
    device: {
      createCommandEncoder: () => ({ copyBufferToBuffer() {}, finish: () => ({}) }),
      queue: {
        submit() {},
        writeBuffer(
          buffer: { attribute: StorageInstancedBufferAttribute },
          offset: number,
          data: Float32Array | Uint32Array,
        ) {
          writes.push(offset);
          new Uint8Array(buffer.attribute.array.buffer).set(
            new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
            offset,
          );
        },
      },
    } as unknown as GPUDevice,
    acquireBuffer: (attribute) => {
      acquired.push(attribute);
      return { attribute } as unknown as GPUBuffer;
    },
    ...(decoder ? { decoderRows: decoder === true ? Uint32Array.of(0) : decoder } : {}),
  });
  const bindings = [...tracked.made];
  const chunk = gpu.chunks[0];
  const words = chunk.attributes[2].array as Uint32Array,
    f = new Float32Array(words.buffer);
  words.set(inputs.chunks[0].attributes[2].array);
  const restAt = words[chunk.uvAt!],
    posedAt = words[chunk.uvAt! + 1];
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
  const program = sharedBoundProgram({}, 1, 0, 1);
  /** the cage pass then the splat pass; the posed cage as the cage pass made it */
  const run = () => {
    (gpu.passes[0] as unknown as { run(): void }).run();
    program.bind(target, chunk);
    (program.compute as unknown as { run(): void }).run();
    return {
      center: Array.from(outputs.center.array).slice(0, 3),
      cov: [
        ...Array.from(outputs.covarianceA.array),
        ...Array.from(outputs.covarianceB.array).slice(0, 2),
      ],
      color: outputs.color.array[0],
      cage: Array.from(f.subarray(posedAt, posedAt + 24)).filter((_, i) => i % 8 < 3),
    };
  };
  /** the cage pass alone: each storage binding it read, and how often */
  const cageReads = () => {
    tracked.reads.clear();
    (gpu.passes[0] as unknown as { run(): void }).run();
    return new Map(tracked.reads);
  };
  return { gpu, run, words, f, restAt, writes, bindings, acquired, cageReads, chunk };
}

const bytes = (c: number) => [c & 255, (c >>> 8) & 255, (c >>> 16) & 255, c >>> 24];

describe('DEC1 on the UV attachment', () => {
  it('leaves a row without its answer exactly as an attachment made without decoder rows', async () => {
    const plain = await setup(false),
      dec = await setup(true);
    expect(dec.gpu.decoder).toEqual({ rows: 1, uncovered: 0 });
    expect(plain.gpu.decoder).toBeNull();
    expect(dec.run()).toEqual(plain.run());
    dec.gpu.setDecoderFrame(null);
    expect(dec.run()).toEqual(plain.run());
  });

  it('puts the answer on its row: move by J dm, its covariance whole, colour added, opacity times its factor', async () => {
    const dec = await setup(true);
    const before = dec.run();
    const frame = new Float32Array(FACE_DECODER_FLOATS);
    frame.set([0.001, -0.002, 0.0005, 0.5, 2e-6, 1e-7, 0, 3e-6, 0, 4e-6, 0, 0.1, 0, -0.1]);
    dec.gpu.setDecoderFrame(frame);
    const after = dec.run();
    // the cage at rest: J is the identity, so the centre moves by dm itself
    expect(after.center[0] - before.center[0]).toBeCloseTo(0.001, 7);
    expect(after.center[1] - before.center[1]).toBeCloseTo(-0.002, 7);
    expect(after.center[2] - before.center[2]).toBeCloseTo(0.0005, 7);
    // xx xy xz yy | yz zz (identity J, no cap at rest)
    expect(after.cov[0]).toBeCloseTo(2e-6, 10);
    expect(after.cov[1]).toBeCloseTo(1e-7, 10);
    expect(after.cov[3]).toBeCloseTo(3e-6, 10);
    expect(after.cov[5]).toBeCloseTo(4e-6, 10);
    const [r0, g0, b0, a0] = bytes(before.color),
      [r1, g1, b1, a1] = bytes(after.color);
    expect(r1).toBeGreaterThan(r0);
    expect(g1).toBe(g0);
    expect(b1).toBeLessThan(b0);
    expect(Math.abs(a1 - a0 * 0.5)).toBeLessThanOrEqual(1);
    // off again: as before
    dec.gpu.setDecoderFrame(null);
    expect(dec.run()).toEqual(before);
  });

  it("bends the cage by the caller's moves in place of the engine head's, and gives it back", async () => {
    const dec = await setup(true);
    const before = dec.run();
    dec.gpu.setCage(Float32Array.of(0, 0.002, 0, 0, 0.002, 0, 0, 0.002, 0));
    const moved = dec.run();
    for (let v = 0; v < 3; v++)
      expect(moved.cage[v * 3 + 1] - before.cage[v * 3 + 1]).toBeCloseTo(0.002, 7);
    expect(moved.center[1] - before.center[1]).toBeCloseTo(0.002, 7);
    dec.gpu.setCage(null);
    expect(dec.run()).toEqual(before);
    expect(() => {
      dec.gpu.setCage(new Float32Array(3));
    }).toThrow(/moves for 3 head vertices/);
  });

  it('builds the cage pass without decoder rows exactly as before: no cage binding, no cage read', async () => {
    const plain = await setup(false),
      dec = await setup(true);
    // before DEC1: the cage table, its adjacency, the engine head and the chunk's words; two buffers acquired a chunk
    expect(plain.bindings).toHaveLength(4);
    expect(plain.acquired).toHaveLength(2);
    expect(dec.bindings).toHaveLength(5);
    expect(dec.acquired).toHaveLength(3);
    // Each setup owns its attributes. The cage is acquired before the chunk's buffers.
    const cage = dec.acquired[0];
    expect(dec.bindings).toContain(cage);
    expect(cage).toBeDefined();
    // the cage pass reads only its four bindings without rows; with rows, the cage once a vertex it places
    const plainReads = plain.cageReads();
    expect([...plainReads.keys()].every((b) => plain.bindings.includes(b))).toBe(true);
    expect(plainReads.size).toBe(4);
    const decReads = dec.cageReads();
    expect(decReads.get(cage)).toBe(plainReads.get(plain.bindings[0])! / 2);
    // the program words: the header's DEC1 words are 0 (as the unused words were), nothing after the rows
    const at = plain.chunk.uvAt!;
    expect(plain.words[at + 6]).toBe(0);
    expect(plain.words[at + 7]).toBe(0);
    expect(plain.words.length).toBe(plain.words[at + 4] + 12);
    expect(() => {
      plain.gpu.setCage(new Float32Array(9));
    }).toThrow(/without decoder rows/);
    plain.gpu.setCage(null);
  });

  it('refuses decoder rows beyond the binding or named twice, never losing one silently', async () => {
    await expect(setup(Uint32Array.of(0, 0))).rejects.toThrow(/names row 0 again/);
    await expect(setup(Uint32Array.of(1))).rejects.toThrow(/beyond the binding/);
    await expect(setup(Uint32Array.of(0, 0))).rejects.toMatchObject({
      name: 'FaceDecoderRowsError',
    });
  });
});
