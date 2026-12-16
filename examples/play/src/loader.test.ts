import { assert, describe, expect, it, vi } from 'vitest';
import { parseRoute, resolveBundle, storageUrl, releaseFileUrl, warnSiteEngine } from './loader';
const manifest = {
  gameId: 'tiny-game',
  version: '1.0.0',
  slug: 'canonical',
  engine: { version: '0.1.0' },
};
function getter(responses: (object | number)[]) {
  return vi.fn<typeof fetch>().mockImplementation(() => {
    const item = responses.shift();
    return Promise.resolve(
      typeof item === 'number' ? new Response('', { status: item }) : Response.json(item),
    );
  });
}
describe('fixed loader', () => {
  it.each(['anything', 'old-name', '%E2%9C%93'])('accepts cosmetic slug %s', (slug) => {
    expect(
      parseRoute(`https://play.test/g/16362e1d-5fbe-4178-9092-e0de36c165f1/${slug}?room=ABCD`),
    ).toEqual({
      gameId: '16362e1d-5fbe-4178-9092-e0de36c165f1',
      mode: 'online',
      roomCode: 'ABCD',
    });
  });
  it('solo takes precedence and malformed routes fail', () => {
    expect(parseRoute('https://play.test/g/tiny-game/old?solo&room=ABCD').mode).toBe('solo');
    for (const path of ['/tiny-game', '/g/../slug', '/g/x/slug', '/g/tiny-game/slug/extra'])
      expect(() => parseRoute(`https://play.test${path}`)).toThrow('Invalid game URL');
  });
  it('resolves under a storage prefix and encodes semver metadata', async () => {
    const get = getter([{ version: '1.0.0+one' }, { ...manifest, version: '1.0.0+one' }]);
    const result = await resolveBundle('https://store.test/prefix', 'tiny-game', get);
    assert(result.kind === 'bundle');
    expect(result.bundleUrl.href).toBe('https://store.test/prefix/games/tiny-game/1.0.0%2Bone/');
    expect(result.playerUrl.href).toBe('https://store.test/prefix/engine/0.1.0/player.js');
    expect(get.mock.calls[0][1]).toEqual({ cache: 'no-store' });
  });
  it.each([
    [[404], 'Unknown game'],
    [[{}], 'Missing version'],
    [[{ version: '../escape' }], 'Missing version'],
    [[{ version: '1.0.0' }, 404], 'Missing version'],
    [[{ version: '1.0.0' }, { ...manifest, gameId: 'other-game' }], 'Invalid bundle manifest'],
  ] as const)('reports resolution errors', async (responses, error) => {
    await expect(
      resolveBundle('https://store.test', 'tiny-game', getter([...responses])),
    ).rejects.toThrow(error);
  });
  it.each([
    'file:///tmp/',
    'https://user:secret@store.test/',
    'https://store.test/?query',
    'https://store.test/#fragment',
  ])('rejects invalid storage %s', (value) => {
    expect(() => storageUrl(value)).toThrow('Invalid storage');
  });
});

it('selects distinct exact runtimes for the same core with different optional versions', async () => {
  const { compositionId } = await import('@gameable/bundle');
  const urls: string[] = [];
  for (const version of ['2.0.0', '2.0.1']) {
    const versions = {
      core: '1.0.0',
      modules: [{ id: 'net', version }],
      runtimeDigest: 'a'.repeat(64),
    };
    const engine = {
      ...versions,
      compositionId: await compositionId(versions),
      guestContract: 'gameable:engine@0.2.0',
    };
    const get = getter([
      { version: manifest.version },
      { ...manifest, schemaVersion: 2, engine },
      engine,
    ]);
    const resolved = await resolveBundle('https://store.test/prefix', 'tiny-game', get);
    assert(resolved.kind === 'bundle');
    const { playerUrl } = resolved;
    urls.push(playerUrl.href);
    expect(urls.at(-1)).toBe(`https://store.test/prefix/engine/${engine.compositionId}/player.js`);
    expect((get.mock.calls[2][0] as URL).href).toBe(
      `https://store.test/prefix/engine/${engine.compositionId}/composition.json`,
    );
  }
  expect(urls[0]).not.toBe(urls[1]);
});

