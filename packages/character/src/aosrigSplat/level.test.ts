import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadAosrigSplatBundle, parseDescriptor } from './format.js';
import {
  HANDHELD_POINTS_CAP,
  LEVEL_NAMES,
  levelLine,
  levelOfPackage,
  levelVerdict,
  siblingLevelUrl,
} from './level.js';

const PHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const HEADSET = 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 OculusBrowser/35.0';
const COMPUTER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0';

describe('what a package is: the level from its folder, the first line', () => {
  it('reads the level name off the folder that holds character.json, and none for a build', () => {
    expect(levelOfPackage('https://play.test/c/F22Elio_ogs256/character.json', 128_699)).toEqual({
      package: 'F22Elio_ogs256',
      name: '_ogs256',
      points: 128_699,
    });
    expect(levelOfPackage('/c/F22Elio_ogs512/character.json?v=3', 449_617).name).toBe('_ogs512');
    expect(levelOfPackage('/c/F22Elio_ogs128/character.json', 47_524).name).toBe('_ogs128');
    expect(levelOfPackage('https://play.test/c/F22Elio/character.json', 1_735_813)).toEqual({
      package: 'F22Elio',
      name: null,
      points: 1_735_813,
    });
    // a published character's folder is a hash; its level is still its suffix
    expect(
      levelOfPackage('/pub/39b3a2161b79466fb534e2682b6b2a0d_ogs256/character.json', 63_136).name,
    ).toBe('_ogs256');
    expect(LEVEL_NAMES).toEqual(['_ogs512', '_ogs256', '_ogs128', '_phone']);
  });

  it('says who, how many points and which level, or that it is a build', () => {
    expect(levelLine('Elio', levelOfPackage('/c/F22Elio_ogs256/character.json', 128_699))).toBe(
      'Elio: 128,699 points, the _ogs256 level',
    );
    expect(levelLine('Elio', levelOfPackage('/c/F22Elio/character.json', 1_735_813))).toBe(
      'Elio: 1,735,813 points, a build (no level name on its folder F22Elio)',
    );
  });

  it('names the 256 level beside a package: the folder with its level name swapped or added', () => {
    const build = levelOfPackage('https://play.test/c/F22Elio/character.json', 1_735_813);
    expect(siblingLevelUrl('https://play.test/c/F22Elio/character.json', build)).toBe(
      'https://play.test/c/F22Elio_ogs256/character.json',
    );
    const big = levelOfPackage('https://play.test/c/F22Elio_ogs512/character.json?x=1', 449_617);
    expect(siblingLevelUrl('https://play.test/c/F22Elio_ogs512/character.json?x=1', big)).toBe(
      'https://play.test/c/F22Elio_ogs256/character.json',
    );
    const level = levelOfPackage('/c/F22Elio_ogs256/character.json', 128_699);
    expect(siblingLevelUrl('/c/F22Elio_ogs256/character.json', level)).toBeNull();
  });
});

