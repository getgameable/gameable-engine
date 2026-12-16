import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ARKIT_COUNT, ARKIT_EYE_BLINK_LEFT } from '@gameable/animation';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBundleFaceMapper } from './faceMapper.js';
import {
  aosrigHeadLayout,
  aosrigStandPlan,
  pointsShCount,
  DEFAULT_CHARACTER_LOOK,
  loadAosrigSplatBundle,
  parseBindings,
  parseBindingShade,
  parseBindingsSliced,
  releaseSharedClips,
  parseCharacterLook,
  parseDescriptor,
  parseGaussianPly,
} from './format.js';
import { packGaussianChunk } from './packFast.js';

const fixture = new URL('../../test/fixtures/aosrig-splat/', import.meta.url);
const bytes = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(name, fixture)));
const descriptor = (): ReturnType<typeof parseDescriptor> =>
  parseDescriptor(JSON.parse(new TextDecoder().decode(bytes('character.json'))) as unknown);

describe('creator/engine export contract', () => {
  it('reads Python-exported records without reordering splats or joints', () => {
    const d = descriptor(),
      b = parseBindings(bytes('bindings.bin'), d),
      p = parseGaussianPly(bytes('character.ply'), 2);
    const { records } = packGaussianChunk(p, b, d.plyToCharacter, 0, 2);
    expect([...records.slice(0, 3)]).toEqual([0.25, 0.5, expect.closeTo(0.003, 7)]);
    expect([...records.slice(44, 47)]).toEqual([expect.closeTo(0.1, 7), expect.closeTo(0.1, 7), 0]);
    expect([...records.slice(4, 10)]).toEqual([
      expect.closeTo(0.0001, 7),
      0,
      0,
      expect.closeTo(0.0004, 7),
      0,
      expect.closeTo(0.0009, 7),
    ]);
    expect(records[27]).toBeGreaterThan(0); // facial influence
    expect(records[44 + 27]).toBe(0); // body-only record
    expect([...new Uint32Array(records.buffer).slice(16, 20)]).toEqual([0, 0, 0, 0]);
  });
  it('keeps raw PLY bytes unchanged while translating runtime centers', () => {
    const raw = bytes('character.ply'),
      before = raw.slice(),
      d = descriptor();
    d.plyToCharacter[7] = 1.3;
    const packed = packGaussianChunk(
      parseGaussianPly(raw, 2),
      parseBindings(bytes('bindings.bin'), d),
      d.plyToCharacter,
      0,
      2,
    );
    expect(packed.records[1]).toBeCloseTo(1.8);
    expect(raw).toEqual(before);
  });
  it.each([8, 12, 16, 20, 24, 28])('rejects corrupt binding header at %i', (offset) => {
    const raw = bytes('bindings.bin');
    new DataView(raw.buffer).setUint32(offset, 999, true);
    expect(() => parseBindings(raw, descriptor())).toThrow();
  });
  it('reads the records in slices to the same floats, and refuses what the whole reading refuses', async () => {
    const d = descriptor();
    const whole = parseBindings(bytes('bindings.bin'), d);
    const sliced = await parseBindingsSliced(bytes('bindings.bin'), d, true, () =>
      Promise.resolve(),
    );
    expect(Buffer.from(sliced.buffer).equals(Buffer.from(whole.buffer))).toBe(true);
    const raw = bytes('bindings.bin');
    new DataView(raw.buffer).setFloat32(32 + 4 * 4, Number.NaN, true);
    await expect(parseBindingsSliced(raw, d, true, () => Promise.resolve())).rejects.toThrow();
  });

  it('rejects truncated records, out-of-range indices, nonfinite and unnormalized weights', () => {
    const raw = bytes('bindings.bin');
    expect(() => parseBindings(raw.slice(0, -1), descriptor())).toThrow();
    for (const [offset, value] of [
      [32, 100],
      [48, NaN],
      [48, 2],
    ]) {
      const broken = raw.slice();
      const v = new DataView(broken.buffer);
      if (offset === 32) v.setUint32(offset, value, true);
      else v.setFloat32(offset, value, true);
      expect(() => parseBindings(broken, descriptor())).toThrow();
    }
  });
  it('rejects unsupported versions and paths escaping the extracted directory', () => {
    const d = descriptor();
    expect(() => parseDescriptor({ ...d, version: 2 })).toThrow();
    d.files['rig.glb'].src = '../rig.glb';
    expect(() => parseDescriptor(d)).toThrow();
  });
  it('takes a declared colour space of srgb or linear, leaves it absent, and refuses any other', () => {
    const d = descriptor();
    expect(parseDescriptor(d).colorSpace).toBeUndefined();
    expect(parseDescriptor({ ...d, colorSpace: 'srgb' }).colorSpace).toBe('srgb');
    expect(parseDescriptor({ ...d, colorSpace: 'linear' }).colorSpace).toBe('linear');
    expect(() => parseDescriptor({ ...d, colorSpace: 'rec709' })).toThrow();
    expect(() => parseDescriptor({ ...d, colorSpace: 1 })).toThrow();
  });
  it("takes a declared look (the four shapes, the two blends), refuses the lab's trained shape and unknown names; nothing declared is the colours as stored with the size-aware point (the default, chosen by eye against the other looks)", () => {
    const d = descriptor();
    expect(parseDescriptor(d).look).toBeUndefined();
    expect(parseDescriptor({ ...d, look: { pointShape: 'studio', blend: 'stored' } }).look).toEqual(
      { pointShape: 'studio', blend: 'stored' },
    );
    expect(parseDescriptor({ ...d, look: { blend: 'linear' } }).look).toEqual({ blend: 'linear' });
    expect(() => parseDescriptor({ ...d, look: { pointShape: 'trained' } })).toThrow();
    expect(() => parseDescriptor({ ...d, look: { blend: 'srgb' } })).toThrow();
    expect(() => parseDescriptor({ ...d, look: 'studio' })).toThrow();
    expect(DEFAULT_CHARACTER_LOOK).toEqual({ pointShape: 'size-aware', blend: 'stored' });
    expect(parseCharacterLook({ pointShape: 'full-opacity' }, 'test')).toEqual({
      pointShape: 'full-opacity',
    });
    expect(parseCharacterLook({ pointShape: 'size-aware' }, 'test')).toEqual({
      pointShape: 'size-aware',
    });
  });
  it('rejects malformed or truncated PLY', () => {
    expect(() => parseGaussianPly(bytes('character.ply').slice(0, -1), 2)).toThrow();
    expect(() => parseGaussianPly(bytes('character.ply'), 3)).toThrow();
  });
});

