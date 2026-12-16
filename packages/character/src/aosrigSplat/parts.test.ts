import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { loadAosrigSplatBundle, parseDescriptor, type AosrigSplatDescriptor } from './format.js';

type FileEntry = AosrigSplatDescriptor['files'][string];
type Part = NonNullable<FileEntry['parts']>[number];
const fixture = new URL('../../test/fixtures/aosrig-splat/', import.meta.url);
const read = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(name, fixture)));
const hex = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const urlOf = (input: RequestInfo | URL): string =>
  input instanceof Request ? input.url : String(input);
const head = new Uint8Array(
  readFileSync(new URL('../../test/fixtures/gnm/myra-200.aosrig', import.meta.url)),
);
const split = Math.floor(head.length / 3);
const chunks = [head.slice(0, split), head.slice(split, 2 * split), head.slice(2 * split)];
const parts = (): Part[] =>
  chunks.map((bytes, i) => ({
    src: i === 1 ? `../_shared/aosrig-${hex(bytes).slice(0, 16)}.bin` : `head-${String(i)}.bin`,
    sha256: hex(bytes),
    bytes: bytes.length,
  }));
const descriptor = (): AosrigSplatDescriptor => {
  const d = parseDescriptor(
    JSON.parse(new TextDecoder().decode(read('character.json'))) as unknown,
  );
  d.files['head.aosrig'] = { sha256: hex(head), bytes: head.length, parts: parts() };
  return d;
};

function serve(d: AosrigSplatDescriptor) {
  const root = 'https://game.test/characters/hero/character.json';
  const bodies = new Map<string, Uint8Array>([
    [root, new TextEncoder().encode(JSON.stringify(d))],
    [new URL('character.ply', root).href, read('character.ply')],
    [new URL('bindings.bin', root).href, read('bindings.bin')],
    [new URL('rig.glb', root).href, new Uint8Array()],
    [new URL('head.aosrig', root).href, head],
    ...parts().map((part, i): [string, Uint8Array] => [new URL(part.src, root).href, chunks[i]]),
  ]);
  const fetch = vi.fn<
    (input: RequestInfo | URL, init?: RequestInit & { sha256?: string }) => Promise<Response>
  >((input) => {
    const url = urlOf(input);
    const body = bodies.get(url);
    return Promise.resolve(body ? new Response(body.slice()) : new Response('', { status: 404 }));
  });
  const load = (options: Parameters<typeof loadAosrigSplatBundle>[2] = {}) =>
    loadAosrigSplatBundle(root, undefined, { fetch, mouth: false, corrective: false, ...options });
  return { root, bodies, fetch, load };
}