describe("the device's verdict: a phone or a headset refuses a build or too many points, a computer warns", () => {
  const build = levelOfPackage('/c/F22Elio/character.json', 1_735_813);
  const big = levelOfPackage('/c/F22Elio_ogs512/character.json', 449_617);
  const fine = levelOfPackage('/c/F22Elio_ogs256/character.json', 128_699);

  it('refuses a build on a phone, in words, with the 256 level to load instead', () => {
    expect(levelVerdict('Elio', build, 'phone', 128_699)).toEqual({
      line: 'Elio: 1,735,813 points is a build, not a level; on a phone load _ogs256 (128,699 points)',
      refuse: true,
    });
    expect(levelVerdict('Elio', build, 'phone')?.line).toBe(
      'Elio: 1,735,813 points is a build, not a level; on a phone load _ogs256',
    );
  });

  it('refuses a level over the cap on a headset', () => {
    expect(HANDHELD_POINTS_CAP).toBe(262_144);
    expect(levelVerdict('Elio', big, 'headset', 128_699)).toEqual({
      line: "Elio: 449,617 points at _ogs512 is over a headset's 262,144; on a headset load _ogs256 (128,699 points)",
      refuse: true,
    });
  });

  it('takes a level under the cap on every device, with nothing to say', () => {
    expect(levelVerdict('Elio', fine, 'phone')).toBeNull();
    expect(levelVerdict('Elio', fine, 'headset')).toBeNull();
    expect(levelVerdict('Elio', fine, 'computer')).toBeNull();
    // a converted character's 512 is under the cap: a level a phone takes
    expect(
      levelVerdict('Lane', levelOfPackage('/c/lane_ogs512/character.json', 150_000), 'phone'),
    ).toBeNull();
  });

  it("takes the kit's phone copy (<slug>_phone, the 512 level packed for a phone) on a phone with nothing to say", () => {
    const ari = levelOfPackage('https://play.test/games/hollow-reign/characters/ari_phone/character.json', 130_993);
    expect(ari.name).toBe('_phone');
    expect(levelVerdict('Ari', ari, 'phone')).toBeNull();
    expect(levelLine('Ari', ari)).toBe("Ari: 130,993 points, the kit's phone copy (ari_phone)");
  });

  it('takes a package with no level name but within the cap on every device, and says what it is', () => {
    const kael = levelOfPackage('https://play.test/c/kael/character.json', 200_000);
    for (const device of ['phone', 'headset', 'computer'] as const) {
      const verdict = levelVerdict('Kael', kael, device);
      expect(verdict?.refuse).toBe(false);
      expect(verdict?.line).toBe('Kael: 200,000 points, a build (no level name on its folder kael), within 262,144, loaded');
    }
  });

  it('lets a computer load a build or a big level, with the same line as a warning', () => {
    expect(levelVerdict('Elio', build, 'computer', 128_699)).toEqual({
      line: 'Elio: 1,735,813 points is a build, not a level; on a phone load _ogs256 (128,699 points)',
      refuse: false,
    });
    expect(levelVerdict('Elio', big, 'computer')).toEqual({
      line: "Elio: 449,617 points at _ogs512 is over a phone's 262,144; on a phone load _ogs256",
      refuse: false,
    });
  });
});