it('fails before starting when composition metadata is missing or mismatched', async () => {
  const { compositionId } = await import('@gameable/bundle');
  const versions = {
    core: '1.0.0',
    modules: [{ id: 'net', version: '2.0.0' }],
    runtimeDigest: 'a'.repeat(64),
  };
  const engine = {
    ...versions,
    compositionId: await compositionId(versions),
    guestContract: 'gameable:engine@0.2.0',
  };
  for (const [metadata, error] of [
    [404, 'engine composition not found'],
    [{ ...engine, runtimeDigest: 'b'.repeat(64) }, 'engine composition mismatch'],
    [{ ...engine, core: '1.0.1' }, 'engine composition mismatch'],
    [{ ...engine, modules: [] }, 'engine composition mismatch'],
    [{ ...engine, guestContract: 'gameable:engine@0.3.0' }, 'engine composition mismatch'],
    [{ ...engine, compositionId: '0'.repeat(16) }, 'engine composition mismatch'],
  ] as const) {
    await expect(
      resolveBundle(
        'https://store.test',
        'tiny-game',
        getter([
          { version: manifest.version },
          { ...manifest, schemaVersion: 2, engine },
          metadata,
        ]),
      ),
    ).rejects.toThrow(error);
  }
  const forged = { ...engine, compositionId: '0'.repeat(16) };
  await expect(
    resolveBundle(
      'https://store.test',
      'tiny-game',
      getter([
        { version: manifest.version },
        { ...manifest, schemaVersion: 2, engine: forged },
        forged,
      ]),
    ),
  ).rejects.toThrow('engine composition mismatch');
});

it.each([undefined, 'Removed after review'])(
  'unpublished games never fetch payloads',
  async (reason) => {
    const get = getter([{ state: 'unpublished', reason, version: '1.0.0' }]);
    await expect(resolveBundle('https://store.test/', 'tiny-game', get)).rejects.toThrow(
      'This game is unavailable.',
    );
    expect(get).toHaveBeenCalledTimes(1);
  },
);

it('preserves parent character intent, including an explicit empty look', () => {
  expect(parseRoute('https://play.test/g/tiny-game/old?look=')).toMatchObject({ look: '' });
  expect(
    parseRoute('https://play.test/g/tiny-game/old?look=https%3A%2F%2Fcc.test%2Flook'),
  ).toMatchObject({ look: 'https://cc.test/look' });
});

it('resolves draft.json only for draft=1, and live.json for ordinary play', async () => {
  expect(parseRoute('https://play.test/g/tiny-game/tiny?draft=1').draft).toBe(true);
  expect(parseRoute('https://play.test/g/tiny-game/tiny?draft=0').draft).toBeUndefined();
  for (const draft of [false, true]) {
    const get = getter([{ version: '1.0.0' }, manifest]);
    await resolveBundle('https://store.test/prefix', 'tiny-game', get, draft);
    expect((get.mock.calls[0][0] as URL).href).toBe(
      `https://store.test/prefix/games/tiny-game/${draft ? 'draft' : 'live'}.json`,
    );
  }
});

it('reports each session start once without blocking or surfacing accounting failures', async () => {
  const { countPlay } = await import('./loader');
  const post = vi.fn<typeof fetch>().mockRejectedValue(new Error('offline'));
  countPlay(new URL('https://play.test/g/tiny-game/tiny?draft=1'), 'tiny-game', post);
  expect(post).toHaveBeenCalledTimes(1);
  expect((post.mock.calls[0][0] as URL).href).toBe(
    'https://play.test/services/store/public/games/tiny-game/plays',
  );
  expect(post.mock.calls[0][1]).toEqual({ method: 'POST', keepalive: true });
  await Promise.resolve();
});

