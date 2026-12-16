import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { validateBundlePath } from '@gameable/bundle';
import { bundleReferences } from './bundleReferences.js';
import { downloadRemoteAsset } from './remoteAsset.js';

/**
 * Pin a remote entry and its relative package dependencies without changing their bytes.
 *
 * @param source Authored HTTP(S) source.
 * @param directory Bundle staging directory.
 * @param untrusted Whether the API's restricted download policy applies.
 * @param onFile Account for each downloaded file in the bundle-wide budget.
 * @returns Local source and its original SHA-256.
 * @example
 * const asset = await pinRemotePackage('https://assets.example/hero/character.json', './bundle', true);
 * console.log(asset.src, asset.sha256);
 */
export async function pinRemotePackage(
  source: string,
  directory: string,
  untrusted: boolean,
  onFile?: (bytes: number) => void,
) {
  const root = new URL(source.startsWith('//') ? `https:${source}` : source);
  root.hash = '';
  const first = await downloadRemoteAsset(root.href, untrusted);
  const identity = createHash('sha256').update(root.href).digest('hex').slice(0, 16);
  const prefix = `assets/remote/${first.sha256}/${identity}/`;
  const pending: { url: URL; payload?: Awaited<ReturnType<typeof downloadRemoteAsset>> }[] = [
    { url: root, payload: first },
  ];
  const seen = new Map<string, string>();
  let total = 0;
  let src = '';
  for (let next = pending.pop(); next; next = pending.pop()) {
    const url = next.url;
    const path =
      prefix +
      decodeURIComponent(url.pathname).replace(/^\//, '') +
      (url.pathname.endsWith('/') ? 'payload.bin' : '');
    validateBundlePath(path);
    const previous = seen.get(path);
    if (previous !== undefined) {
      if (previous !== url.href) throw new Error(`Conflicting remote package URLs: ${url.href}`);
      continue;
    }
    seen.set(path, url.href);
    const payload = next.payload ?? (await downloadRemoteAsset(url.href, untrusted));
    total += payload.bytes.length;
    onFile?.(payload.bytes.length);
    if (total > 1024 ** 3 || seen.size > 2048)
      throw new Error('Remote package exceeds 1 GiB or 2048 files');
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), payload.bytes);
    if (!src) src = path;
    if (!/\.(json|gltf)$/i.test(path)) continue;
    const doc: unknown = JSON.parse(payload.bytes.toString('utf8'));
    for (const ref of bundleReferences(doc, path)) {
      if (/^(https?:|data:)/i.test(ref) || ref.startsWith('//')) continue;
      // A root-relative URI would change origin when copied to storage. Refuse
      // rather than publishing a package that loads different bytes.
      if (ref.startsWith('/') || ref.includes('\\'))
        throw new Error(`Remote package URI cannot be relocated: ${ref}; use mutable: true`);
      const dependency = new URL(ref, url);
      dependency.hash = '';
      pending.push({ url: dependency, payload: undefined });
    }
  }
  return { src, sha256: first.sha256 };
}
