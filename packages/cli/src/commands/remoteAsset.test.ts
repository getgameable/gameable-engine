import { afterEach, expect, it, vi } from 'vitest';
import { downloadRemoteAsset } from './remoteAsset';

afterEach(() => vi.restoreAllMocks());
it('requires HTTPS for untrusted downloads without fetching HTTP', async () => {
  const get = vi.spyOn(globalThis, 'fetch');
  await expect(downloadRemoteAsset('http://assets.test/a.bin', true)).rejects.toThrow(
    'GAMEABLE_REMOTE_ASSET_UNAVAILABLE: http://assets.test/a.bin',
  );
  expect(get).not.toHaveBeenCalled();
});
it('rejects redirects on the untrusted path and caps declared and streamed bytes', async () => {
  const get = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('asset'));
  await downloadRemoteAsset('https://assets.test/a.bin', true);
  expect(get.mock.calls[0][1]).toMatchObject({ redirect: 'error' });
  get.mockResolvedValueOnce(
    new Response('small', { headers: { 'content-length': String(128 * 1024 ** 2 + 1) } }),
  );
  await expect(downloadRemoteAsset('https://assets.test/large.bin', true)).rejects.toThrow(
    'GAMEABLE_REMOTE_ASSET_UNAVAILABLE',
  );
  // Reuse a single buffer: the stream crosses the cap before Buffer.concat allocates.
  const chunk = new Uint8Array(1024 ** 2);
  let count = 0;
  get.mockResolvedValueOnce(
    new Response(
      new ReadableStream({
        pull(controller) {
          if (count++ < 129) controller.enqueue(chunk);
          else controller.close();
        },
      }),
    ),
  );
  await expect(downloadRemoteAsset('https://assets.test/stream.bin', true)).rejects.toThrow(
    'GAMEABLE_REMOTE_ASSET_UNAVAILABLE',
  );
});
