/** DEC1 carried by the package (character.json `faceDecoder`): its rows read from the UV attachment's own file and
 * applied on the first attach. */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { readFaceDecoder, type FaceDecoderInfo } from './format.js';
import { expandCompactBinding, parseUvAttachment } from './uvAttachment.js';
import {
  applyPackageUvAttachment,
  createUvAttachmentSetter,
  trackHostUvAttachment,
  type PackageDecoderState,
} from './uvAttachmentSetter.js';

const file = (src: string) => ({ src, sha256: 'a'.repeat(64) });
const info = (at: number, rows: number, src = 'uvbind.bin'): FaceDecoderInfo => ({
  src,
  at,
  rows,
  cage: file('gnm_physical_cage.gpc1.bin'),
  remap: file('dec1_remap.json'),
  basis: file('gnm_physical_basis.bin'),
});

/** a file with 100 bytes of something, then a DEC1 header of `n` rows and its rows, then 8 more bytes */
function withBlock(n: number, rows?: number[]): Uint8Array {
  const b = new Uint8Array(100 + 44 + n * 4 + 8);
  const v = new DataView(b.buffer);
  b.set([68, 69, 67, 49], 100); // DEC1
  v.setUint32(104, n, true);
  for (let k = 0; k < n; k++) v.setUint32(144 + k * 4, rows?.[k] ?? 1000 + k, true);
  return b;
}

/** Clara's UV attachment (the setter's own fixture) and a runtime whose setUvAttachment is the real setter */
function claraRuntime(decoder: PackageDecoderState | null) {
  const fixture = JSON.parse(
    gunzipSync(
      readFileSync(
        new URL('../../test/fixtures/uv-attachment/clara-smile.json.gz', import.meta.url),
      ),
    ).toString(),
  ) as { uvbind: string };
  const bytes = Uint8Array.from(Buffer.from(fixture.uvbind, 'base64'));
  const binding = parseUvAttachment(bytes.slice().buffer);
  const install = vi
    .fn<Parameters<typeof createUvAttachmentSetter>[0]['install']>()
    .mockResolvedValue(undefined);
  const runtime = {
    setUvAttachment: createUvAttachmentSetter({
      count: binding.count,
      headRest: binding.rest,
      disposed: () => false,
      install,
      setAntialiased: () => {},
      invalidate: () => {},
    }),
    uvAttachmentFrom: null as 'package' | null,
    facePackageDecoder: decoder,
  };
  return { runtime, install, bytes, count: binding.count };
}
const state = (): PackageDecoderState => ({
  applied: false,
  reason: null,
  block: new Uint8Array(4),
});