it('reports plays to a configured Store API base', async () => {
  const { countPlay } = await import('./loader');
  const post = vi.fn<typeof fetch>().mockResolvedValue(new Response());
  countPlay(new URL('https://play.test/g/tiny-game/tiny'), 'tiny-game', post, '/custom/store/');
  expect(post).toHaveBeenCalledWith(
    new URL('https://play.test/custom/store/public/games/tiny-game/plays'),
    { method: 'POST', keepalive: true },
  );
});

it('still resolves a draft when the live game is unpublished', async () => {
  const get = vi.fn<typeof fetch>().mockImplementation((input) => {
    const path = (input as URL).pathname;
    return Promise.resolve(
      Response.json(
        path.endsWith('live.json')
          ? { state: 'unpublished', reason: 'Owner hid this game' }
          : path.endsWith('draft.json')
            ? { version: '1.0.0' }
            : manifest,
      ),
    );
  });
  await expect(resolveBundle('https://store.test/', 'tiny-game', get)).rejects.toThrow(
    'unavailable',
  );
  expect(
    (await resolveBundle('https://store.test/', 'tiny-game', get, true)).manifest.version,
  ).toBe('1.0.0');
});

it.each([false, true])(
  'pins a site to its resolved live/draft version (draft=%s)',
  async (draft) => {
    const manifest = { kind: 'site', entry: 'site/index.html', files: [] };
    const get = getter([{ version: '1.2.3+site' }, manifest]);
    const result = await resolveBundle('https://store.test/prefix', 'tiny-game', get, draft);
    expect(result.kind).toBe('site');
    expect(result.siteUrl?.href).toBe(
      'https://store.test/prefix/games/tiny-game/1.2.3%2Bsite/site/index.html',
    );
    expect((get.mock.calls[0][0] as URL).href).toBe(
      `https://store.test/prefix/games/tiny-game/${draft ? 'draft' : 'live'}.json`,
    );
    expect(get).toHaveBeenCalledTimes(2);
  },
);

it.each([
  undefined,
  'https://evil.test/index.html',
  '//evil.test/index.html',
  '/site/index.html',
  'site/../index.html',
  'site/%2e%2e/index.html',
  'site/dir\\index.html',
  'site/index.html?redirect=elsewhere',
  'site/index.html#fragment',
])('rejects an invalid site entry %s', async (entry) => {
  const get = getter([{ version: '1.0.0' }, { kind: 'site', entry, files: [] }]);
  await expect(resolveBundle('https://store.test/', 'tiny-game', get)).rejects.toThrow(
    'Invalid site entry path',
  );
  expect(get).toHaveBeenCalledTimes(2);
});

it('ignores cache-busting versions and unknown query parameters in session intent', () => {
  const href = 'https://play.test/g/tiny-game/old?solo&room=ABCD&look=chosen&draft=1';
  expect(parseRoute(`${href}&v=9.9.9&unknown=ignored`)).toEqual(parseRoute(href));
});

it('resolves shared files within the same game and warns only below a configured floor', () => {
  const base = new URL('https://store.test/prefix/games/tiny-game/2.0.0/');
  expect(releaseFileUrl(base, { path: 'assets/a.bin', from: '1.0.0' }).href).toBe(
    'https://store.test/prefix/games/tiny-game/1.0.0/assets/a.bin',
  );
  for (const from of ['../other', 'https://other.test'])
    expect(() => releaseFileUrl(base, { path: 'a.bin', from })).toThrow();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    warnSiteEngine('0.1.0');
    warnSiteEngine(undefined, '1.0.0');
    warnSiteEngine('1.0.0', '1.0.0');
    expect(warn).not.toHaveBeenCalled();
    warnSiteEngine('0.9.0', '1.0.0');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('GAMEABLE_SITE_ENGINE_INCOMPATIBLE'));
  } finally {
    warn.mockRestore();
  }
});
