import {
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
} from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';

import type { AosrigSplatDescriptor } from '../aosrigSplat/format';
import { createAosrigSplat } from '../aosrigSplat/runtime';
import { createFakeSplatSink } from '../splatSink';

import {
  clothHiddenLanes,
  clothHiddenSplit,
  clothRestMismatch,
  clothRowCount,
  parseClothFiles,
  parseGarmentDoc,
} from './clothRuntime';
import { createClothSim } from './clothSim';
import { GGAN_HEADER_BYTES, GGAN_RECORD_BYTES } from './vendor/gaussians/gaussianLayer';

const packedOpacities = vi.hoisted(() => [] as number[]);
vi.mock('../rig/gnm/GnmRigBackend.js', () => ({
  GnmRigBackend: class {
    assets = { header: { headExt: { exprDim: 1, regions: [] } }, neutral: [] };
    init() {
      return Promise.resolve();
    }
    releaseBlobs() {}
    dispose() {}
  },
}));
vi.mock('../aosrigSplat/wgslDeform.js', () => ({
  createWgslDeform: () =>
    Promise.resolve({
      maxChunk: 100,
      add: (rows: Float32Array, _sh: unknown, _band: unknown, _count: number, offset: number) => {
        if (offset === 0) packedOpacities.push(rows[2 * 44 + 15]);
      },
      dispose() {},
    }),
}));
vi.mock('three/addons/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {
    parseAsync(bytes: ArrayBuffer) {
      if (new Uint8Array(bytes)[0] !== 42) return Promise.reject(new Error('invalid body GLB'));
      return Promise.resolve({ scene: skinnedBody() });
    }
  },
}));

function skinnedBody(): SkinnedMesh {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new Float32BufferAttribute([-0.1, 0.9, -0.1, 0.1, 0.9, -0.1, 0, 0.9, 0.1], 3),
  );
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(new Uint16Array(12), 4));
  geometry.setAttribute(
    'skinWeight',
    new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
  );
  geometry.setIndex([0, 1, 2]);
  const mesh = new SkinnedMesh(geometry);
  const bone = new Bone();
  bone.name = 'Hips';
  mesh.bind(new Skeleton([bone]));
  return mesh;
}

function gaussianPly(count: number): Uint8Array {
  const names =
    'x y z opacity scale_0 scale_1 scale_2 rot_0 rot_1 rot_2 rot_3 f_dc_0 f_dc_1 f_dc_2'.split(' ');
  const header = new TextEncoder().encode(
    [
      'ply',
      'format binary_little_endian 1.0',
      `element vertex ${String(count)}`,
      ...names.map((name) => `property float ${name}`),
      'end_header',
      '',
    ].join('\n'),
  );
  const bytes = new Uint8Array(header.length + count * names.length * 4);
  bytes.set(header);
  const payload = new DataView(bytes.buffer, header.length);
  for (let i = 0; i < count; i++)
    payload.setFloat32((i * names.length + names.indexOf('rot_0')) * 4, 1, true);
  return bytes;
}

function bindings(count: number): Uint8Array {
  const recordBytes = 112;
  const bytes = new Uint8Array(32 + count * recordBytes);
  bytes.set(new TextEncoder().encode('AOSBND01'));
  const view = new DataView(bytes.buffer);
  [1, count, recordBytes, 1, 1, 0].forEach((field, i) => {
    view.setUint32(8 + i * 4, field, true);
  });
  for (let i = 0; i < count; i++) view.setFloat32(32 + i * recordBytes + 16, 1, true);
  return bytes;
}

/** A garment file: a 10 x 10 cm quad at y = 1 (two triangles), its rest edges and bend pairs measured. */
function garmentDoc(): Record<string, unknown> {
  const V = [
    [-0.05, 1.0, -0.05],
    [0.05, 1.0, -0.05],
    [0.05, 1.0, 0.05],
    [-0.05, 1.0, 0.05],
  ];
  const d = (a: number, b: number): number =>
    Math.hypot(V[a][0] - V[b][0], V[a][1] - V[b][1], V[a][2] - V[b][2]);
  return {
    format: 'garmentTesting-garment',
    version: 1,
    garmentType: 'shorts',
    kind: 'lower',
    description: 'white shorts',
    vertexCount: 4,
    triangleCount: 2,
    vertices: V.flat(),
    triangles: [0, 1, 2, 0, 2, 3],
    uvVertex: [0, 0, 1, 0, 1, 1, 0, 1],
    restEdges: [
      [0, 1, d(0, 1)],
      [1, 2, d(1, 2)],
      [2, 0, d(2, 0)],
      [2, 3, d(2, 3)],
      [3, 0, d(3, 0)],
    ],
    bendPairs: [[1, 3, d(1, 3)]],
    boundaryLoops: [],
  };
}

