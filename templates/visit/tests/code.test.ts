/** The code a character's page needs, asked ahead (src/code.ts, and the page's first script). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { askGuest, coreNames } from '../src/code';

const PAGE = 'https://cc.example/play/visit/?visit=/companion/public/acme/nova';

describe("the page's first script", () => {
  it('asks for the lookup, never for the graphics card: the renderer owns that (AGENTS.md, hard rule 7)', () => {
    const html = readFileSync(join(import.meta.dirname, '../index.html'), 'utf8');
    expect(html).toContain('window.__visitLookup');
    expect(html).not.toContain('navigator.gpu');
  });
});

describe('askGuest', () => {
  it("asks for the game's module, then every WebAssembly part the module names, once each, beside it", async () => {
    const asked: string[] = [];
    const loaded: string[] = [];
    const text =
      "getCoreModule('game.core.wasm'); getCoreModule('game.core2.wasm'); getCoreModule('game.core.wasm')";
    await askGuest(
      './guest/game.js',
      PAGE,
      (href) => asked.push(href),
      (href) => {
        loaded.push(href);
        return Promise.resolve(text);
      },
    );
    expect(loaded).toEqual(['https://cc.example/play/visit/guest/game.js']);
    expect(asked).toEqual([
      'https://cc.example/play/visit/guest/game.core.wasm',
      'https://cc.example/play/visit/guest/game.core2.wasm',
    ]);
  });

  it('a module that cannot be had, or names no part, asks for nothing more and fails nothing', async () => {
    const asked: string[] = [];
    await askGuest(
      './guest/game.js',
      PAGE,
      (href) => asked.push(href),
      () => Promise.reject(new Error('the line dropped')),
    );
    await askGuest(
      './guest/game.js',
      PAGE,
      (href) => asked.push(href),
      () => Promise.resolve('no parts here'),
    );
    expect(asked).toEqual([]);
  });

  it('reads the parts from the text of the module', () => {
    expect(coreNames("getCoreModule('game.core.wasm'), getCoreModule('game.core3.wasm')")).toEqual([
      'game.core.wasm',
      'game.core3.wasm',
    ]);
    expect(coreNames('nothing here')).toEqual([]);
  });
});