it('omits all-zero SH GPU storage but preserves nonzero directional coefficients', () => {
  const original = bytes('character.ply');
  const headerEnd = new TextDecoder().decode(original).indexOf('end_header\n') + 11;
  const header = new TextDecoder()
    .decode(original.subarray(0, headerEnd))
    .replace(
      'end_header\n',
      Array.from({ length: 45 }, (_, i) => `property float f_rest_${String(i)}\n`).join('') +
        'end_header\n',
    );
  const payload = new Float32Array(2 * 59);
  const originalView = new DataView(original.buffer, original.byteOffset + headerEnd);
  for (let i = 0; i < 2; i++)
    for (let k = 0; k < 14; k++)
      payload[i * 59 + k] = originalView.getFloat32((i * 14 + k) * 4, true);
  const prefix = new TextEncoder().encode(header);
  const raw = new Uint8Array(prefix.length + payload.byteLength);
  raw.set(prefix);
  raw.set(new Uint8Array(payload.buffer), prefix.length);
  const d = descriptor(),
    bindings = parseBindings(bytes('bindings.bin'), d);
  const zero = packGaussianChunk(parseGaussianPly(raw, 2), bindings, d.plyToCharacter, 0, 2);
  expect(zero.shCount).toBe(0);
  expect(zero.sh).toHaveLength(1);
  new DataView(raw.buffer).setFloat32(prefix.length + 14 * 4, 0.25, true);
  const directional = packGaussianChunk(parseGaussianPly(raw, 2), bindings, d.plyToCharacter, 0, 2);
  expect(directional.shCount).toBe(45);
  expect(directional.sh[0]).toBe(0.25);
});

