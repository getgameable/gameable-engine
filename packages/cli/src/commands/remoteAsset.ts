import { createHash } from 'node:crypto';

// Matches the hosted upload limit for one file. Also enforced while streaming.
const MAX_REMOTE_BYTES = 128 * 1024 ** 2;

/**
 * Whether a remote URL is a live host service route (/companion/, /services/, /api/, /local/)
 * rather than a file: characters and clips served by the companion change and may need the
 * player's session, so they stay remote like `mutable: true`.
 *
 * @param source Authored HTTP(S) URL.
 * @returns True when the path starts with a reserved service route.
 * @example
 * isLiveServiceUrl('https://app-origin.gameable.com/companion/public/a/clips.json'); // true
 */
export function isLiveServiceUrl(source: string): boolean {
  try {
    const url = new URL(source.startsWith('//') ? `https:${source}` : source);
    return /^\/(?:services|companion|api|local)(?:\/|$)/.test(url.pathname);
  } catch {
    return false;
  }
}

/**
 * Download immutable asset bytes without accepting redirects on the untrusted path.
 *
 * @param source Authored HTTP(S) URL.
 * @param untrusted Enforce the API's HTTPS-only policy.
 * @returns Bytes and their lowercase SHA-256 digest.
 * @example
 * const asset = await downloadRemoteAsset('https://assets.example/shot.ogg', true);
 * console.log(asset.sha256);
 */
export async function downloadRemoteAsset(source: string, untrusted: boolean) {
  try {
    const url = new URL(source.startsWith('//') ? `https:${source}` : source);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      (untrusted && url.protocol !== 'https:')
    )
      throw new Error('HTTPS is required for untrusted remote assets');
    const response = await fetch(url, {
      redirect: untrusted ? 'error' : 'follow',
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
    if (Number(response.headers.get('content-length')) > MAX_REMOTE_BYTES) {
      await response.body?.cancel();
      throw new Error('Remote asset exceeds 128 MiB');
    }
    if (!response.body) throw new Error('Missing response body');
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_REMOTE_BYTES) throw new Error('Remote asset exceeds 128 MiB');
        chunks.push(value);
      }
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
    const bytes = Buffer.concat(chunks);
    return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
  } catch (cause) {
    throw new Error(`GAMEABLE_REMOTE_ASSET_UNAVAILABLE: ${source}`, { cause });
  }
}
