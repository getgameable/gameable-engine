import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, it, vi } from 'vitest';
import { createUvAttachmentSetter } from './uvAttachmentSetter.js';
import { parseUvAttachment } from './uvAttachment.js';

it('defaults off, installs Clara AA only after success, and clears it with the attachment', async () => {
  const fixture = JSON.parse(
    gunzipSync(
      readFileSync(
        new URL('../../test/fixtures/uv-attachment/clara-smile.json.gz', import.meta.url),
      ),
    ).toString(),
  ) as { uvbind: string };
  const bytes = Uint8Array.from(Buffer.from(fixture.uvbind, 'base64')).buffer;
  const binding = parseUvAttachment(bytes);
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const install = vi.fn(() => pending),
    setAntialiased = vi.fn(),
    invalidate = vi.fn();
  const set = createUvAttachmentSetter({
    count: binding.count,
    headRest: binding.rest,
    disposed: () => false,
    install,
    setAntialiased,
    invalidate,
  });
  expect(setAntialiased).not.toHaveBeenCalled();
  const loading = set(bytes);
  expect(install).toHaveBeenCalledOnce();
  expect(setAntialiased).not.toHaveBeenCalled();
  finish();
  await loading;
  expect(setAntialiased).toHaveBeenLastCalledWith(true);
  await set(null);
  expect(install).toHaveBeenLastCalledWith(null);
  expect(setAntialiased).toHaveBeenLastCalledWith(false);
  expect(invalidate).toHaveBeenCalledTimes(2);
  new DataView(bytes).setUint32(24, 0, true);
  await set(bytes);
  expect(setAntialiased).toHaveBeenLastCalledWith(false);
  install.mockRejectedValueOnce(new Error('compile failed'));
  await expect(set(null)).rejects.toThrow('compile failed');
  expect(setAntialiased).toHaveBeenCalledTimes(3);
});