describe('descriptor file parts', () => {
  it('accepts three parts, a shared path, and an optional whole byte count', () => {
    const d = descriptor();
    expect(parseDescriptor(d)).toBe(d);
    delete d.files['head.aosrig'].bytes;
    expect(parseDescriptor(d)).toBe(d);
  });

  const invalid: [string, (entry: FileEntry) => unknown][] = [
    ['src and parts', (e) => ({ ...e, src: 'head.aosrig' })],
    ['one part', (e) => ({ ...e, bytes: undefined, parts: e.parts?.slice(0, 1) })],
    ['empty parts', (e) => ({ ...e, bytes: undefined, parts: [] })],
    ['missing whole hash', (e) => ({ ...e, sha256: undefined })],
    ['bad whole hash', (e) => ({ ...e, sha256: 'bad' })],
    ['whole byte mismatch', (e) => ({ ...e, bytes: head.length + 1 })],
    ...['../../x.bin', '/abs.bin', 'sub/../x.bin', 'sub/x.bin', '../_shared/x.json'].map(
      (src): [string, (entry: FileEntry) => unknown] => [
        src,
        (e) => ({ ...e, parts: [{ ...parts()[0], src }, ...parts().slice(1)] }),
      ],
    ),
    ...['bad', 'g'.repeat(64)].map((sha256): [string, (entry: FileEntry) => unknown] => [
      'bad part hash',
      (e) => ({ ...e, parts: [{ ...parts()[0], sha256 }, ...parts().slice(1)] }),
    ]),
    ...[0, -1, 1.5].map((bytes): [string, (entry: FileEntry) => unknown] => [
      `part bytes ${String(bytes)}`,
      (e) => ({ ...e, bytes: undefined, parts: [{ ...parts()[0], bytes }, ...parts().slice(1)] }),
    ]),
  ];
  it.each(invalid)('refuses %s', (_name, change) => {
    const d = descriptor();
    expect(() =>
      parseDescriptor({
        ...d,
        files: { ...d.files, 'head.aosrig': change(d.files['head.aosrig']) },
      }),
    ).toThrow(/invalid file head.aosrig/);
  });

  it('loads three parts byte-identically to the single source', async () => {
    const d = descriptor();
    const splitBundle = await serve(d).load();
    d.files['head.aosrig'] = { src: 'head.aosrig', sha256: hex(head) };
    const wholeBundle = await serve(d).load();
    expect(
      Buffer.from(splitBundle.files.get('head.aosrig')!).equals(
        Buffer.from(wholeBundle.files.get('head.aosrig')!),
      ),
    ).toBe(true);
    expect(Buffer.from(splitBundle.files.get('head.aosrig')!).equals(head)).toBe(true);
  });

  it('reuses the whole file without fetching any of its parts', async () => {
    const first = await serve(descriptor()).load({ keepShared: true });
    const service = serve(descriptor());
    const progress: [number, number][] = [];
    const second = await service.load({
      reuse: first.shared,
      keepShared: true,
      onProgress: (done, total) => progress.push([done, total]),
    });
    expect(second.files.get('head.aosrig')).toBe(first.files.get('head.aosrig'));
    for (const part of parts()) {
      expect(second.shared?.get(part.sha256)).toBe(first.shared?.get(part.sha256));
      expect(service.fetch.mock.calls.map(([input]) => urlOf(input))).not.toContain(
        new URL(part.src, service.root).href,
      );
    }
    expect(progress[0]).toEqual([0, 0]);
  });

  it('rejects a part with the wrong hash, naming the file and part', async () => {
    const d = descriptor();
    const service = serve(d);
    const part = parts()[1];
    service.bodies.set(new URL(part.src, service.root).href, new Uint8Array(part.bytes));
    await expect(service.load()).rejects.toThrow(`hash mismatch for head.aosrig part ${part.src}`);
    const requests = service.fetch.mock.calls.filter(
      ([input]) => urlOf(input) === new URL(part.src, service.root).href,
    );
    expect(requests).toHaveLength(2);
    expect(requests[0][1]?.sha256).toBe(part.sha256);
    expect(requests[1][1]?.cache).toBe('reload');
  });

  it('checks the whole hash even when every part passes in the wrong order', async () => {
    const d = descriptor();
    d.files['head.aosrig'].parts = parts().reverse();
    await expect(serve(d).load()).rejects.toThrow('hash mismatch for head.aosrig');
  });

  it('rejects a part whose bytes differ from its declared length', async () => {
    const d = descriptor();
    const entry = d.files['head.aosrig'];
    entry.parts![0].bytes++;
    entry.bytes!++;
    await expect(serve(d).load()).rejects.toThrow(
      'byte length mismatch for head.aosrig part head-0.bin',
    );
  });

  it.each([false, true])(
    'reuses a shared part across characters and excludes its size (listing: %s)',
    async (listing) => {
      const first = await serve(descriptor()).load({ keepShared: true });
      const shared = parts()[1];
      expect(Buffer.from(first.shared!.get(shared.sha256)!).equals(chunks[1])).toBe(true);
      const d = descriptor();
      // A second character has a different whole head, while its middle part is identical.
      const changed = chunks[0].slice();
      changed[0] ^= 1;
      const whole = head.slice();
      whole.set(changed);
      d.files['head.aosrig'] = {
        sha256: hex(whole),
        parts: [{ ...parts()[0], sha256: hex(changed) }, ...parts().slice(1)],
      };
      if (listing)
        d.package = {
          files: d.files['head.aosrig'].parts!.map((p) => ({
            path: p.src,
            bytes: p.bytes,
            sha256: p.sha256,
          })),
        };
      const service = serve(d);
      service.bodies.set(new URL(parts()[0].src, service.root).href, changed);
      const progress: [number, number][] = [];
      const loaded = await service.load({
        reuse: new Map([[shared.sha256, first.shared!.get(shared.sha256)!]]),
        onProgress: (done, total) => progress.push([done, total]),
      });
      expect(Buffer.from(loaded.files.get('head.aosrig')!).equals(whole)).toBe(true);
      expect(service.fetch.mock.calls.map(([input]) => urlOf(input))).not.toContain(
        new URL(shared.src, service.root).href,
      );
      expect(progress[0]).toEqual([0, chunks[0].length + chunks[2].length]);
    },
  );

  it.each([false, true])(
    'loads split points through normal and early preview paths (onPoints: %s)',
    async (preview) => {
      const d = descriptor();
      const ply = read('character.ply');
      const cut = Math.floor(ply.length / 2);
      const pieces = [ply.slice(0, cut), ply.slice(cut)];
      d.files['character.ply'] = {
        sha256: hex(ply),
        parts: pieces.map((b, i) => ({
          src: `points-${String(i)}.bin`,
          sha256: hex(b),
          bytes: b.length,
        })),
      };
      const service = serve(d);
      for (const [i, bytes] of pieces.entries())
        service.bodies.set(new URL(`points-${String(i)}.bin`, service.root).href, bytes);
      const onPoints = vi.fn();
      const result = await service.load({ keepShared: true, ...(preview ? { onPoints } : {}) });
      expect(result.files.get('character.ply')).toEqual(ply);
      const reuse = new Map<string, Uint8Array>(result.shared);
      reuse.set(d.files['character.ply'].sha256, ply);
      const cached = await serve(d).load({
        reuse,
        keepShared: true,
        ...(preview ? { onPoints: vi.fn() } : {}),
      });
      for (const part of d.files['character.ply'].parts!) {
        expect(cached.shared?.has(part.sha256)).toBe(true);
        expect(cached.shared?.get(part.sha256)).toBe(result.shared?.get(part.sha256));
      }
      if (preview) expect(onPoints).toHaveBeenCalledWith(ply, expect.anything());
      expect(service.fetch.mock.calls.map(([input]) => urlOf(input))).not.toContain(
        new URL('character.ply', service.root).href,
      );
    },
  );
});
