// @vitest-environment jsdom
/**
 * The wait (a visitor always knows what is going on, a card on another site too; the character's picture gives way
 * straight to the character): until something of a character is on the page it shows the studio
 * stage's waiting cloud and its ring, from the page's first moment, and tells the page that frames it so
 * (`gameable-wait`). The moment the character's first copy is in, it is shown and the cloud goes. Nothing of the
 * character ever waits for the cloud. No loading line of the page's own.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { makeCloud } from '../src/wait/cloud';
import {
  MATERIALISE,
  RING_AFTER_MS,
  expectedCharacter,
  particleCount,
  ringPercent,
} from '../src/wait/numbers';
import { createPageWait, type WaitView } from '../src/wait/page';
import { FRAGMENT, VERTEX } from '../src/wait/shader';
import { createWaitState } from '../src/wait/state';
import type { VisitWait } from '../src/wait/first';

const here = import.meta.dirname;
const read = (path: string): string =>
  readFileSync(join(here, path), 'utf8').replace(/\r\n/g, '\n');
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const FRAME = 1 / 60;

/** Step a wait `seconds` on, a frame at a time. */
function run(state: ReturnType<typeof createWaitState>, seconds: number): void {
  for (let t = 0; t < seconds - 1e-9; t += FRAME) state.tick(FRAME);
}

describe("the wait's numbers are the studio stage's", () => {
  it('as many particles as the stage draws, by the figure', () => {
    expect(MATERIALISE.count.max).toBe(120000);
    expect(particleCount(0.001)).toBe(MATERIALISE.count.min);
    expect(particleCount(1)).toBe(88000);
    expect(particleCount(1e6)).toBe(120000);
  });

  it('the ring: a whole percent, 99 until every byte is in', () => {
    expect(ringPercent(0)).toBe(0);
    expect(ringPercent(0.374)).toBe(37);
    expect(ringPercent(0.9999)).toBe(99);
    expect(ringPercent(1)).toBe(100);
    expect(RING_AFTER_MS).toBe(2000);
  });
});