/** Refit points on it: `n` records, each on triangle `tri[i]` at the first vertex, no offset. */
function anchors(tri: number[]): Uint8Array {
  const n = tri.length;
  const bytes = new Uint8Array(GGAN_HEADER_BYTES + n * GGAN_RECORD_BYTES);
  bytes.set(new TextEncoder().encode('GGAN0001'), 0);
  const v = new DataView(bytes.buffer);
  v.setUint32(8, n, true);
  for (let i = 0; i < n; i++) {
    const o = GGAN_HEADER_BYTES + i * GGAN_RECORD_BYTES;
    v.setUint32(o, tri[i], true);
    v.setFloat32(o + 4, 1, true); // bary
    v.setFloat32(o + 16, 1, true); // rot w
    v.setFloat32(o + 40, 0.9, true); // opacity
  }
  return bytes;
}

/** The package's cloth files for a 10-row splat: one piece of two points, a fill of one row, rows 2 and 5 hidden. */
function clothFiles(splatCount = 10): { manifest: Uint8Array; files: Map<string, Uint8Array> } {
  const manifest = {
    format: 'aosrig-cloth',
    version: 1,
    splatCount,
    body: 'body_under.glb',
    pieces: [
      {
        name: 'shorts',
        garment: 'shorts.json',
        anchors: 'shorts.anchors.bin',
        ply: 'shorts.ply',
        bind: 'shorts.bind.bin',
        count: 2,
        triangles: 2,
        vertices: 4,
      },
    ],
    fill: { ply: 'fill.ply', bind: 'fill.bind.bin', count: 1 },
    hidden: { file: 'hidden.rows.bin', count: 2 },
    check: [
      [2, 0.01, 1.0, 0.02],
      [5, -0.02, 0.98, 0.0],
    ],
  };
  const files = new Map<string, Uint8Array>();
  files.set('shorts.json', new TextEncoder().encode(JSON.stringify(garmentDoc())));
  files.set('shorts.anchors.bin', anchors([0, 1]));
  files.set('shorts.ply', new Uint8Array([1]));
  files.set('shorts.bind.bin', new Uint8Array([2]));
  files.set('body_under.glb', new Uint8Array([3]));
  files.set('fill.ply', new Uint8Array([4]));
  files.set('fill.bind.bin', new Uint8Array([5]));
  files.set('hidden.rows.bin', new Uint8Array(new Uint32Array([2, 5]).buffer));
  return { manifest: new TextEncoder().encode(JSON.stringify(manifest)), files };
}

