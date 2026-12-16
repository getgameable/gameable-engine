// @vitest-environment jsdom
/**
 * The page says its character stands to the page that frames it (the studio's card player: the card's own
 * picture is the player's face until the character stands, never a dark box saying "Loading…"). Where the character
 * could not be drawn the same word carries `drawn: false`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SHOWN, sayNotDrawn, sayShown, shownAfterFirstFrame } from '../src/shown';

const code = readFileSync(join(import.meta.dirname, '../src/instance.ts'), 'utf8').replace(
  /\r\n/g,
  '\n',
);

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

/** A frame's window standing in for the page that frames this one, and what was posted to it. */
function framedBy(): { parent: Window; said: unknown[] } {
  document.body.innerHTML = '<iframe id="p"></iframe>';
  const parent = document.querySelector<HTMLIFrameElement>('#p')!.contentWindow!;
  const said: unknown[] = [];
  vi.spyOn(parent, 'postMessage').mockImplementation((data: unknown) => {
    said.push(data);
  });
  return { parent, said };
}

describe('the page says its character stands', () => {
  it('to the page that frames it: our word, once each time it is said', () => {
    const { parent, said } = framedBy();
    sayShown(parent);
    expect(said).toEqual([{ kind: SHOWN }]);
  });

  it('a character that could not be drawn: the same word, with drawn false', () => {
    const { parent, said } = framedBy();
    sayNotDrawn(parent);
    expect(said).toEqual([{ kind: SHOWN, drawn: false }]);
  });

  it('the top page has nobody to tell', () => {
    const spy = vi.spyOn(window, 'postMessage');
    sayShown(window);
    sayNotDrawn(window);
    expect(spy).not.toHaveBeenCalled();
  });

  it('is said where the character is first on screen (still) and where it is ready; where it could not be drawn, with drawn false', () => {
    const character = code.slice(0, code.indexOf('private prepareThing('));
    expect(character.match(/\bsayShown\(\);/g)).toHaveLength(2);
    // (at the first copy with no condition on the wait: the character is never held back for it; it is soft under the
    // wait until it is ready)
    expect(code).toMatch(
      /report\.stillMs \?\?= Math\.round\(performance\.now\(\)\);\n\s+waiting\.soften\(\);\n\s+ui\.progress\(1\);\n\s+sayShown\(\);/,
    );
    expect(code.match(/\bsayNotDrawn\(\);/g)).toHaveLength(1);
    expect(code).toMatch(
      /ui\.characterReady\(\);\n\s+report\.readyMs = Math\.round\(performance\.now\(\)\);\n(?:\s*\/\/[^\n]*\n)*\s+waiting\.letGo\(\);\n(?:\s*\/\/[^\n]*\n)*\s+sayShown\(\);/,
    );
    expect(code).toMatch(
      /this\.onLoadFailure\(message\);\n(?:\s*\/\/[^\n]*\n)*\s+fallbackTalk\?\.tell\('ready:1\.6'\);\n\s+ui\.characterReady\(\);\n(?:\s*\/\/[^\n]*\n)*\s+sayNotDrawn\(\);/,
    );
  });

  it('says a thing is shown once, after the first render and never during init', () => {
    const view = code.slice(
      code.indexOf("id: 'thing-view'"),
      code.indexOf('this.pageModules = () => [splat(), view]'),
    );
    const init = view.slice(view.indexOf('async init('), view.indexOf('update()'));
    expect(init).not.toMatch(/\bsayShown\(/);
    expect(view).toMatch(/endFrame: shownAfterFirstFrame\(\)/);

    const { parent, said } = framedBy();
    const endFrame = shownAfterFirstFrame(parent);
    expect(said).toEqual([]);
    endFrame();
    expect(said).toEqual([{ kind: SHOWN }]);
    endFrame();
    expect(said).toEqual([{ kind: SHOWN }]);
  });
});