describe("the particles' shader is the stage's text", () => {
  it('written with the numbers, nothing left to fill in', () => {
    expect(VERTEX).not.toContain('${');
    expect(FRAGMENT).not.toContain('${');
    expect(VERTEX).toContain('mix(0.05, 0.5, uEnergy)');
    expect(VERTEX).toContain('float gmMatArrival(vec3 p, float rim)');
    expect(VERTEX).toContain('uniform vec4 uLoose;');
    expect(VERTEX).toContain('attribute vec3 position;');
    expect(FRAGMENT).toContain('gl_FragColor = vec4(col * a, a);');
  });

  it('says where it was carried from', () => {
    const text = read('../src/wait/shader.ts');
    expect(text).toMatch(/carried over byte for byte from the Gameable studio's\n \* stage/);
  });
});

describe('the cloud', () => {
  it('the same cloud every time, every home inside the far dust', () => {
    const a = makeCloud();
    const b = makeCloud();
    expect(a.max).toBe(120000);
    expect(Array.from(a.homes.subarray(0, 30))).toEqual(Array.from(b.homes.subarray(0, 30)));
    expect(Array.from(a.seeds.subarray(0, 16))).toEqual(Array.from(b.seeds.subarray(0, 16)));
    let far = 0;
    for (let i = 0; i < a.max; i++)
      far = Math.max(far, Math.hypot(a.homes[i * 3], a.homes[i * 3 + 1], a.homes[i * 3 + 2]));
    expect(far).toBeLessThanOrEqual(MATERIALISE.cloud.dust[1] + 1e-6);
  });

  it('nothing pairs a particle with a point of the character: the cloud takes no shape and lands on nothing', () => {
    const cloud = read('../src/wait/cloud.ts');
    expect(cloud).not.toMatch(/assignTargets|ranksOf|orderTargets/);
    const drawer = read('../src/wait/drawer.ts');
    expect(drawer).not.toMatch(/targets\(/);
    expect(drawer).toContain("gl.uniform1f(u('uHasTargets'), 0);");
    expect(drawer).toContain("gl.uniform1f(u('uWhole'), 0);");
    expect(drawer).toContain("gl.uniform4f(u('uStream'), 0, 0, 1, -1);");
  });
});

describe('the wait, step by step', () => {
  it('a cloud where he will stand from the first frame, fading in', () => {
    const state = createWaitState();
    state.tick(FRAME);
    const first = state.frame();
    expect(first.on).toBe(true);
    expect(first.cloud).toBeGreaterThan(0);
    expect(first.cloud).toBeLessThan(0.1);
    expect(first.alpha).toBe(1);
    run(state, MATERIALISE.cloudInSeconds);
    expect(state.frame().cloud).toBeCloseTo(1, 1);
    expect(state.phase).toBe('waiting');
    // it waits for as long as nothing of him is on the page, and is told nothing else
    run(state, 30);
    expect(state.phase).toBe('waiting');
    expect(state.frame().on).toBe(true);
    expect(Object.keys(state).sort()).toEqual(
      [
        'bounds',
        'expect',
        'fraction',
        'frame',
        'leaving',
        'letGo',
        'phase',
        'progress',
        'soft',
        'soften',
        'tick',
      ].sort(),
    );
  });

  it('his first copy is in: the cloud stays, thinner, and the wait goes only when he is ready', () => {
    const state = createWaitState();
    run(state, 1);
    state.soften();
    expect(state.soft).toBe(true);
    run(state, 2);
    expect(state.phase).toBe('waiting');
    expect(state.leaving).toBe(false);
    expect(state.frame().on).toBe(true);
    expect(state.frame().alpha).toBeCloseTo(0.5, 1);
    state.letGo();
    run(state, 1);
    expect(state.phase).toBe('gone');
    // (once it is going, nothing softens it again)
    const late = createWaitState();
    run(late, 1);
    late.letGo();
    late.soften();
    expect(late.soft).toBe(false);
  });

  it('something of him is on the page: the cloud fades out over him in 0.9 s and the wait is over', () => {
    const state = createWaitState();
    run(state, 1);
    state.letGo();
    expect(state.leaving).toBe(true);
    run(state, MATERIALISE.cloudOutSeconds / 2);
    expect(state.frame().alpha).toBeGreaterThan(0.3);
    expect(state.frame().alpha).toBeLessThan(0.7);
    expect(state.phase).toBe('waiting');
    run(state, MATERIALISE.cloudOutSeconds);
    expect(state.phase).toBe('gone');
    expect(state.frame().on).toBe(false);
    expect(MATERIALISE.cloudOutSeconds).toBe(0.9);
  });

  it('where he will stand is taken while it waits, not once it goes', () => {
    const state = createWaitState();
    const tall = expectedCharacter(0, 2.2);
    state.expect(tall);
    expect(state.bounds).toBe(tall);
    state.letGo();
    state.expect(expectedCharacter(0, 1));
    expect(state.bounds).toBe(tall);
  });

  it('less motion asked for: no particles, and nothing to fade when it goes', () => {
    const state = createWaitState(true);
    run(state, 1);
    expect(state.frame().on).toBe(false);
    expect(state.phase).toBe('waiting');
    state.letGo();
    state.tick(FRAME);
    expect(state.phase).toBe('gone');
  });

  it('the ring counts up and never back: the bytes are nine tenths of it', () => {
    const state = createWaitState();
    expect(state.fraction).toBeNull();
    state.progress(0.4);
    state.progress(0.2);
    expect(state.fraction).toBeCloseTo(0.36);
    state.progress(Number.NaN);
    expect(state.fraction).toBeCloseTo(0.36);
  });

  it('every byte in: the last tenth moves on while he is made, never past 99 until he is ready', () => {
    const state = createWaitState();
    state.progress(0.99);
    const bytesIn = state.fraction ?? 0;
    run(state, 1);
    const later = state.fraction ?? 0;
    expect(later).toBeGreaterThan(bytesIn);
    run(state, 30);
    expect(state.fraction).toBeLessThan(0.995);
    state.progress(1);
    expect(state.fraction).toBe(1);
  });
});

describe('the wait as the page drives it', () => {
  /** A wait that only records what it is told. */
  function recorded(): VisitWait & { told: string[] } {
    const told: string[] = [];
    return {
      told,
      over: false,
      firstMs: null,
      camera: () => void told.push('camera'),
      expect: (b: { half: number[] }) => void told.push(`expect:${b.half[1].toFixed(2)}`),
      progress: (part: number) => void told.push(`progress:${part.toFixed(2)}`),
      letGo: () => void told.push('letGo'),
      soften: () => void told.push('soften'),
    };
  }
  const view = {
    camera: {
      matrixWorldInverse: { elements: IDENTITY },
      projectionMatrix: { elements: IDENTITY },
    },
  } as WaitView;

  it('where he will stand, from the figure the lookup measured', () => {
    const wait = recorded();
    createPageWait(wait, { bottom: 0, top: 1.8 });
    expect(wait.told).toEqual([`expect:${expectedCharacter(0, 1.8).half[1].toFixed(2)}`]);
  });

  it("the ring's number is the files' own count, 99 at most", () => {
    const wait = recorded();
    const page = createPageWait(wait, null);
    page.progress(40, 100);
    page.progress(100, 100);
    page.progress(5, 0);
    expect(wait.told).toEqual(['progress:0.40', 'progress:0.99']);
  });

  it('the camera the page draws through, each frame, until the wait is over; and that it can go', () => {
    const wait = recorded();
    const page = createPageWait(wait, null);
    page.see(undefined);
    expect(wait.told).toEqual([]);
    page.see(view);
    page.see(view);
    expect(wait.told).toEqual(['camera', 'camera']);
    page.letGo();
    expect(wait.told.at(-1)).toBe('letGo');
    expect(page.over).toBe(false);
    (wait as unknown as { over: boolean }).over = true;
    page.see(view);
    expect(wait.told.filter((t) => t === 'camera')).toHaveLength(2);
    expect(page.over).toBe(true);
  });

  it('the page asks nothing of the character for the wait: no still figure looked for, no share of opacity, nothing that waits for the cloud', () => {
    const page = read('../src/wait/page.ts');
    expect(page).not.toMatch(/setFragmentAlpha|getObjectByName|visible\s*=|landed|sampleShape/);
    expect(Object.keys(createPageWait(recorded(), null)).sort()).toEqual(
      ['letGo', 'over', 'progress', 'see', 'soften'].sort(),
    );
    expect(() => read('../src/wait/shape.ts')).toThrow();
  });

  it('no first script on the page: the page loads as it did before one', () => {
    const page = createPageWait(null, { bottom: 0, top: 1.7 });
    expect(() => {
      page.progress(1, 2);
      page.see(view);
      page.letGo();
    }).not.toThrow();
    expect(page.over).toBe(true);
  });
});

describe("the wait's first script", () => {
  let startWait: typeof import('../src/wait/first').startWait;
  let WAIT: string;
  beforeAll(async () => {
    // (the module starts a wait on the page it is loaded in, unless one is already noted)
    window.__visitWait = null;
    ({ startWait, WAIT } = await import('../src/wait/first'));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  /** A page whose frames this test steps, framed by another whose messages it keeps. */
  function page(): { step: (ms: number) => void; said: unknown[]; parent: Window } {
    document.body.innerHTML = '<iframe id="p"></iframe>';
    const parent = document.querySelector<HTMLIFrameElement>('#p')!.contentWindow!;
    const said: unknown[] = [];
    vi.spyOn(parent, 'postMessage').mockImplementation((data: unknown) => {
      said.push(data);
    });
    let next: FrameRequestCallback | null = null;
    let now = 0;
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => {
      next = f;
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {
      next = null;
    });
    vi.spyOn(window.performance, 'now').mockImplementation(() => now);
    Object.defineProperty(document.documentElement, 'clientWidth', {
      value: 800,
      configurable: true,
    });
    Object.defineProperty(document.documentElement, 'clientHeight', {
      value: 600,
      configurable: true,
    });
    return {
      said,
      parent,
      step(ms) {
        for (let t = 0; t < ms; t += 16) {
          now += 16;
          const f = next;
          next = null;
          f?.(now);
        }
      },
    };
  }

  it('a browser that cannot draw the particles shows the ring at once, in the middle of where he will stand, and says the word once', () => {
    const p = page();
    // (jsdom gives no WebGL)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const wait = startWait(window, p.parent)!;
    p.step(32);
    const ring = document.querySelector<HTMLElement>('.visit-wait-ring')!;
    expect(ring).not.toBeNull();
    expect(ring.style.visibility).toBe('visible');
    expect(document.querySelector('canvas.visit-wait')).toBeNull();
    expect(p.said).toEqual([{ kind: WAIT }]);
    expect(WAIT).toBe('gameable-wait');
    // no number until there is one; then the files' share, nine tenths of the ring
    const number = ring.querySelector<HTMLElement>('.visit-wait-ring-number')!;
    expect(number.style.visibility).toBe('hidden');
    wait.progress(0.4);
    p.step(32);
    expect(number.textContent).toBe('36%');
    // (no part of the ring says 'visible' for itself: such a part stayed on screen after the ring was hidden)
    expect(ring.querySelectorAll('[style*="visibility: visible"]')).toHaveLength(0);
    expect(ring.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('36');
    p.step(1000);
    expect(p.said).toHaveLength(1);
    // something of him is on the page: the ring goes, nothing of the wait is left
    wait.letGo();
    p.step(32);
    expect(wait.over).toBe(true);
    expect(document.querySelector('.visit-wait-ring')).toBeNull();
    // (the wait has no way to be handed a character, or to hold one back)
    expect(Object.keys(wait).sort()).toEqual(
      ['camera', 'expect', 'firstMs', 'letGo', 'over', 'progress', 'soften'].sort(),
    );
  });

  it('his first copy is in: he is soft and the ring counts on; ready, he is sharp, and soft never outlives the wait', () => {
    const p = page();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const wait = startWait(window, p.parent)!;
    p.step(32);
    wait.progress(0.99);
    wait.soften();
    p.step(32);
    const root = document.documentElement;
    expect(root.dataset.soft).toBe('');
    const ring = document.querySelector<HTMLElement>('.visit-wait-ring')!;
    expect(ring.style.visibility).toBe('visible');
    const number = ring.querySelector<HTMLElement>('.visit-wait-ring-number')!;
    expect(number.textContent).toBe('89%');
    wait.letGo();
    expect(root.dataset.soft).toBeUndefined();
    p.step(32);
    expect(wait.over).toBe(true);
    // (a failure goes the same way: the page's own words are never left blurred)
    const again = startWait(window, p.parent)!;
    again.soften();
    expect(root.dataset.soft).toBe('');
    again.letGo();
    expect(root.dataset.soft).toBeUndefined();
    const css = read('../src/style.css');
    expect(css).toMatch(
      /:root\[data-soft\] #canvas \{\n {2}filter: blur\(9px\) saturate\(0\.85\);\n {2}opacity: 0\.85;\n {2}transition: none;\n\}/,
    );
    expect(css).toMatch(
      /#canvas \{[^}]*transition:\n {4}filter 0\.8s ease-out,\n {4}opacity 0\.8s ease-out;/,
    );
  });

  it("the lookup's ground is put up before the page's code is in, and the word waits for it", async () => {
    const p = page();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    let answer: (r: Response) => void = () => undefined;
    (window as unknown as { __visitLookup?: unknown }).__visitLookup = {
      url: 'https://x.test/lookup',
      answer: new Promise<Response>((resolve) => (answer = resolve)),
    };
    try {
      startWait(window, p.parent);
      p.step(320);
      // the ring is up, the word is not said: the page behind it may still change colour
      expect(document.querySelector<HTMLElement>('.visit-wait-ring')!.style.visibility).toBe(
        'visible',
      );
      expect(p.said).toEqual([]);
      const body = { inputs: { setting: { canvas: '#f5f4f0' } }, figure: { bottom: 0, top: 1.9 } };
      answer(new Response(JSON.stringify(body), { status: 200 }));
      await vi.waitFor(() => expect(document.documentElement.dataset.ground).toBe('light'));
      p.step(32);
      expect(p.said).toEqual([{ kind: WAIT }]);
    } finally {
      delete (window as unknown as { __visitLookup?: unknown }).__visitLookup;
      delete document.documentElement.dataset.ground;
      document.documentElement.style.background = '';
    }
  });

  it('a lookup that does not answer holds the word a second and a half, no longer', () => {
    const p = page();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    (window as unknown as { __visitLookup?: unknown }).__visitLookup = {
      url: 'https://x.test/lookup',
      answer: new Promise<Response>(() => undefined),
    };
    try {
      startWait(window, p.parent);
      p.step(1400);
      expect(p.said).toEqual([]);
      p.step(200);
      expect(p.said).toEqual([{ kind: WAIT }]);
    } finally {
      delete (window as unknown as { __visitLookup?: unknown }).__visitLookup;
    }
  });

  it("a camera that does not have him in view yet is not taken: the ring stays where the wait's own camera puts it", () => {
    const p = page();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const wait = startWait(window, p.parent)!;
    p.step(32);
    const ring = document.querySelector<HTMLElement>('.visit-wait-ring')!;
    const host = ring.querySelector<HTMLElement>('[role="progressbar"]')!;
    const first = host.style.transform;
    expect(ring.style.visibility).toBe('visible');
    // the engine's camera before its game has framed him: at the world's middle, he is not in front of it
    const lens = [1.5, 0, 0, 0, 0, 2, 0, 0, 0, 0, -1, -1, 0, 0, -0.1, 0];
    wait.camera(IDENTITY, lens);
    p.step(700);
    expect(ring.style.visibility).toBe('visible');
    expect(host.style.transform).toBe(first);
    // then it has him in view, a little to one side: the ring glides there
    const framed = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.6, -0.85, -5, 1];
    wait.camera(framed, lens);
    p.step(700);
    expect(ring.style.visibility).toBe('visible');
    expect(host.style.transform).not.toBe(first);
  });

  it('the top page has nobody to tell', () => {
    const p = page();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const spy = vi.spyOn(window, 'postMessage');
    startWait(window, window);
    p.step(64);
    expect(spy).not.toHaveBeenCalled();
    expect(p.said).toEqual([]);
  });
});

describe('the page has one sign of loading, there from its html', () => {
  it("the html takes the wait's first script before the page's own code, and has no loading line", () => {
    const html = read('../index.html');
    expect(html.match(/<!-- wait:first -->/g)).toHaveLength(1);
    expect(html.indexOf('<!-- wait:first -->')).toBeLessThan(html.indexOf('src="/src/main.ts"'));
    expect(html).not.toContain('page-wait');
    expect(html).not.toContain('Loading');
    expect(read('../vite.config.ts')).toContain("const WAIT_MARK = '<!-- wait:first -->';");
    expect(read('../src/style.css')).not.toContain('page-wait');
    expect(read('../src/page.ts')).not.toMatch(/page-wait|Loading…/);
  });

  it('the first script imports nothing but its own folder and the ground rules (it is built into the html: a few tens of kilobytes)', () => {
    const seen = new Set<string>();
    const walk = (name: string): void => {
      if (seen.has(name)) return;
      seen.add(name);
      const text = read(`../src/wait/${name}.ts`);
      for (const m of text.matchAll(/^import\s+(type\s+)?[^;]*?from\s+'([^']+)';/gm)) {
        if (m[2] === '../ground') continue;
        expect(m[2], `${name}.ts imports ${m[2]}`).toMatch(/^\.\/[a-z]+$/);
        if (!m[1]) walk(m[2].slice(2));
      }
    };
    walk('first');
    expect([...seen].sort()).toEqual([
      'cloud',
      'drawer',
      'first',
      'numbers',
      'ring',
      'shader',
      'state',
    ]);
    // (the ground rules themselves import nothing)
    expect(read('../src/ground.ts')).not.toMatch(/^import\s/m);
  });

  it('the page shows the character the moment his first copy is in, soft under the wait until he is ready, and nothing of his waits for it', () => {
    const code = read('../src/instance.ts');
    expect(code).toContain(
      'const waiting = createPageWait(window.__visitWait ?? null, config.figure);',
    );
    expect(code).toContain('stillFirst: true,');
    // his first copy is in (the engine draws it still, as it always did): he is soft under the wait, an older page's
    // own loading line goes, and the page that frames this one is told he is on screen. No condition on the wait.
    expect(code).toMatch(
      /report\.stillMs \?\?= Math\.round\(performance\.now\(\)\);\n\s+waiting\.soften\(\);\n\s+ui\.progress\(1\);\n\s+sayShown\(\);\n\s+\}/,
    );
    // the wait goes when he is ready (and where no first copy came, then too)
    expect(code).toMatch(
      /report\.readyMs = Math\.round\(performance\.now\(\)\);\n(?:\s*\/\/[^\n]*\n)*\s+waiting\.letGo\(\);\n(?:\s*\/\/[^\n]*\n)*\s+sayShown\(\);/,
    );
    // nothing of the character is touched for the wait, and nothing waits for it
    expect(code).not.toMatch(/waiting\.landed|setFragmentAlpha|still-points|waiting\.over/);
    const ui = read('../src/ui.ts');
    expect(ui).toContain('older.progress?.(share);');
    expect(ui).toContain('older.progress?.(1);');
    expect(read('../src/page.ts')).not.toMatch(/\bprogress\(/);
    // the camera, in a module's update (the engine runs it before it draws)
    expect(code.match(/\bwaiting\.see\(/g)).toHaveLength(1);
    expect(code).toMatch(
      /id: 'visit-wait',\n\s+order: 900,\n\s+init\(ctx: EngineContext\) \{\n\s+drawn = \{ camera: ctx\.camera \};\n\s+\},\n\s+update\(\) \{\n\s+waiting\.see\(drawn\);/,
    );
    expect(code).toMatch(
      /\.\.\.\(config\.world \? \[world\(\)\] : \[\]\),\n\s+waitModule,\n\s+\];/,
    );
    // the place's turn is the loading order's own again
    expect(
      code.match(/placeTurn\(\) \?\? Promise\.resolve\(\)\)\n\s+\.then\(\(\) =>/g),
    ).toHaveLength(2);
    expect(code).toMatch(/sayNotDrawn\(\);\n\s+waiting\.letGo\(\);/);
    // a thing: the wait goes when it is ready; the page says it is on screen after its first drawn frame (src/shown.ts)
    expect(code).toMatch(
      /report\.readyMs = Math\.round\(performance\.now\(\)\);\n\s+waiting\.letGo\(\);\n\s+\},/,
    );
    expect(code).toMatch(/endFrame: shownAfterFirstFrame\(\),/);
    expect(code).toMatch(
      /override onFailure\(error: unknown\): 'handled' \{\n(?:\s*\/\/[^\n]*\n)*\s+window\.__visitWait\?\.letGo\(\);/,
    );
  });
});