describe('the cloth files', () => {
  it('are read into data, counted, and refused when they are not the packer’s', () => {
    const { manifest, files } = clothFiles();
    const data = parseClothFiles(manifest, files);
    expect(data).not.toBeNull();
    expect(data?.pieces[0]?.anchors.count).toBe(2);
    expect(Array.from(data?.hidden ?? [])).toEqual([2, 5]);
    expect(data?.fill?.count).toBe(1);
    expect(clothRowCount(manifest)).toBe(3);
    expect(clothRowCount(new TextEncoder().encode('{"format":"other"}'))).toBe(0);
    files.delete('fill.ply');
    expect(parseClothFiles(manifest, files)).toBeNull();
    expect(parseClothFiles(new TextEncoder().encode('nonsense'), files)).toBeNull();
    // malformed files are refused, never thrown
    const bad = clothFiles();
    bad.files.set('shorts.anchors.bin', new Uint8Array([1, 2, 3]));
    expect(parseClothFiles(bad.manifest, bad.files)).toBeNull();
    expect(
      parseClothFiles(new TextEncoder().encode('{"format":"aosrig-cloth","pieces":[{}]}'), files),
    ).toBeNull();
    expect(parseClothFiles(new TextEncoder().encode('null'), files)).toBeNull();
  });

  it('must belong to this splat: the row count, the hidden rows inside it, the check rows within 0.1 mm', () => {
    const { manifest, files } = clothFiles();
    const data = parseClothFiles(manifest, files)!;
    const centres: Record<number, [number, number, number]> = {
      2: [0.01, 1.0, 0.02],
      5: [-0.02, 0.98, 0.0],
    };
    const at = (row: number) => centres[row] ?? null;
    expect(clothRestMismatch(data, 10, at)).toBeNull();
    expect(clothRestMismatch(data, 11, at)).toMatch(/11/);
    // a manifest for 5 rows whose hidden rows name row 5
    const short = clothFiles(5);
    expect(clothRestMismatch(parseClothFiles(short.manifest, short.files)!, 5, at)).toMatch(
      /hidden row 5 is past/,
    );
    centres[5] = [-0.02, 0.9803, 0.0];
    expect(clothRestMismatch(data, 10, at)).toMatch(/row 5 moved/);
    expect(clothRestMismatch(data, 10, () => null)).toMatch(/not in the splat/);
    const shortRow = { ...data, manifest: { ...data.manifest, check: [[2, 0.01]] } };
    expect(clothRestMismatch(shortRow, 10, at)).toMatch(/short/);
  });

  it.each(['null', '{"pieces":[null]}', '{"pieces":[{"count":1.5}]}', '{"fill":{"count":null}}'])(
    'rejects malformed row counts in %s',
    (bad) => {
      const { manifest, files } = clothFiles();
      const doc = JSON.parse(new TextDecoder().decode(manifest)) as Record<string, unknown>;
      const override = JSON.parse(bad) as Record<string, unknown> | null;
      const bytes = new TextEncoder().encode(
        JSON.stringify(override === null ? null : { ...doc, ...override }),
      );
      expect(clothRowCount(bytes)).toBe(0);
      expect(parseClothFiles(bytes, files)).toBeNull();
    },
  );

  it.each([{ row: null }, { row: [2, null, 1, 0] }, { row: [2, Infinity, 1, 0] }])(
    'rejects malformed check rows without throwing (%j)',
    ({ row }) => {
      const { manifest, files } = clothFiles();
      const data = parseClothFiles(manifest, files)!;
      const invalid = { ...data, manifest: { ...data.manifest, check: [row] as number[][] } };
      expect(clothRestMismatch(invalid, 10, () => [0, 1, 0])).not.toBeNull();
    },
  );

  it('hide the character’s replaced rows in both packed layouts', () => {
    const hidden = new Uint32Array([2, 5, 7]);
    const records = new Float32Array(4 * 44).fill(0.9);
    // the chunk holds rows 4..7
    expect(clothHiddenLanes(records, 4, 4, hidden)).toBe(2);
    expect(records[(5 - 4) * 44 + 15]).toBe(0);
    expect(records[(7 - 4) * 44 + 15]).toBe(0);
    expect(records[(6 - 4) * 44 + 15]).toBeCloseTo(0.9);
    const floats = new Float32Array(10 * 36).fill(0.9);
    // rows 0..3 written at slot 6
    expect(clothHiddenSplit(floats, 6, 0, 4, hidden)).toBe(1);
    expect(floats[(6 + 2) * 36 + 15]).toBe(0);
    expect(floats[(6 + 1) * 36 + 15]).toBeCloseTo(0.9);
  });
});

describe('the garment file', () => {
  it('is read on a document as the vendored loader reads it', () => {
    const g = parseGarmentDoc(garmentDoc());
    expect(g.geometry.positions.length).toBe(12);
    expect(Array.from(g.geometry.indices)).toEqual([0, 1, 2, 0, 2, 3]);
    expect(g.geometry.edges.length).toBe(10);
    expect(g.geometry.bendPairs.length).toBe(2);
    expect(g.materialText).toContain('shorts');
    expect(() => parseGarmentDoc({})).toThrow(/vertices/);
  });
});

describe('the cloth sim', () => {
  it('dresses a garment on a body posed from the rig’s skin matrices and steps it', () => {
    // a body: a 20 x 20 cm quad at y = 0.9 under the garment, on one bone named as the package's joint
    const body = {
      positions: new Float32Array([-0.1, 0.9, -0.1, 0.1, 0.9, -0.1, 0.1, 0.9, 0.1, -0.1, 0.9, 0.1]),
      skinIndex: new Uint16Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      skinWeight: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
      index: new Uint32Array([0, 1, 2, 0, 2, 3]),
      bones: [
        {
          name: 'Hips',
          inverse: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
        },
      ],
    };
    const sim = createClothSim({
      body,
      jointNames: ['Hips'],
      pieces: [{ name: 'shorts', doc: garmentDoc() }],
    });
    expect(sim.pieces[0]?.vertexCount).toBe(4);
    expect(sim.note).toContain('shorts: 4 vertices');
    const identity = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const ms = sim.step(1 / 60, identity);
    expect(ms).toBeGreaterThanOrEqual(0);
    // an odd frame time reaches no sim: the particles stay finite and in place
    sim.step(Number.NaN, identity);
    sim.step(-1, identity);
    const p = sim.pieces[0].positions;
    for (const v of p) expect(Number.isFinite(v)).toBe(true);
    // the garment hangs near where it was dressed (within 20 cm of its rest after one frame)
    for (let i = 0; i < 4; i++) expect(Math.abs(p[i * 3 + 1] - 1.0)).toBeLessThan(0.2);
    sim.dispose();
  });
});