describe('version 2 packages (the aosrig-v2 skeleton)', () => {
  const soma = new URL('../../test/fixtures/aosrig-splat-soma/', import.meta.url);
  const somaBytes = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(name, soma)));
  const names = (
    JSON.parse(new TextDecoder().decode(somaBytes('expected.json'))) as { names: string[] }
  ).names;
  const hex = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
  const packageFiles = (): Record<string, Uint8Array> => ({
    'character.ply': bytes('character.ply'),
    'bindings.bin': bytes('bindings.bin'),
    'head.aosrig': new Uint8Array([1, 2, 3]),
    'skeleton.json': somaBytes('skeleton.json'),
    'clips.json': somaBytes('clips.json'),
  });
  const v2 = (files = packageFiles()): Record<string, unknown> => ({
    ...(descriptor() as unknown as Record<string, unknown>),
    version: 2,
    rig: 'aosrig-v2',
    jointNames: names,
    clips: ['ual_celebration'],
    files: Object.fromEntries(
      Object.entries(files).map(([name, b]) => [name, { src: name, sha256: hex(b) }]),
    ),
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps the declared decoder refusal and the base binding when the UV file is unavailable', async () => {
    const files = packageFiles();
    const asset = (src: string) => ({ src, sha256: 'a'.repeat(64) });
    const faceDecoder = {
      src: 'uvbind.bin',
      at: 0,
      rows: 1,
      cage: asset('cage.bin'),
      remap: asset('remap.json'),
      basis: asset('basis.bin'),
    };
    const desc = { ...v2(files), faceDecoder, uvAttachment: asset('uvbind.bin') };
    const fetch = (input: RequestInfo | URL) => {
      const path = new URL(input instanceof Request ? input.url : String(input)).pathname.slice(6);
      if (path === 'character.json') return Promise.resolve(Response.json(desc));
      const body = files[path];
      return Promise.resolve(
        path in files
          ? new Response(body as Uint8Array<ArrayBuffer>)
          : new Response(null, { status: 404 }),
      );
    };
    const bundle = await loadAosrigSplatBundle('http://game.test/hero/character.json', undefined, {
      fetch,
    });
    expect(bundle.files.get('bindings.bin')).toEqual(files['bindings.bin']);
    expect(bundle.uvAttachment).toBeUndefined();
    expect(bundle.faceDecoder).toBeUndefined();
    expect(bundle.faceDecoderRefused?.info).toEqual(faceDecoder);
    expect(bundle.faceDecoderRefused?.reason).toContain('UV attachment');
  });

  it.each(['missing', 'wrong width', 'valid'])(
    'maps a blink when the declared face table is %s',
    async (table) => {
      const tableBytes = new Uint8Array(new Float32Array([3]).buffer);
      const tablePath = '/hero/face/arkit.bin';
      const files = packageFiles();
      const desc = {
        ...v2(files),
        face: {
          arkit: {
            src: 'face/arkit.bin',
            sha256: hex(tableBytes),
            version: 1,
            coeffs: 1,
            channels: ['EyeBlinkLeft'],
            pairs: [],
            gaze: {},
            bytes: tableBytes.length,
          },
        },
      };
      const fetch = vi.fn((input: RequestInfo | URL) => {
        const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
        if (path === '/hero/character.json') return Promise.resolve(Response.json(desc));
        const name = path.slice(6);
        if (path === tablePath && table !== 'missing') {
          return Promise.resolve(new Response(tableBytes));
        }
        if (!(name in files)) return Promise.resolve(new Response('', { status: 404 }));
        return Promise.resolve(new Response(files[name] as Uint8Array<ArrayBuffer>));
      });
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const exprDim = table === 'wrong width' ? 2 : 1;
      const left = new Float32Array(exprDim);
      left[0] = -2;
      const bundle = await loadAosrigSplatBundle(
        'http://game.test/hero/character.json',
        undefined,
        {
          fetch,
          blinkRows: { left, right: new Float32Array(exprDim) },
        },
      );
      expect(bundle.faceArkit?.info.coeffs).toBe(table === 'missing' ? undefined : 1);
      const mapper = createBundleFaceMapper(bundle, {
        dim: exprDim + 4,
        exprDim,
        gazeDim: 4,
        regions: [['left_eye', exprDim]],
        reduced: { left_eye: exprDim },
      });
      const arkit = new Float32Array(ARKIT_COUNT);
      arkit[ARKIT_EYE_BLINK_LEFT] = 1;
      const out = new Float32Array(mapper.dim);
      mapper.map(arkit, out);
      expect(out[0]).toBe(table === 'valid' ? 3 : -2);
    },
  );

  it('reads a version 2 descriptor and refuses one that mixes the versions', () => {
    const d = parseDescriptor(v2());
    expect(d.version).toBe(2);
    expect(d.clips).toEqual(['ual_celebration']);
    expect(() => parseDescriptor({ ...v2(), rig: 'aosrig_v0' })).toThrow();
    expect(() => parseDescriptor({ ...descriptor(), rig: 'aosrig-v2' })).toThrow();
    expect(() => parseDescriptor({ ...v2(), version: 3 })).toThrow();
    expect(() =>
      parseDescriptor({ ...v2(), jointNames: names.filter((n) => n !== 'Hips') }),
    ).toThrow();
    expect(() => parseDescriptor({ ...v2(), clips: ['a', 'a'] })).toThrow(/repeated/);
    expect(() => parseDescriptor({ ...v2(), clips: undefined })).toThrow(/clip names/);
    expect(() =>
      parseDescriptor({ ...v2(), corrective: { index: 'corrective/index.json' } }),
    ).toThrow(/no pose corrections/);
    const noSkeleton = v2();
    delete (noSkeleton.files as Record<string, unknown>)['skeleton.json'];
    expect(() => parseDescriptor(noSkeleton)).toThrow(/skeleton\.json/);
  });

  it('loads a package: every file hashed, the skeleton and clips read, shared clips after', async () => {
    const files = packageFiles();
    const clip = (
      JSON.parse(new TextDecoder().decode(files['clips.json'])) as {
        clips: Record<string, unknown>[];
      }
    ).clips[0];
    const shared = new TextEncoder().encode(
      JSON.stringify({
        format: 'soma-clips',
        version: 1,
        space: 'soma',
        clips: [{ ...clip, name: 'shared_wave' }, clip],
      }),
    );
    const served: Record<string, Uint8Array | undefined> = {
      '/hero/character.json': new TextEncoder().encode(JSON.stringify(v2(files))),
      '/clips/shared.json': shared,
      ...Object.fromEntries(Object.entries(files).map(([n, b]) => [`/hero/${n}`, b])),
    };
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      const path = new URL(url).pathname;
      asked.push(path);
      const body = served[path];
      return Promise.resolve(
        body ? new Response(body as Uint8Array<ArrayBuffer>) : new Response('', { status: 404 }),
      );
    });
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const bundle = await loadAosrigSplatBundle('http://game.test/hero/character.json', undefined, {
      clipFiles: ['../clips/shared.json', '/clips/missing.json'],
    });
    expect(bundle.soma?.skeleton.joints).toHaveLength(110);
    // the package's own clip, then the shared one; a shared clip of a name it has is left out
    expect(bundle.soma?.clips.map((c) => c.name)).toEqual(['ual_celebration', 'shared_wave']);
    expect([...bundle.files.keys()].sort()).toEqual([
      'bindings.bin',
      'character.ply',
      'head.aosrig',
    ]);
    expect(asked).not.toContain('/hero/corrective/index.json');
    expect(asked).toContain('/clips/missing.json');
    expect(bundle.corrective).toBeUndefined();
  });

  // A .aosrig of three blobs, the expression table in the middle as the studio's packs have it, over 256 KB.
  const rigFile = (extra: Record<string, unknown> = {}): Uint8Array => {
    const blobs: [string, number, number][] = [
      ['neutral', 24, 1],
      ['basis', 300_000, 2],
      ['faces', 36, 3],
    ];
    let header = '';
    let placed: { name: string; dtype: string; offset: number; byteLength: number }[] = [];
    let total = 0;
    for (let pass = 0; pass < 3; pass++) {
      let at = (16 + new TextEncoder().encode(header).length + 3) & ~3;
      placed = blobs.map(([name, n]) => {
        const b = { name, dtype: 'u8', offset: at, byteLength: n };
        at = (at + n + 3) & ~3;
        return b;
      });
      total = at;
      header = JSON.stringify({ version: 1, model: 'gnm', buffers: placed, ...extra });
    }
    const out = new Uint8Array(total);
    const head = new TextEncoder().encode(header);
    out.set(new TextEncoder().encode('AOSRIG01'));
    new DataView(out.buffer).setUint32(8, head.length, true);
    new DataView(out.buffer).setUint32(12, total, true);
    out.set(head, 16);
    placed.forEach((b, k) => out.fill(blobs[k][2], b.offset, b.offset + b.byteLength));
    return out;
  };
  /** A host for the package: byte ranges answered (206) when `ranges`, else every ask answered whole. */
  const host = (served: Record<string, Uint8Array | undefined>, ranges: boolean): string[] => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      const range = (init?.headers as Record<string, string> | undefined)?.Range;
      asked.push(range ? `${path} ${range}` : path);
      const body = served[path];
      if (!body) return Promise.resolve(new Response('', { status: 404 }));
      const m = range && ranges ? /^bytes=(\d+)-(\d+)$/.exec(range) : null;
      if (m) {
        const a = Number(m[1]),
          b = Math.min(Number(m[2]), body.length - 1);
        return Promise.resolve(new Response(body.slice(a, b + 1), { status: 206 }));
      }
      return Promise.resolve(new Response(body as Uint8Array<ArrayBuffer>));
    });
    return asked;
  };
  /** The package with a real-shaped head, and a shared pack of its own clip and one more. */
  const standingPackage = (packName: string, rig = rigFile()) => {
    // (the fixture's bindings, said for the version 2 skeleton's joints: the loader reads them ahead)
    const bindings = bytes('bindings.bin');
    new DataView(bindings.buffer, bindings.byteOffset).setUint32(24, names.length, true);
    const files: Record<string, Uint8Array> = {
      ...packageFiles(),
      'bindings.bin': bindings,
      'head.aosrig': rig,
      'body.glb': new Uint8Array([9, 8, 7, 6]),
    };
    const clip = (
      JSON.parse(new TextDecoder().decode(files['clips.json'])) as {
        clips: Record<string, unknown>[];
      }
    ).clips[0];
    const pack = new TextEncoder().encode(
      JSON.stringify({
        format: 'soma-clips',
        version: 1,
        space: 'soma',
        clips: [{ ...clip, name: packName }, clip],
      }),
    );
    const d = {
      ...v2(files),
      // (sized, for the load's progress)
      files: Object.fromEntries(
        Object.entries(files).map(([name, b]) => [
          name,
          { src: name, sha256: hex(b), bytes: b.length },
        ]),
      ),
      sharedClips: {
        src: '../shared.json',
        sha256: hex(pack),
        format: 'soma-clips',
        clips: [packName, 'ual_celebration'],
      },
    };
    const served: Record<string, Uint8Array | undefined> = {
      '/hero/character.json': new TextEncoder().encode(JSON.stringify(d)),
      '/shared.json': pack,
      ...Object.fromEntries(Object.entries(files).map(([n, b]) => [`/hero/${n}`, b])),
    };
    return { files, served };
  };

  it('stands first: of the face rig every blob but its expression table, by two byte ranges; the table and the shared pack after', async () => {
    releaseSharedClips();
    const { files, served } = standingPackage('pack_wave');
    const asked = host(served, true);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const bundle = await loadAosrigSplatBundle('http://game.test/hero/character.json', undefined, {
      standFirst: true,
      bodyLater: true,
    });
    const whole = files['head.aosrig'];
    const plan = aosrigStandPlan(whole);
    expect(plan).not.toBeNull();
    if (!plan) return;
    const head = bundle.files.get('head.aosrig') ?? new Uint8Array(0);
    expect(head.length).toBe(whole.length);
    expect(head.subarray(0, plan.tableFrom)).toEqual(whole.subarray(0, plan.tableFrom));
    expect(head.subarray(plan.tableTo)).toEqual(whole.subarray(plan.tableTo));
    expect(head.subarray(plan.tableFrom, plan.tableTo).every((x) => x === 0)).toBe(true);
    expect(asked).toContain('/hero/head.aosrig bytes=0-262143');
    expect(asked).toContain(
      `/hero/head.aosrig bytes=${String(plan.tableTo)}-${String(whole.length - 1)}`,
    );
    // nothing of the table, nor of the pack, nor the body's mesh, before he stands
    expect(asked).not.toContain('/hero/head.aosrig');
    expect(asked).not.toContain('/shared.json');
    expect(asked).not.toContain('/hero/body.glb');
    expect(bundle.files.has('body.glb')).toBe(false);
    expect(bundle.soma?.clips.map((c) => c.name)).toEqual(['ual_celebration']);
    // then: the whole head, hash-checked, and the pack's clips but the one the package has
    expect(await bundle.later?.head?.()).toEqual(whole);
    expect(asked).toContain('/hero/head.aosrig');
    const more = await bundle.later?.sharedClips?.(() => Promise.resolve());
    expect(more?.map((c) => c.name)).toEqual(['pack_wave']);
    expect(await bundle.later?.body?.()).toEqual(files['body.glb']);
    // the bindings read while the points came: what the build would read itself
    const d = parseDescriptor(
      JSON.parse(new TextDecoder().decode(served['/hero/character.json'])) as unknown,
    );
    expect(bundle.readAhead?.records).toEqual(parseBindings(files['bindings.bin'], d, false));
    expect(bundle.readAhead?.shade ?? null).toEqual(parseBindingShade(files['bindings.bin'], d));
  });

  it.each([
    { intent: 'included', clipFiles: ['/host.json'], loop: false, packDeferred: false },
    { intent: 'style', clipFiles: ['/host.json'], loop: true, packDeferred: true },
    { intent: 'included', clipFiles: [], loop: false, packDeferred: true },
  ])(
    'preserves shared clip precedence for $intent animation with host files $clipFiles',
    async ({ intent, clipFiles, loop, packDeferred }) => {
      const { files, served } = standingPackage('pack_wave');
      const decode = (path: string): Record<string, unknown> =>
        JSON.parse(new TextDecoder().decode(served[path])) as Record<string, unknown>;
      const encode = (value: unknown): Uint8Array =>
        new TextEncoder().encode(JSON.stringify(value));
      const descriptor = decode('/hero/character.json');
      served['/hero/character.json'] = encode({ ...descriptor, animation: { intent } });
      const pack = decode('/shared.json');
      const [wave] = pack.clips as Record<string, unknown>[];
      served['/host.json'] = encode({ ...pack, clips: [{ ...wave, loop: true }] });

      for (const standFirst of [false, true]) {
        releaseSharedClips();
        const asked = host(served, true);
        const bundle = await loadAosrigSplatBundle(
          'http://game.test/hero/character.json',
          undefined,
          {
            standFirst,
            clipFiles,
            clipFilesWin: true,
          },
        );
        const deferred = standFirst && packDeferred;
        const packRequestsAtStand = asked.filter((path) => path === '/shared.json').length;
        const later = await bundle.later?.sharedClips?.(() => Promise.resolve());
        expect(asked.filter((path) => path === '/shared.json')).toHaveLength(1);
        const clips = [...(bundle.soma?.clips ?? []), ...(later ?? [])];
        expect(clips.filter((clip) => clip.name === 'pack_wave').map((clip) => clip.loop)).toEqual([
          loop,
        ]);
        expect(packRequestsAtStand).toBe(deferred ? 0 : 1);
        if (standFirst) {
          expect(asked).toContain('/hero/head.aosrig bytes=0-262143');
          expect(asked).not.toContain('/hero/head.aosrig');
          expect(await bundle.later?.head?.()).toEqual(files['head.aosrig']);
          expect(asked.filter((path) => path === '/hero/head.aosrig')).toHaveLength(1);
        }
      }
    },
  );

  it('has the hash-checked package DEC1 block before the first frame, while the head is deferred', async () => {
    const { served } = standingPackage('pack_dec1');
    const d = JSON.parse(new TextDecoder().decode(served['/hero/character.json'])) as Record<
      string,
      unknown
    >;
    const uv = new Uint8Array(80);
    uv.set(new TextEncoder().encode('GUV2'));
    uv.set(new TextEncoder().encode('DEC1'), 32);
    new DataView(uv.buffer).setUint32(36, 1, true);
    const asset = (src: string) => ({ src, sha256: hex(uv) });
    const faceDecoder = {
      src: 'uvbind.bin',
      at: 32,
      rows: 1,
      cage: asset('cage.bin'),
      remap: asset('remap.json'),
      basis: asset('basis.bin'),
    };
    served['/hero/uvbind.bin'] = uv;
    served['/hero/character.json'] = new TextEncoder().encode(
      JSON.stringify({ ...d, uvAttachment: asset('uvbind.bin'), faceDecoder }),
    );
    const asked = host(served, true);
    const bundle = await loadAosrigSplatBundle('http://game.test/hero/character.json', undefined, {
      standFirst: true,
    });
    expect(asked).not.toContain('/hero/uvbind.bin bytes=0-31');
    expect(asked.filter((path) => path === '/hero/uvbind.bin')).toHaveLength(1);
    expect(bundle.later?.uvAttachment).toBeNull();
    expect(bundle.later?.head).toBeTypeOf('function');
    expect(asked).not.toContain('/hero/head.aosrig');
    expect(bundle.faceDecoderRefused).toBeUndefined();
    expect(bundle.uvAttachment).toEqual(uv);
    expect(bundle.faceDecoder).toEqual({
      info: faceDecoder,
      rows: Uint32Array.of(0),
      block: uv.slice(32),
    });
  });

  it('reads a shared clip pack after the worker fails with its transferred bytes', async () => {
    vi.resetModules();
    const { loadAosrigSplatBundle: load } = await import('./format.js');
    const { served } = standingPackage('pack_after_worker_error');
    const asked = host(served, true);
    const detached = vi.fn();
    class FailingWorker {
      onerror?: () => void;

      postMessage(message: { bytes: ArrayBuffer }, transfer: ArrayBuffer[]) {
        structuredClone(message, { transfer });
        detached(message.bytes.byteLength);
        queueMicrotask(() => this.onerror?.());
      }

      terminate() {}
    }
    vi.stubGlobal('Worker', FailingWorker);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const bundle = await load('http://game.test/hero/character.json', undefined, {
      standFirst: true,
    });
    const more = await bundle.later?.sharedClips?.(() => Promise.resolve());
    expect(detached).toHaveBeenCalledExactlyOnceWith(0);
    expect(asked.filter((path) => path === '/shared.json')).toHaveLength(1);
    expect(more?.map((clip) => clip.name)).toEqual(['pack_after_worker_error']);
  });

  it('stands first with the whole face rig where the host does not answer byte ranges, as before', async () => {
    releaseSharedClips();
    const { files, served } = standingPackage('pack_jump');
    const asked = host(served, false);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const bundle = await loadAosrigSplatBundle('http://game.test/hero/character.json', undefined, {
      standFirst: true,
    });
    expect(bundle.files.get('head.aosrig')).toEqual(files['head.aosrig']);
    expect(asked).toContain('/hero/head.aosrig');
    expect(bundle.later?.head ?? null).toBeNull();
    // the body's mesh before the stand when the host does not ask for it after
    expect(bundle.files.get('body.glb')).toEqual(files['body.glb']);
    expect(bundle.later?.body ?? null).toBeNull();
    // the pack still comes after he stands
    expect(asked).not.toContain('/shared.json');
    expect(bundle.later?.sharedClips).not.toBeNull();
  });

  // a head with a mouth, as the studio's packs have one
  const mouthed = (): Uint8Array => rigFile({ mouth: { groups: [] } });
  /** A closed mouth's inside points (`mouth_hidden.bin`): one point between two lip vertices. */
  const mouthHiddenBin = (): Uint8Array => {
    const out = new Uint8Array(36 + 16);
    out.set(new TextEncoder().encode('AOSMHD01'));
    const v = new DataView(out.buffer);
    v.setUint32(8, 1, true);
    [0, 1, 0, 0, 0, 1].forEach((x, i) => {
      v.setFloat32(12 + i * 4, x, true);
    });
    [0, 1, 0, 1].forEach((x, i) => {
      v.setUint32(36 + i * 4, x, true);
    });
    return out;
  };
  const teethFiles = (): Record<string, Uint8Array> => ({
    '/hero/teeth.json': new TextEncoder().encode(
      JSON.stringify({ ply: 'teeth.ply', binding: 'teeth.bin', points: 1 }),
    ),
    '/hero/teeth.ply': new Uint8Array([1]),
    '/hero/teeth.bin': new Uint8Array([1]),
  });
  it.each([
    ["the closed mouth's points", { '/hero/mouth_hidden.bin': mouthHiddenBin() }, {}, true],
    ['teeth asked for', teethFiles(), { teeth: true }, true],
    ['teeth not asked for', teethFiles(), { teeth: false }, false],
    ['no mouth file', {}, { teeth: true }, false],
  ])(
    'with a mouth in the head and %s, the table comes before the stand where the mouth is built from it',
    async (_what, mouthFiles, options, whole) => {
      releaseSharedClips();
      const rig = mouthed();
      const { served } = standingPackage('pack_mouth', rig);
      const asked = host({ ...served, ...mouthFiles }, true);
      vi.spyOn(console, 'info').mockImplementation(() => undefined);
      const progress: [number, number][] = [];
      const bundle = await loadAosrigSplatBundle(
        'http://game.test/hero/character.json',
        undefined,
        {
          standFirst: true,
          onProgress: (done, total) => progress.push([done, total]),
          ...options,
        },
      );
      // the lips' edges are read off the table as the mouth is built (`buildLipEdges`): whole, or not there to build
      if (whole) {
        expect(bundle.later?.head ?? null).toBeNull();
        expect(Buffer.from(bundle.files.get('head.aosrig') ?? []).equals(rig)).toBe(true);
        expect(asked).toContain('/hero/head.aosrig');
      } else {
        expect(bundle.later?.head).not.toBeNull();
        expect(asked).not.toContain('/hero/head.aosrig');
      }
      // the rest still comes after he stands
      expect(asked).not.toContain('/shared.json');
      expect(bundle.later?.sharedClips).not.toBeNull();
      // (never more said to have come than is coming, but the mouth's own few bytes, unsized here)
      expect(Math.max(...progress.map(([done, total]) => done - total))).toBeLessThan(1000);
    },
  );

  it('a shared pack the first character to ask for it gave up on still comes to the next', async () => {
    releaseSharedClips();
    const { served } = standingPackage('pack_shared');
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    let letPack: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      letPack = resolve;
    });
    let packAsks = 0;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      const body = served[path];
      if (!body) return new Response('', { status: 404 });
      if (path === '/shared.json') {
        packAsks += 1;
        await new Promise<void>((resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
          void gate.then(resolve);
        });
      }
      return new Response(body as Uint8Array<ArrayBuffer>);
    });
    const load = (signal?: AbortSignal) =>
      loadAosrigSplatBundle('http://game.test/hero/character.json', signal, { standFirst: true });
    const leaving = new AbortController();
    const first = await load(leaving.signal);
    const second = await load();
    const pause = (): Promise<void> => Promise.resolve();
    const firstClips = first.later?.sharedClips?.(pause);
    const secondClips = second.later?.sharedClips?.(pause);
    leaving.abort();
    letPack();
    expect((await secondClips)?.map((c) => c.name)).toEqual(['pack_shared']);
    expect(packAsks).toBe(1);
    await firstClips;
  });

  it("tells a head's layout and the points' harmonics from their first bytes, while the rest still comes", async () => {
    // the head's header: its layout
    const head = rigFile();
    const hl = new DataView(head.buffer).getUint32(8, true);
    const header = JSON.parse(new TextDecoder().decode(head.subarray(16, 16 + hl))) as Record<
      string,
      unknown
    >;
    const said = JSON.stringify({
      ...header,
      vertexCount: 17821,
      coeffCount: 383,
      joints: ['head'],
    });
    const withLayout = new Uint8Array(16 + said.length);
    withLayout.set(head.subarray(0, 16));
    new DataView(withLayout.buffer).setUint32(8, said.length, true);
    withLayout.set(new TextEncoder().encode(said), 16);
    expect(aosrigHeadLayout(withLayout)).toEqual({ V: 17821, E: 383, J: 1, useStitch: false });
    expect(aosrigHeadLayout(head)).toBeNull();
    expect(aosrigHeadLayout(withLayout.subarray(0, 20))).toBeNull();
    // the points: a plain PLY lists its f_rest properties, the packed file says its count
    expect(pointsShCount(bytes('character.ply'))).toBe(
      (
        new TextDecoder().decode(bytes('character.ply').subarray(0, 4096)).match(/f_rest_\d+/g) ??
        []
      ).length,
    );
    const packed = JSON.stringify({ format: 'aosrig-splat-packed', shCount: 24 });
    const psp = new Uint8Array(12 + packed.length);
    psp.set(new TextEncoder().encode('AOSPSP01'));
    new DataView(psp.buffer).setUint32(8, packed.length, true);
    psp.set(new TextEncoder().encode(packed), 12);
    expect(pointsShCount(psp)).toBe(24);
    expect(pointsShCount(psp.subarray(0, 14))).toBeNull();
    // the loader tells both, the points' while they still stream
    releaseSharedClips();
    const { served } = standingPackage('pack_look');
    host(served, true);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const heads: unknown[] = [];
    const harmonics: number[] = [];
    await loadAosrigSplatBundle('http://game.test/hero/character.json', undefined, {
      standFirst: true,
      onHeadLayout: (layout) => heads.push(layout),
      onPointsHeader: (k) => harmonics.push(k),
    });
    // (the fixture's head says no layout; the points' harmonics come once)
    expect(heads).toEqual([]);
    expect(harmonics).toEqual([pointsShCount(bytes('character.ply'))]);
  });

  it('reads where the expression table lies, and refuses a header it cannot trust', () => {
    const rig = rigFile();
    const plan = aosrigStandPlan(rig);
    expect(plan?.total).toBe(rig.length);
    expect(plan && plan.tableTo - plan.tableFrom).toBe(300_000);
    expect(aosrigStandPlan(rig.subarray(0, 20))).toBeNull();
    const notRig = rig.slice();
    notRig[0] = 0x42;
    expect(aosrigStandPlan(notRig)).toBeNull();
    // a blob that shares the table's bytes
    const hl = new DataView(rig.buffer).getUint32(8, true);
    const header = JSON.parse(new TextDecoder().decode(rig.subarray(16, 16 + hl))) as {
      buffers: { name: string; offset: number }[];
    };
    header.buffers[2].offset = header.buffers[1].offset + 8;
    const text = new TextEncoder().encode(JSON.stringify(header).padEnd(hl, ' '));
    const overlapping = rig.slice();
    overlapping.set(text.subarray(0, hl), 16);
    expect(aosrigStandPlan(overlapping)).toBeNull();
  });

  it('hands the first part of the points before the whole points, and skips one that does not match', async () => {
    const files = packageFiles();
    const first = new Uint8Array([7, 7, 7, 7]);
    const served: Record<string, Uint8Array | undefined> = {
      '/hero/character.json': new TextEncoder().encode(JSON.stringify(v2(files))),
      '/hero/first.psp': first,
      ...Object.fromEntries(Object.entries(files).map(([n, b]) => [`/hero/${n}`, b])),
    };
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      const path = new URL(url).pathname;
      asked.push(path);
      const body = served[path];
      return Promise.resolve(
        body ? new Response(body as Uint8Array<ArrayBuffer>) : new Response('', { status: 404 }),
      );
    });
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const handed: string[] = [];
    const options = (sha256: string) => ({
      sharedClips: false,
      firstPoints: { src: 'first.psp', sha256, count: 1 },
      onFirstPoints: (ply: Uint8Array) => handed.push(`first:${String(ply.length)}`),
      onPoints: (ply: Uint8Array) => handed.push(`whole:${String(ply.length)}`),
    });
    await loadAosrigSplatBundle(
      'http://game.test/hero/character.json',
      undefined,
      options(hex(first)),
    );
    expect(handed).toEqual(['first:4', `whole:${String(files['character.ply'].length)}`]);
    expect(asked.slice(0, 3)).toEqual([
      '/hero/character.json',
      '/hero/first.psp',
      '/hero/character.ply',
    ]);
    handed.length = 0;
    await loadAosrigSplatBundle(
      'http://game.test/hero/character.json',
      undefined,
      options('0'.repeat(64)),
    );
    expect(handed).toEqual([`whole:${String(files['character.ply'].length)}`]);
    expect(info).toHaveBeenCalledWith(
      'aosrig-splat: the first part of the points was not drawn:',
      expect.any(Error),
    );
  });

  it('resolves every file beside where a redirect ended, not the address asked for', async () => {
    const files = packageFiles();
    const pack = new TextEncoder().encode(
      JSON.stringify({ format: 'soma-clips', version: 1, space: 'soma', clips: [] }),
    );
    const descriptor = {
      ...v2(files),
      sharedClips: {
        src: '../soma_ready_clips.json',
        sha256: hex(pack),
        bytes: pack.length,
        format: 'soma-clips',
      },
    };
    const served: Record<string, Uint8Array | undefined> = {
      '/pub/simon/v7/character.json': new TextEncoder().encode(JSON.stringify(descriptor)),
      '/pub/simon/soma_ready_clips.json': pack,
      ...Object.fromEntries(Object.entries(files).map(([n, b]) => [`/pub/simon/v7/${n}`, b])),
    };
    const asked: string[] = [];
    // The stable address answers 302 to the current version; fetch follows it, and the response
    // says where it ended (Response.url), as a browser's does.
    const redirecting = (input: RequestInfo | URL): Promise<Response> => {
      const url = new URL(input as string);
      const path = url.pathname === '/c/simon' ? '/pub/simon/v7/character.json' : url.pathname;
      asked.push(path);
      const body = served[path];
      const response = body
        ? new Response(body as Uint8Array<ArrayBuffer>)
        : new Response('', { status: 404 });
      Object.defineProperty(response, 'url', { value: `https://studio.test${path}` });
      return Promise.resolve(response);
    };
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const bundle = await loadAosrigSplatBundle('https://studio.test/c/simon', undefined, {
      fetch: redirecting,
    });
    expect(bundle.soma?.skeleton.joints).toHaveLength(110);
    expect(asked).toContain('/pub/simon/v7/character.ply');
    expect(asked).toContain('/pub/simon/soma_ready_clips.json');
    expect(asked.filter((p) => p.startsWith('/c/'))).toEqual([]);
  });

  it('asks only for the optional files the package lists, so no 404 reaches the console', async () => {
    const files = packageFiles();
    const listing = Object.entries(files).map(([path, b]) => ({ path, bytes: b.length }));
    const descriptor = { ...v2(files), package: { files: listing } };
    const served: Record<string, Uint8Array | undefined> = {
      '/q/hero/character.json': new TextEncoder().encode(JSON.stringify(descriptor)),
      ...Object.fromEntries(Object.entries(files).map(([n, b]) => [`/q/hero/${n}`, b])),
    };
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      const path = new URL(url).pathname;
      asked.push(path);
      const body = served[path];
      return Promise.resolve(
        body ? new Response(body as Uint8Array<ArrayBuffer>) : new Response('', { status: 404 }),
      );
    });
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    await loadAosrigSplatBundle('http://game.test/q/hero/character.json', undefined, {
      sharedClips: false,
    });
    expect(asked.filter((p) => !served[p])).toEqual([]);
  });

  it('refuses a malformed package listing rather than dropping its hashes', () => {
    const withListing = (files: unknown): unknown => ({ ...v2(), package: { files } });
    expect(() => parseDescriptor(withListing([{ bytes: 4 }]))).toThrow(/package listing/);
    expect(() =>
      parseDescriptor(withListing([{ path: 'teeth.json', bytes: 4, sha256: 'nope' }])),
    ).toThrow(/package listing/);
    expect(() => parseDescriptor(withListing('teeth.json'))).toThrow(/package listing/);
  });

  it('keeps a listed file without a size, counting it 0 and saying so', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const sha256 = 'a'.repeat(64);
    const d = parseDescriptor({ ...v2(), package: { files: [{ path: 'teeth.json', sha256 }] } });
    expect(d.package?.files).toEqual([{ path: 'teeth.json', sha256, bytes: 0 }]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('teeth.json'));
  });

  it('reports progress against the sizes the package lists, ending at done', async () => {
    const files = packageFiles();
    const listing = Object.entries(files).map(([path, b]) => ({ path, bytes: b.length }));
    const descriptor = { ...v2(files), package: { files: listing } };
    const served: Record<string, Uint8Array | undefined> = {
      '/p/hero/character.json': new TextEncoder().encode(JSON.stringify(descriptor)),
      ...Object.fromEntries(Object.entries(files).map(([n, b]) => [`/p/hero/${n}`, b])),
    };
    vi.stubGlobal('fetch', (url: string) => {
      const body = served[new URL(url).pathname];
      return Promise.resolve(
        body ? new Response(body as Uint8Array<ArrayBuffer>) : new Response('', { status: 404 }),
      );
    });
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const calls: [number, number][] = [];
    await loadAosrigSplatBundle('http://game.test/p/hero/character.json', undefined, {
      sharedClips: false,
      onProgress: (loaded, total) => calls.push([loaded, total]),
    });
    const expected = Object.values(files).reduce((n, b) => n + b.length, 0);
    expect(calls[0]).toEqual([0, expected]);
    expect(calls.at(-1)).toEqual([expected, expected]);
    for (let k = 1; k < calls.length; k++)
      expect(calls[k][0]).toBeGreaterThanOrEqual(calls[k - 1][0]);
  });

  it("fetches every file through the host's fetch when it gives one (a private store's key)", async () => {
    const files = packageFiles();
    const served: Record<string, Uint8Array | undefined> = {
      '/ogs/character.json': new TextEncoder().encode(JSON.stringify(v2(files))),
      ...Object.fromEntries(Object.entries(files).map(([n, b]) => [`/ogs/${n}`, b])),
    };
    vi.stubGlobal('fetch', () => Promise.reject(new Error('the global fetch sends no key')));
    const keyed: string[] = [];
    const hostFetch = (input: RequestInfo | URL): Promise<Response> => {
      // the loader asks by URL string
      const path = new URL(input as string).pathname;
      keyed.push(path);
      const body = served[path];
      return Promise.resolve(
        body ? new Response(body as Uint8Array<ArrayBuffer>) : new Response('', { status: 404 }),
      );
    };
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const bundle = await loadAosrigSplatBundle('https://aam.test/ogs/character.json', undefined, {
      fetch: hostFetch,
      sharedClips: false,
    });
    expect([...bundle.files.keys()].sort()).toEqual([
      'bindings.bin',
      'character.ply',
      'head.aosrig',
    ]);
    expect(keyed).toContain('/ogs/character.json');
    expect(keyed).toContain('/ogs/character.ply');
    expect(keyed).toContain('/ogs/bindings.bin');
  });

  it("names each file's hash to the fetch, and asks again past a copy that does not match", async () => {
    const files = packageFiles();
    const served: Record<string, Uint8Array | undefined> = {
      '/ogs/character.json': new TextEncoder().encode(JSON.stringify(v2(files))),
      ...Object.fromEntries(Object.entries(files).map(([n, b]) => [`/ogs/${n}`, b])),
    };
    const asked: { path: string; sha256?: string; cache?: RequestCache }[] = [];
    // A cache's copy of the head that is not the head any more: only the network's answer (cache: 'reload') is.
    const hostFetch = (
      input: RequestInfo | URL,
      init?: RequestInit & { sha256?: string },
    ): Promise<Response> => {
      const path = new URL(input as string).pathname;
      asked.push({ path, sha256: init?.sha256, cache: init?.cache });
      const body =
        path === '/ogs/head.aosrig' && init?.cache !== 'reload'
          ? new Uint8Array([9, 9, 9])
          : served[path];
      return Promise.resolve(
        body ? new Response(body as Uint8Array<ArrayBuffer>) : new Response('', { status: 404 }),
      );
    };
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const bundle = await loadAosrigSplatBundle('https://aam.test/ogs/character.json', undefined, {
      fetch: hostFetch,
      sharedClips: false,
    });
    expect(bundle.files.get('head.aosrig')).toEqual(files['head.aosrig']);
    expect(asked.find((a) => a.path === '/ogs/character.json')?.sha256).toBeUndefined();
    expect(asked.find((a) => a.path === '/ogs/bindings.bin')?.sha256).toBe(
      hex(files['bindings.bin']),
    );
    expect(asked.filter((a) => a.path === '/ogs/head.aosrig').map((a) => a.cache)).toEqual([
      undefined,
      'reload',
    ]);
    expect(asked.filter((a) => a.path === '/ogs/bindings.bin')).toHaveLength(1);
  });

  it('keeps the head and skeleton for a fuller copy, which then downloads none of them again', async () => {
    const files = { ...packageFiles(), 'body.glb': new Uint8Array([7, 7, 7]) };
    const served: Record<string, Uint8Array | undefined> = {
      '/hero/character.json': new TextEncoder().encode(JSON.stringify(v2(files))),
      ...Object.fromEntries(Object.entries(files).map(([n, b]) => [`/hero/${n}`, b])),
    };
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      const path = new URL(url).pathname;
      asked.push(path);
      const body = served[path];
      return Promise.resolve(
        body ? new Response(body as Uint8Array<ArrayBuffer>) : new Response('', { status: 404 }),
      );
    });
    const light = await loadAosrigSplatBundle('http://game.test/hero/character.json', undefined, {
      keepShared: true,
    });
    const shared = ['head.aosrig', 'skeleton.json', 'clips.json', 'body.glb'];
    expect([...(light.shared?.keys() ?? [])].sort()).toEqual(
      shared.map((n) => hex(files[n as keyof typeof files])).sort(),
    );
    asked.length = 0;
    const full = await loadAosrigSplatBundle('http://game.test/hero/character.json', undefined, {
      reuse: light.shared,
      sharedClips: false,
      mouth: false,
    });
    expect(asked.sort()).toEqual([
      '/hero/bindings.bin',
      '/hero/character.json',
      '/hero/character.ply',
    ]);
    expect(full.soma?.skeleton.joints).toHaveLength(110);
    expect(full.shared).toBeUndefined();
  });

  it('fetches and checks the body mesh when character.json names it', async () => {
    const files = { ...packageFiles(), 'body.glb': new Uint8Array([7, 7, 7]) };
    const served: Record<string, Uint8Array | undefined> = {
      '/hero/character.json': new TextEncoder().encode(JSON.stringify(v2(files))),
      ...Object.fromEntries(Object.entries(files).map(([n, b]) => [`/hero/${n}`, b])),
    };
    vi.stubGlobal('fetch', (url: string) => {
      const body = served[new URL(url).pathname];
      return Promise.resolve(
        body ? new Response(body as Uint8Array<ArrayBuffer>) : new Response('', { status: 404 }),
      );
    });
    const bundle = await loadAosrigSplatBundle('http://game.test/hero/character.json');
    expect([...(bundle.files.get('body.glb') ?? [])]).toEqual([7, 7, 7]);
    served['/hero/body.glb'] = new Uint8Array([8]);
    await expect(loadAosrigSplatBundle('http://game.test/hero/character.json')).rejects.toThrow(
      /hash mismatch for body\.glb/,
    );
  });

  describe('the shared clip pack', () => {
    /**
     * Two packages naming one pack beside them, served from memory.
     *
     * @param packPath The pack's path on the site (unique per test: the page caches packs).
     * @param packHash The hash the descriptors state (the pack's own when omitted).
     * @returns The fetch log and the loader's URLs.
     */
    function serveTwo(packPath: string, packHash?: string): { asked: string[] } {
      const files = packageFiles();
      const clip = (
        JSON.parse(new TextDecoder().decode(files['clips.json'])) as {
          clips: Record<string, unknown>[];
        }
      ).clips[0];
      const pack = new TextEncoder().encode(
        JSON.stringify({
          format: 'soma-clips',
          version: 1,
          space: 'soma',
          clips: [
            { ...clip, name: 'ual_celebration', loop: true },
            { ...clip, name: 'pack_only' },
          ],
        }),
      );
      const descriptor = {
        ...v2(files),
        sharedClips: {
          src: `..${packPath}`,
          sha256: packHash ?? hex(pack),
          bytes: pack.length,
          format: 'soma-clips',
          clips: ['ual_celebration', 'pack_only'],
        },
      };
      const served: Record<string, Uint8Array | undefined> = { [packPath]: pack };
      for (const who of ['hero', 'friend']) {
        served[`/${who}/character.json`] = new TextEncoder().encode(JSON.stringify(descriptor));
        for (const [n, b] of Object.entries(files)) served[`/${who}/${n}`] = b;
      }
      const asked: string[] = [];
      vi.stubGlobal('fetch', (url: string) => {
        const path = new URL(url).pathname;
        asked.push(path);
        const body = served[path];
        return Promise.resolve(
          body ? new Response(body as Uint8Array<ArrayBuffer>) : new Response('', { status: 404 }),
        );
      });
      return { asked };
    }

    it('is fetched once for every character that names it, under their own clips', async () => {
      const { asked } = serveTwo('/pack-a.json');
      const [hero, friend] = await Promise.all([
        loadAosrigSplatBundle('http://game.test/hero/character.json'),
        loadAosrigSplatBundle('http://game.test/friend/character.json'),
      ]);
      expect(asked.filter((p) => p === '/pack-a.json')).toHaveLength(1);
      for (const bundle of [hero, friend]) {
        expect(bundle.soma?.clips.map((c) => c.name)).toEqual(['ual_celebration', 'pack_only']);
        // the package's own clip of that name wins over the pack's (which loops)
        expect(bundle.soma?.clips[0].loop).toBe(false);
      }
      // read once: the two characters share the pack's numbers
      expect(hero.soma?.clips[1]).toBe(friend.soma?.clips[1]);
    });

    it('is not fetched when the host skips it', async () => {
      const { asked } = serveTwo('/pack-b.json');
      const bundle = await loadAosrigSplatBundle(
        'http://game.test/hero/character.json',
        undefined,
        {
          sharedClips: false,
        },
      );
      expect(asked).not.toContain('/pack-b.json');
      expect(bundle.soma?.clips.map((c) => c.name)).toEqual(['ual_celebration']);
    });

    it('is said and left out when it does not match its hash; the character still loads', async () => {
      serveTwo('/pack-c.json', 'f'.repeat(64));
      const said = vi.spyOn(console, 'info').mockImplementation(() => undefined);
      const bundle = await loadAosrigSplatBundle('http://game.test/hero/character.json');
      expect(bundle.soma?.clips.map((c) => c.name)).toEqual(['ual_celebration']);
      expect(said.mock.calls.map((c) => String(c[0])).join(' ')).toContain('shared clip pack');
    });

    it('is refused in the descriptor when it points at another site or is not a clip file', () => {
      const pack = { src: '../pack.json', sha256: 'a'.repeat(64), format: 'soma-clips' };
      expect(parseDescriptor({ ...v2(), sharedClips: pack }).sharedClips?.src).toBe('../pack.json');
      expect(() =>
        parseDescriptor({ ...v2(), sharedClips: { ...pack, src: 'https://x/p.json' } }),
      ).toThrow();
      expect(() =>
        parseDescriptor({ ...v2(), sharedClips: { ...pack, src: '//x/p.json' } }),
      ).toThrow();
      expect(() => parseDescriptor({ ...v2(), sharedClips: { ...pack, format: 'glb' } })).toThrow();
      expect(() => parseDescriptor({ ...v2(), sharedClips: { ...pack, sha256: 'x' } })).toThrow();
      expect(() => parseDescriptor({ ...descriptor(), sharedClips: pack })).toThrow();
    });
  });

  it('refuses a package whose skeleton does not match its hash', async () => {
    const files = packageFiles();
    const served: Record<string, Uint8Array | undefined> = {
      '/hero/character.json': new TextEncoder().encode(JSON.stringify(v2(files))),
      ...Object.fromEntries(Object.entries(files).map(([n, b]) => [`/hero/${n}`, b])),
    };
    served['/hero/skeleton.json'] = files['skeleton.json'].slice(1);
    vi.stubGlobal('fetch', (url: string) => {
      const body = served[new URL(url).pathname];
      return Promise.resolve(
        body ? new Response(body as Uint8Array<ArrayBuffer>) : new Response('', { status: 404 }),
      );
    });
    await expect(loadAosrigSplatBundle('http://game.test/hero/character.json')).rejects.toThrow(
      /hash mismatch for skeleton\.json/,
    );
  });
});