describe('the package carries DEC1', () => {
  it('reads its rows and block where character.json says', () => {
    const got = readFaceDecoder(withBlock(3), info(100, 3), 'uvbind.bin');
    if (typeof got === 'string') throw new Error(got);
    expect(Array.from(got.rows)).toEqual([1000, 1001, 1002]);
    expect(got.block.byteLength).toBe(44 + 12 + 8);
    expect(String.fromCharCode(...got.block.subarray(0, 4))).toBe('DEC1');
  });
  it('refuses a block elsewhere, of another count, past the end, or in another file', () => {
    expect(readFaceDecoder(withBlock(3), info(96, 3), 'uvbind.bin')).toMatch(/no DEC1 block/);
    expect(readFaceDecoder(withBlock(3), info(100, 4), 'uvbind.bin')).toMatch(
      /no DEC1 block|past the end/,
    );
    expect(readFaceDecoder(withBlock(3), info(100, 300), 'uvbind.bin')).toMatch(/past the end/);
    expect(readFaceDecoder(withBlock(3), info(100, 3, 'other.bin'), 'uvbind.bin')).toMatch(
      /not in the UV attachment/,
    );
  });
  it('applies the decoder rows on the first attach, and as before without them', async () => {
    const set = vi.fn(async () => {});
    const rt = { setUvAttachment: set, uvAttachmentFrom: null as 'package' | null };
    const rows = Uint32Array.of(5, 6);
    await applyPackageUvAttachment(rt, new Uint8Array(8), true, rows);
    expect(set).toHaveBeenCalledOnce();
    expect(set.mock.calls[0]).toHaveLength(2);
    expect((set.mock.calls[0] as unknown[])[1]).toEqual({ decoderRows: rows });
    expect(rt.uvAttachmentFrom).toBe('package');
    set.mockClear();
    await applyPackageUvAttachment(rt, new Uint8Array(8), true);
    expect(set.mock.calls[0]).toHaveLength(1);
  });

  it('refuses at read rows beyond the binding or named twice', () => {
    expect(readFaceDecoder(withBlock(3), info(100, 3), 'uvbind.bin', 1003)).not.toBeTypeOf(
      'string',
    );
    expect(readFaceDecoder(withBlock(3), info(100, 3), 'uvbind.bin', 1002)).toMatch(
      /decoder row 2 \(1002\) is beyond the binding's 1002 rows/,
    );
    expect(readFaceDecoder(withBlock(3, [7, 9, 7]), info(100, 3), 'uvbind.bin', 1000)).toMatch(
      /decoder row 2 names row 7 again/,
    );
  });
  it.each([
    ['beyond the binding', (count: number) => Uint32Array.of(0, count)],
    ['named twice', () => Uint32Array.of(3, 3)],
  ])('puts the attachment on without rows %s, and says why the decoder is not', async (_, rows) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const decoder = state();
    const { runtime, install, bytes, count } = claraRuntime(decoder);
    await applyPackageUvAttachment(runtime, bytes, true, rows(count));
    // the setter refused the rows before preparing anything; the second attach went on without them
    expect(install).toHaveBeenCalledOnce();
    expect(install.mock.calls[0]).toHaveLength(1);
    expect(install.mock.calls[0][0]).not.toBeNull();
    expect(runtime.uvAttachmentFrom).toBe('package');
    expect(decoder.applied).toBe(false);
    expect(decoder.reason).toMatch(/beyond the binding|names row 3 again/);
    expect(decoder.block).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      "aosrig-splat: the package's decoder is not used:",
      expect.stringMatching(/decoder row/),
    );
    warn.mockRestore();
  });
  it.each([1, 5])('refuses DEC1 on a covered class-1 row (encoded class %i)', async (kind) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const decoder = state();
    const { runtime, install, bytes, count } = claraRuntime(decoder);
    // Give Clara's covered splat 0 its own triangle frame. H.x marks the surfel variant.
    const unpacked = new Uint8Array(expandCompactBinding(bytes.slice().buffer));
    const view = new DataView(unpacked.buffer);
    view.setFloat32(32 + count * 16 + 12, 1, true);
    view.setFloat32(32 + 7 * count * 16, kind === 5 ? 1 : 0, true);
    const decoderRows = Uint32Array.of(128, 0);
    const reason = /decoder row names splat 0 with unsupported UV class 1/;

    await expect(runtime.setUvAttachment(unpacked.slice().buffer, { decoderRows })).rejects.toThrow(
      reason,
    );
    expect(install).not.toHaveBeenCalled();
    await applyPackageUvAttachment(runtime, unpacked, true, decoderRows);
    expect(install).toHaveBeenCalledOnce();
    expect(install.mock.calls[0]).toHaveLength(1);
    expect(install.mock.calls[0][0]).not.toBeNull();
    expect(runtime.uvAttachmentFrom).toBe('package');
    expect(decoder.applied).toBe(false);
    expect(decoder.reason).toMatch(reason);
    expect(decoder.block).toBeNull();
    warn.mockRestore();
  });

  it('keeps the attachment of a package whose block did not read, and its reason', async () => {
    const decoder: PackageDecoderState = {
      applied: false,
      reason: 'no DEC1 block of 3 rows at 96',
      block: null,
    };
    const { runtime, install, bytes } = claraRuntime(decoder);
    await applyPackageUvAttachment(runtime, bytes, true);
    expect(install).toHaveBeenCalledOnce();
    expect(runtime.uvAttachmentFrom).toBe('package');
    expect(decoder).toEqual({
      applied: false,
      reason: 'no DEC1 block of 3 rows at 96',
      block: null,
    });
  });
  it("says the rows are on, and no longer once the host's own attachment replaces the package's", async () => {
    const decoder = state();
    const { runtime, install, bytes } = claraRuntime(decoder);
    await applyPackageUvAttachment(runtime, bytes, true, Uint32Array.of(128));
    expect(install.mock.calls[0]).toHaveLength(2);
    expect(decoder.applied).toBe(true);
    expect(decoder.reason).toBeNull();
    trackHostUvAttachment(runtime);
    // a refused host attach leaves the package's on
    await expect(
      runtime.setUvAttachment(bytes.slice().buffer, { decoderRows: Uint32Array.of(1, 1) }),
    ).rejects.toThrow(/names row 1 again/);
    expect(runtime.uvAttachmentFrom).toBe('package');
    expect(decoder.applied).toBe(true);
    expect(decoder.block).toBeInstanceOf(Uint8Array);
    // The host installs its own attachment and decoder rows.
    await runtime.setUvAttachment(bytes.slice().buffer, { decoderRows: Uint32Array.of(128) });
    expect(install).toHaveBeenCalledTimes(2);
    expect(runtime.uvAttachmentFrom).toBeNull();
    expect(decoder.applied).toBe(false);
    expect(decoder.reason).toMatch(/replaced by setUvAttachment/);
    expect(decoder.block).toBeNull();
  });
});