describe('optional cloth on the character', () => {
  it.each(['PLY', 'bindings', 'body', 'second GPU pass', 'GPU validation', 'valid'] as const)(
    'handles %s without losing captured clothing or leaking failed setup resources',
    async (scenario) => {
      const { manifest, files } = clothFiles();
      const doc = JSON.parse(new TextDecoder().decode(manifest)) as {
        check: number[][];
        fill: unknown;
        pieces: { name: string }[];
      };
      doc.check = [[2, 0, 0, 0]];
      doc.fill = null;
      if (scenario !== 'PLY') files.set('shorts.ply', gaussianPly(2));
      if (scenario !== 'bindings') files.set('shorts.bind.bin', bindings(2));
      if (scenario === 'second GPU pass' || scenario === 'GPU validation' || scenario === 'valid') {
        files.set('body_under.glb', new Uint8Array([42]));
        doc.pieces.push({ ...doc.pieces[0], name: 'second' });
      }

      const terminate = vi.fn();
      const destroys: ReturnType<typeof vi.fn>[] = [];
      const gpuPass = { setBindGroup() {}, setPipeline() {}, dispatchWorkgroups() {}, end() {} };
      let pipelines = 0;
      let scopes = 0;
      const device = {
        createBuffer() {
          const destroy = vi.fn();
          destroys.push(destroy);
          return { destroy };
        },
        queue: { writeBuffer() {}, submit() {} },
        createShaderModule() {},
        createBindGroupLayout() {},
        createPipelineLayout() {},
        createComputePipeline() {
          if (++pipelines === 3 && scenario === 'second GPU pass')
            throw new Error('injected GPU failure');
        },
        createBindGroup() {},
        createCommandEncoder: () => ({ beginComputePass: () => gpuPass, finish() {} }),
        pushErrorScope() {},
        popErrorScope() {
          return Promise.resolve(
            ++scopes === 2 && scenario === 'GPU validation'
              ? { message: 'injected GPU validation error' }
              : null,
          );
        },
      } as unknown as GPUDevice;
      vi.stubGlobal('GPUBufferUsage', { STORAGE: 128, COPY_DST: 8, UNIFORM: 64 });
      vi.stubGlobal('GPUShaderStage', { COMPUTE: 4 });
      vi.stubGlobal(
        'Worker',
        class {
          onmessage?: (message: { data: unknown }) => void;
          postMessage() {
            this.onmessage?.({
              data: {
                type: 'ready',
                note: 'test worker',
                pieces: doc.pieces.map(() => ({ positions: new Float32Array(12) })),
              },
            });
          }
          terminate = terminate;
        },
      );

      const rig = skinnedBody();
      const sink = createFakeSplatSink(20, rig);
      packedOpacities.length = 0;
      const descriptor = {
        version: 1,
        splatCount: 10,
        headVertexCount: 1,
        jointNames: ['Hips'],
        plyToCharacter: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        bounds: { center: [0, 0, 0], radius: 1 },
      } as AosrigSplatDescriptor;

      try {
        const runtime = await createAosrigSplat({
          bundle: {
            descriptor,
            level: { package: 'cloth-test', name: null, points: descriptor.splatCount },
            files: new Map([
              ['character.ply', gaussianPly(10)],
              ['bindings.bin', bindings(10)],
            ]),
            cloth: { manifest: new TextEncoder().encode(JSON.stringify(doc)), files },
          },
          rig,
          sink,
          renderer: {} as never,
          device,
          deform: 'wgsl',
          boneMask: 'all',
        });
        try {
          if (scenario === 'valid') {
            expect(runtime.cloth?.threaded).toBe(true);
            expect(packedOpacities).toEqual([0]);
            expect(sink.live.map((range) => range.count)).toEqual([14]);
            expect(terminate).not.toHaveBeenCalled();
          } else {
            expect(runtime.cloth).toBeNull();
            expect(packedOpacities).toEqual([0.5]);
            expect(sink.live.map((range) => range.count)).toEqual([10]);
            if (scenario === 'second GPU pass' || scenario === 'GPU validation') {
              expect(destroys).toHaveLength(10);
              for (const destroy of destroys) expect(destroy).toHaveBeenCalledTimes(1);
              expect(terminate).toHaveBeenCalledTimes(1);
            }
          }
        } finally {
          runtime.dispose();
        }
        expect(sink.live).toEqual([]);
        if (scenario === 'valid') {
          expect(destroys).toHaveLength(10);
          for (const destroy of destroys) expect(destroy).toHaveBeenCalledTimes(1);
          expect(terminate).toHaveBeenCalledTimes(1);
        }
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );
});
