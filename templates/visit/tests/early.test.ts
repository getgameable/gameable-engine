/** The character's first files asked for the moment the page knows them (src/early.ts). */
import { describe, expect, it, vi } from 'vitest';

import { askEarly, bytesOf, restOf } from '../src/early';
import { firstPackage } from '../src/startPackage';
import { readVisit } from '../src/visit';

const PAGE = 'https://cc.example/play/visit/';
const DESC = 'https://cc.example/companion/public/acme/nova/files/l512-1/character.json';
const PSP = 'https://cc.example/companion/public/acme/nova/files/l512-1/character.psp';
const FIRST = 'https://cc.example/companion/public/acme/nova/files/l512-1/first.psp';

/** A fetch stand-in: the descriptor names its points; every other address answers its own name. */
function server() {
  const asked: string[] = [];
  const under = (input: RequestInfo | URL): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    asked.push(url);
    const body =
      url === DESC ? JSON.stringify({ files: { 'character.ply': { src: 'character.psp' } } }) : url;
    const r = new Response(body, { status: 200 });
    Object.defineProperty(r, 'url', { value: url });
    return Promise.resolve(r);
  };
  return { asked, under };
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('askEarly', () => {
  it('makes no package requests for a level-only desktop visit that draws the sample', async () => {
    const href = `${PAGE}?level=/only-level/character.json&lite=0`;
    const config = readVisit(href, '/');
    const pkg = firstPackage(config, { lighter: false, device: 'computer' }, false);
    const s = server();
    const early = askEarly(pkg, href, null, s.under);
    await settle();
    expect(s.asked).toEqual([]);
    expect(early.asked).toEqual([]);
  });

  it('asks for the descriptor, the first part and the points before the loading does, once each', async () => {
    const s = server();
    const early = askEarly(DESC, PAGE, FIRST, s.under);
    await settle();
    expect(s.asked).toEqual([DESC, FIRST, PSP]);
    expect(early.asked).toEqual([DESC, FIRST, PSP]);
    // the loading's own asks are answered from the early ones: nothing goes out again
    const d = await early.fetch(DESC);
    expect(await d.json()).toEqual({ files: { 'character.ply': { src: 'character.psp' } } });
    expect(await (await early.fetch(FIRST)).text()).toBe(FIRST);
    expect(await (await early.fetch(PSP)).text()).toBe(PSP);
    expect(s.asked).toEqual([DESC, FIRST, PSP]);
    // asked a second time, an address goes out as it always has
    await early.fetch(PSP);
    expect(s.asked).toEqual([DESC, FIRST, PSP, PSP]);
  });

  // On a 3.3 MB/s line the whole points took the line beside the first part, so the first picture (the first
  // part's) came 1 s later than it could
  it('the whole points are asked once the first part is in, never beside it', async () => {
    const s = server();
    let release: (() => void) | null = null;
    const part = new ReadableStream<Uint8Array>({
      start(controller) {
        release = () => {
          controller.enqueue(new Uint8Array([1]));
          controller.close();
        };
      },
    });
    const asked: string[] = [];
    askEarly(DESC, PAGE, FIRST, (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      asked.push(url);
      return url === FIRST ? Promise.resolve(new Response(part)) : s.under(input);
    });
    await settle();
    expect(asked).toEqual([DESC, FIRST]);
    release!();
    await settle();
    expect(asked).toEqual([DESC, FIRST, PSP]);
  });

  // A newer page (its place's picture is 1 MB): the place waited for the character to stand, and the page was
  // dark behind the character for eight seconds more than before
  it('the place’s small picture is asked right after the first part, before the whole points and the rest, and handed on', async () => {
    const PICTURE = 'https://cc.example/companion/public/acme/nova/place/1/pano_page.webp';
    const release: Record<string, () => void> = {};
    const asked: string[] = [];
    const held = (url: string): Promise<Response> =>
      new Promise((resolve) => {
        release[url] = () => {
          resolve(new Response(`bytes of ${url.split('/').pop() ?? ''}`));
        };
      });
    const early = askEarly(
      DESC,
      PAGE,
      FIRST,
      (input) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        asked.push(url);
        if (url === DESC)
          return Promise.resolve(
            new Response(
              JSON.stringify({
                files: {
                  'character.ply': { src: 'character.psp' },
                  'body.glb': { src: 'body.glb', bytes: 9 },
                },
              }),
            ),
          );
        return url === FIRST || url === PICTURE || url === PSP
          ? held(url)
          : Promise.resolve(new Response('x'));
      },
      '/companion/public/acme/nova/place/1/pano_page.webp',
    );
    await settle();
    expect(asked).toEqual([DESC, FIRST]);
    release[FIRST]();
    await settle();
    expect(asked).toEqual([DESC, FIRST, PICTURE]);
    release[PICTURE]();
    await settle();
    expect(asked).toEqual([DESC, FIRST, PICTURE, PSP]);
    expect(await (await early.picture)?.text()).toBe('bytes of pano_page.webp');
    release[PSP]();
    await settle();
    expect(asked).toContain('https://cc.example/companion/public/acme/nova/files/l512-1/body.glb');
  });

  it('the loading’s own ask for the whole points waits for the picture, and both are one request', async () => {
    const PICTURE = 'https://cc.example/companion/public/acme/nova/place/1/pano_page.webp';
    const release: Record<string, () => void> = {};
    const asked: string[] = [];
    const early = askEarly(
      DESC,
      PAGE,
      FIRST,
      (input) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        asked.push(url);
        if (url === DESC)
          return Promise.resolve(
            new Response(JSON.stringify({ files: { 'character.ply': { src: 'character.psp' } } })),
          );
        if (url !== PICTURE) return Promise.resolve(new Response(`bytes of ${url}`));
        return new Promise((resolve) => {
          release[url] = () => {
            resolve(new Response('a picture'));
          };
        });
      },
      '/companion/public/acme/nova/place/1/pano_page.webp',
    );
    await settle();
    const loading = early.fetch(PSP);
    await settle();
    expect(asked).toEqual([DESC, FIRST, PICTURE]);
    release[PICTURE]();
    expect(await (await loading).text()).toBe(`bytes of ${PSP}`);
    expect(asked.filter((u) => u === PSP)).toHaveLength(1);
  });

  it.each(['headers', 'body', 'without a first part'])(
    'lets required loading proceed after a picture stalls: %s',
    async (stall) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        const picture = new URL('pano_page.webp', PAGE).href;
        const rig = new URL('head.glb', DESC).href;
        const calls: string[] = [];
        const requested = deferred<void>();
        const rigRequested = deferred<void>();
        const headers = deferred<Response>();
        const body = new TransformStream<Uint8Array>();
        const writer = body.writable.getWriter();
        const response = new Response(body.readable);
        const first = stall === 'without a first part' ? null : FIRST;
        const early = askEarly(
          DESC,
          PAGE,
          first,
          async (input) => {
            const url =
              typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
            calls.push(url);
            if (url === DESC) {
              return Response.json({
                files: { 'character.ply': { src: PSP }, 'head.glb': { src: rig } },
              });
            }
            if (url === picture) {
              requested.resolve();
              return stall === 'body' ? response : headers.promise;
            }
            if (url === rig) rigRequested.resolve();
            return new Response(url);
          },
          picture,
        );
        await requested.promise;
        const points = early.fetch(PSP);
        await vi.advanceTimersByTimeAsync(1499);
        expect(calls).not.toContain(rig);
        expect(calls.filter((url) => url === PSP)).toHaveLength(first === null ? 1 : 0);
        await vi.advanceTimersByTimeAsync(1);
        expect(await (await points).text()).toBe(PSP);
        await rigRequested.promise;
        expect(calls.filter((url) => url === PSP)).toHaveLength(1);

        // The required requests have gone out, but the picture still supplies its bytes.
        headers.resolve(response);
        await writer.write(Uint8Array.of(97, 98, 99));
        await writer.close();
        expect(await (await early.picture)?.text()).toBe('abc');
        expect(calls.filter((url) => url === picture)).toHaveLength(1);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('a picture that fails never keeps the points waiting', async () => {
    const s = server();
    const early = askEarly(
      DESC,
      PAGE,
      FIRST,
      (input) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        return url.endsWith('pano_page.webp') ? Promise.reject(new Error('x')) : s.under(input);
      },
      '/companion/public/acme/nova/place/1/pano_page.webp',
    );
    expect(await (await early.fetch(PSP)).text()).toBe(PSP);
  });

  it('with no first part the picture comes after the whole points; one that fails, or was never asked, is null', async () => {
    const PICTURE = '/companion/public/acme/nova/place/1/pano_page.webp';
    const s = server();
    const asked: string[] = [];
    const early = askEarly(
      DESC,
      PAGE,
      null,
      (input) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        asked.push(url);
        return url.endsWith('pano_page.webp')
          ? Promise.reject(new Error('the line dropped'))
          : s.under(input);
      },
      PICTURE,
    );
    await settle();
    expect(asked).toEqual([DESC, PSP, `https://cc.example${PICTURE}`]);
    expect(await early.picture).toBeNull();
    expect(await askEarly(DESC, PAGE, FIRST, s.under).picture).toBeNull();
    expect(await askEarly(null, PAGE, null, s.under, PICTURE).picture).toBeNull();
  });

  it('never asks early for an address the loading has asked for itself', async () => {
    const s = server();
    const early = askEarly(null, PAGE, null, s.under);
    await early.fetch(PSP);
    expect(early.asked).toEqual([]);
    expect(s.asked).toEqual([PSP]);
  });

  it('a failed early ask is the loading’s own ask again, never an unhandled failure', async () => {
    let first = true;
    const asked: string[] = [];
    const under = (input: RequestInfo | URL): Promise<Response> => {
      asked.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      if (first) {
        first = false;
        return Promise.reject(new Error('the line dropped'));
      }
      return Promise.resolve(new Response('{}'));
    };
    const early = askEarly(DESC, PAGE, null, under);
    await settle();
    const r = await early.fetch(DESC);
    expect(r.ok).toBe(true);
    expect(asked).toEqual([DESC, DESC]);
  });

  it('a POST is never answered from an early ask', async () => {
    const s = server();
    const early = askEarly(DESC, PAGE, null, s.under);
    await settle();
    await early.fetch(DESC, { method: 'POST' });
    expect(s.asked.filter((u) => u === DESC)).toHaveLength(2);
  });

  // On a 3.3 MB/s line the head's rig and the rest were asked 5 to 7 s after the points, once the game's first
  // step had begun the character; the page now asks them as soon as the points are in
  const REST_DESC = {
    files: {
      'character.ply': { src: 'character.psp', bytes: 6_400_000 },
      'head.aosrig': { src: 'head.aosrig', bytes: 42_000_000 },
      'bindings.bin': { parts: [{ src: 'b1.pbn' }, { src: 'b2.pbn' }] },
      'body.glb': { src: 'body.glb', bytes: 2_100_000 },
      'skeleton.json': { src: 'skeleton.json', bytes: 96_000 },
    },
    uvAttachment: { src: 'uvbind.bin', bytes: 7_500_000 },
    sharedClips: { src: '../soma_ready_clips.json', bytes: 16_800_000 },
  };
  const FILES = 'https://cc.example/companion/public/acme/nova/files/';
  const at = (name: string): string => `${FILES}l512-1/${name}`;

  it('bytesOf: what the files a descriptor lists come to (the wait\u2019s ring counts against it)', () => {
    expect(
      bytesOf({
        files: {
          'character.ply': { src: 'character.psp', bytes: 4_000_000 },
          'head.aosrig': { src: 'head.aosrig', bytes: 42_000_000 },
          'parts.bin': { parts: [{ src: 'a.bin' }] },
        },
        uvAttachment: { src: 'uv.bin', bytes: 500 },
        sharedClips: { src: 'clips.bin', bytes: 1_500 },
      }),
    ).toBe(46_002_000);
    expect(bytesOf({})).toBe(0);
  });

  it('the copy drawn first: its size from its descriptor, as soon as that is in; 0 with none', async () => {
    const { under } = server();
    const sized = (input: RequestInfo | URL): Promise<Response> =>
      (input instanceof Request ? input.url : input.toString()) === DESC
        ? Promise.resolve(
            new Response(
              JSON.stringify({ files: { 'character.ply': { src: 'character.psp', bytes: 1234 } } }),
            ),
          )
        : under(input);
    expect(await askEarly(DESC, PAGE, null, sized).total).toBe(1234);
    expect(await askEarly(null, PAGE, null, under).total).toBe(0);
  });

  it('restOf: every other file the copy names, small first, the points left out', () => {
    expect(restOf(REST_DESC)).toEqual([
      'b1.pbn',
      'b2.pbn',
      'skeleton.json',
      'body.glb',
      'uvbind.bin',
      '../soma_ready_clips.json',
      'head.aosrig',
    ]);
  });

  it('the rest of the copy is asked once its points are in, never before, and handed on whole', async () => {
    const asked: string[] = [];
    let release: (() => void) | null = null;
    const points = new ReadableStream<Uint8Array>({
      start(controller) {
        release = () => {
          controller.enqueue(new Uint8Array([1, 2, 3]));
          controller.close();
        };
      },
    });
    const under = (input: RequestInfo | URL): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      asked.push(url);
      const body =
        url === DESC
          ? JSON.stringify(REST_DESC)
          : url === PSP
            ? points
            : `bytes of ${url.split('/').pop()}`;
      const r = new Response(body, { status: 200, headers: { 'content-encoding': 'br' } });
      Object.defineProperty(r, 'url', { value: url });
      return Promise.resolve(r);
    };
    const early = askEarly(DESC, PAGE, null, under);
    await settle();
    // the descriptor and the points alone: the line is the first picture's
    expect(asked).toEqual([DESC, PSP]);
    release!();
    await settle();
    expect(asked).toEqual([
      DESC,
      PSP,
      at('b1.pbn'),
      at('b2.pbn'),
      at('skeleton.json'),
      at('body.glb'),
      at('uvbind.bin'),
      `${FILES}soma_ready_clips.json`,
      at('head.aosrig'),
    ]);
    // the loading's ask takes the answer, whole, from where it came; nothing goes out again
    const head = await early.fetch(at('head.aosrig'));
    expect(head.url).toBe(at('head.aosrig'));
    expect(head.headers.get('content-encoding')).toBeNull();
    expect(await head.text()).toBe('bytes of head.aosrig');
    expect(asked.filter((u) => u === at('head.aosrig'))).toHaveLength(1);
  });

  it('a file the loading asked for itself is not asked early', async () => {
    const asked: string[] = [];
    const under = (input: RequestInfo | URL): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      asked.push(url);
      const r = new Response(url === DESC ? JSON.stringify(REST_DESC) : 'x');
      Object.defineProperty(r, 'url', { value: url });
      return Promise.resolve(r);
    };
    const early = askEarly(DESC, PAGE, null, under);
    await early.fetch(at('head.aosrig'));
    await settle();
    expect(asked.filter((u) => u === at('head.aosrig'))).toHaveLength(1);
  });
});