describe('the loader: the first line, the level on the bundle, the refusal before the points come', () => {
  const fixture = new URL('../../test/fixtures/aosrig-splat/', import.meta.url);
  const soma = new URL('../../test/fixtures/aosrig-splat-soma/', import.meta.url);
  const bytes = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(name, fixture)));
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
  /** A version 2 descriptor over the fixture's two points, its count overridden where a test needs a big one. */
  const descriptorOf = (
    files: Record<string, Uint8Array>,
    splatCount?: number,
  ): Record<string, unknown> => ({
    ...(parseDescriptor(
      JSON.parse(new TextDecoder().decode(bytes('character.json'))) as unknown,
    ) as unknown as Record<string, unknown>),
    version: 2,
    rig: 'aosrig-v2',
    jointNames: names,
    clips: ['ual_celebration'],
    files: Object.fromEntries(
      Object.entries(files).map(([name, b]) => [name, { src: name, sha256: hex(b) }]),
    ),
    ...(splatCount === undefined ? {} : { splatCount }),
  });
  const encode = (doc: Record<string, unknown>): Uint8Array =>
    new TextEncoder().encode(JSON.stringify(doc));
  /** Serve a package under a folder, and whatever else a test puts beside it. */
  const serve = (served: Record<string, Uint8Array | undefined>): { asked: string[] } => {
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
  };
  const onA = (userAgent: string, maxTouchPoints = 0): void => {
    vi.stubGlobal('navigator', { userAgent, maxTouchPoints });
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('says the level first and keeps it on the bundle, on a phone as on a computer', async () => {
    const files = packageFiles();
    serve({
      '/c/F22Elio_ogs256/character.json': encode(descriptorOf(files)),
      ...Object.fromEntries(Object.entries(files).map(([n, b]) => [`/c/F22Elio_ogs256/${n}`, b])),
    });
    onA(PHONE, 5);
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bundle = await loadAosrigSplatBundle(
      'http://game.test/c/F22Elio_ogs256/character.json',
      undefined,
      {
        name: 'Elio',
        sharedClips: false,
      },
    );
    expect(bundle.level).toEqual({ package: 'F22Elio_ogs256', name: '_ogs256', points: 2 });
    expect(info.mock.calls[0]).toEqual(['aosrig-splat: Elio: 2 points, the _ogs256 level']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('on a phone refuses a build before its points come, naming the 256 level beside it and its points', async () => {
    const files = packageFiles();
    const { asked } = serve({
      '/c/F22Elio/character.json': encode(descriptorOf(files, 1_735_813)),
      '/c/F22Elio_ogs256/character.json': encode(descriptorOf(files, 128_699)),
      ...Object.fromEntries(Object.entries(files).map(([n, b]) => [`/c/F22Elio/${n}`, b])),
    });
    onA(PHONE, 5);
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    await expect(
      loadAosrigSplatBundle('http://game.test/c/F22Elio/character.json', undefined, {
        name: 'Elio',
      }),
    ).rejects.toThrow(
      'aosrig-splat: Elio: 1,735,813 points is a build, not a level; on a phone load _ogs256 (128,699 points)',
    );
    expect(info.mock.calls[0]).toEqual([
      'aosrig-splat: Elio: 1,735,813 points, a build (no level name on its folder F22Elio)',
    ]);
    // nothing but the two small files was asked for: no points came down
    expect(asked).toEqual(['/c/F22Elio/character.json', '/c/F22Elio_ogs256/character.json']);
  });

  it('on a headset refuses a level over the cap, and says so without a number when no 256 level is beside it', async () => {
    const files = packageFiles();
    const { asked } = serve({
      '/c/F22Elio_ogs512/character.json': encode(descriptorOf(files, 449_617)),
      ...Object.fromEntries(Object.entries(files).map(([n, b]) => [`/c/F22Elio_ogs512/${n}`, b])),
    });
    onA(HEADSET);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    await expect(
      loadAosrigSplatBundle('http://game.test/c/F22Elio_ogs512/character.json', undefined, {
        name: 'Elio',
      }),
    ).rejects.toThrow(
      "aosrig-splat: Elio: 449,617 points at _ogs512 is over a headset's 262,144; on a headset load _ogs256",
    );
    expect(asked).not.toContain('/c/F22Elio_ogs512/character.ply');
  });

  it('on a computer loads a build within the cap and says what it is; the folder names the character when the page does not', async () => {
    const files = packageFiles();
    serve({
      '/c/F22Elio/character.json': encode(descriptorOf(files)),
      ...Object.fromEntries(Object.entries(files).map(([n, b]) => [`/c/F22Elio/${n}`, b])),
    });
    onA(COMPUTER);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bundle = await loadAosrigSplatBundle(
      'http://game.test/c/F22Elio/character.json',
      undefined,
      {
        sharedClips: false,
      },
    );
    expect(bundle.level).toEqual({ package: 'F22Elio', name: null, points: 2 });
    expect(bundle.files.has('character.ply')).toBe(true);
    expect(warn).toHaveBeenCalledWith(
      'aosrig-splat: F22Elio: 2 points, a build (no level name on its folder F22Elio), within 262,144, loaded',
    );
  });

  it('tells an iPad in desktop dress by its touch screen', async () => {
    const files = packageFiles();
    serve({
      '/c/F22Elio/character.json': encode(descriptorOf(files, 1_735_813)),
    });
    onA('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/604.1', 5);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    await expect(
      loadAosrigSplatBundle('http://game.test/c/F22Elio/character.json', undefined, {
        name: 'Elio',
      }),
    ).rejects.toThrow('is a build, not a level; on a phone load _ogs256');
  });
});