describe('the lip shade after the binding records', () => {
  it('is read when the blocks follow the records, and refused when anything else does', async () => {
    const { parseBindingShade } = await import('./format.js');
    const d = descriptor();
    const records = bytes('bindings.bin');
    // SHD1: one seam row (the upper lip's, rest 1 mm, k 0.5, fade 2.5, half +1, no donors), one vertex a lip
    const blocks = new Uint8Array(32 + 36 + 8);
    blocks.set(new TextEncoder().encode('SHD1'));
    const bv = new DataView(blocks.buffer);
    [1, 0, 0, 1, 1, 0].forEach((x, k) => {
      bv.setUint32(4 + k * 4, x, true);
    });
    [0, 1, 0.5, 2.5, 1, 0, 0, 0, 0].forEach((x, k) => {
      bv.setFloat32(32 + k * 4, x, true);
    });
    bv.setUint32(68, 0, true);
    bv.setUint32(72, 1, true);
    const file = new Uint8Array(records.length + blocks.length);
    file.set(records);
    file.set(blocks, records.length);
    expect(parseBindings(file, d).length).toBe(d.splatCount * 28);
    expect(parseBindingShade(file, d)?.nSeam).toBe(1);
    expect(parseBindingShade(records, d)).toBeNull();
    const garbage = new Uint8Array(records.length + 8);
    garbage.set(records);
    expect(() => parseBindings(garbage, d)).toThrow(/lip shade/);
  });
});
