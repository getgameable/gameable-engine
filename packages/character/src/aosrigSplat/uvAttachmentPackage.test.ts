// A package's own UV attachment on a character just built (applyPackageUvAttachment): applied where the path can
// draw it, said and left out where it cannot, never the reason the character does not load.
import { afterEach, expect, it, vi } from 'vitest';
import { applyPackageUvAttachment } from './uvAttachmentSetter.js';

afterEach(() => {
  vi.restoreAllMocks();
});

const character = (fails = false) => ({
  uvAttachmentFrom: undefined as 'package' | null | undefined,
  setUvAttachment: vi.fn<(bytes: ArrayBuffer | null) => Promise<void>>(() =>
    fails ? Promise.reject(new Error('rows do not match')) : Promise.resolve(),
  ),
});

it("applies the package's attachment, a copy of its bytes, and says it came from the package", async () => {
  const c = character();
  const bytes = new Uint8Array([1, 2, 3, 4, 5, 6]).subarray(2);
  expect(await applyPackageUvAttachment(c, bytes, true)).toBe(c);
  expect(c.setUvAttachment).toHaveBeenCalledTimes(1);
  const sent = c.setUvAttachment.mock.calls[0]?.[0] as ArrayBuffer;
  expect(Array.from(new Uint8Array(sent))).toEqual([3, 4, 5, 6]);
  expect(c.uvAttachmentFrom).toBe('package');
});

it('applies nothing for a package without one', async () => {
  const c = character();
  await applyPackageUvAttachment(c, undefined, true);
  expect(c.setUvAttachment).not.toHaveBeenCalled();
  expect(c.uvAttachmentFrom).toBeNull();
});

it('says why on a path that cannot draw one, and leaves the face to bindings.bin', async () => {
  const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  const c = character();
  await applyPackageUvAttachment(c, new Uint8Array([1]), false);
  expect(c.setUvAttachment).not.toHaveBeenCalled();
  expect(c.uvAttachmentFrom).toBeNull();
  expect(String(info.mock.calls[0]?.[0])).toContain('needs WebGPU');
});

it('loads the character when the attachment does not apply, and says so', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const c = character(true);
  await expect(applyPackageUvAttachment(c, new Uint8Array([1]), true)).resolves.toBe(c);
  expect(c.uvAttachmentFrom).toBeNull();
  expect(String(warn.mock.calls[0]?.[0])).toContain('not used');
});
