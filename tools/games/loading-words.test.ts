// @vitest-environment jsdom
/**
 * No character's loading says a byte count, on any page a template makes: the percent alone. A package's size counts
 * files a page never asks for (the head's rig file whole, the shared clips), so a line said "of 80 MB" while about
 * 21 MB came down before the character stood.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../../templates');
/** A headset test page's own words of the chip's memory: not a loading line. */
const NOT_LOADING = new Set(['xrTest.ts']);

/** Every source file of every template. */
function sources(): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const at = join(dir, name);
      if (statSync(at).isDirectory()) walk(at);
      else if (/\.ts$/.test(name) && !NOT_LOADING.has(name))
        out.push({ path: at, text: readFileSync(at, 'utf8') });
    }
  };
  for (const t of readdirSync(ROOT)) {
    const src = join(ROOT, t, 'src');
    try {
      if (statSync(src).isDirectory()) walk(src);
    } catch {
      // (a template with no source folder)
    }
  }
  return out;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('a character loading', () => {
  it('no template draws a byte count: no number put before "MB" in any text it makes', () => {
    const found = sources().flatMap(({ path, text }) =>
      text
        .split('\n')
        .filter((line) => !/^\s*(\*|\/\/)/.test(line))
        .filter((line) => /\$\{[^}]*\}[^`'"]*\bMB\b/.test(line) || /\bmegabytes\(/.test(line))
        .map((line) => `${path}: ${line.trim()}`),
    );
    expect(found).toEqual([]);
  });

  it.each(['action', 'action-rpg', 'arcade-board'])(
    "the game's loading screen says its percent and the hero coming (%s)",
    async (template) => {
      const { createLoadingScreen } = (await import(
        `../../templates/${template}/src/loading.ts`
      )) as {
        createLoadingScreen: (...a: unknown[]) => {
          progress: (p: unknown) => void;
          element: HTMLElement;
        };
      };
      const screen = createLoadingScreen('Game', 'Room', ['Nova'], null);
      screen.progress({
        loaded: 3_100_000,
        total: 81_200_000,
        files: 1,
        filesTotal: 9,
        characters: [
          { id: 'char.hero.nova', state: 'loading', loaded: 3_100_000, total: 81_200_000 },
        ],
      });
      const words = screen.element.querySelector('.loading-words')!.textContent;
      expect(words).toBe('3%  ·  nova');
      expect(words).not.toMatch(/MB/);
    },
  );

  it("the hangout game's loading line says its percent alone", async () => {
    document.body.innerHTML =
      '<div class="page-wait" role="status"><b></b><span>Loading…</span><em class="page-wait-bar"><i></i></em></div>';
    const { createPageControls } = await import('../../templates/hangout-roleplay/src/page.ts');
    const page = createPageControls('Nova');
    page.progress(0.038);
    const line = document.querySelector('.page-wait span')!.textContent;
    expect(line).toBe('Loading… 3%');
    page.progress(0.995);
    expect(document.querySelector('.page-wait span')!.textContent).toBe('Loading… 99%');
    page.progress(1);
    expect(document.querySelector<HTMLElement>('.page-wait')!.hidden).toBe(true);
  });
});
