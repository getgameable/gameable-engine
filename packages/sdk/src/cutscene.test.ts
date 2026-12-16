import { describe, expect, it } from 'vitest';

import { cutscene } from './cutscene';
import { defineGame } from './defineGame';
import { createGuest } from './runtime';
import { createStubHost, stubConfig, stubFrame } from './testing';
import type { Command, CutsceneCmd } from './types';

/**
 * The cutscene commands of one frame.
 *
 * @param commands The frame's list.
 * @returns Their payloads.
 */
function cutscenes(commands: readonly Command[]): CutsceneCmd[] {
  const out: CutsceneCmd[] = [];
  for (const c of commands) if (c.tag === 'cutscene') out.push(c.val);
  return out;
}

describe('the cutscene facade', () => {
  it('preloads, plays and skips by asset id, never by URL', () => {
    let frame = 0;
    let handle = 0;
    const game = defineGame({
      systems: [
        () => {
          if (frame === 0) handle = cutscene.preload('kael-falls');
          if (frame === 1)
            cutscene.play('kael-falls', {
              fadeIn: 250,
              fadeOut: 0,
              skippable: false,
              pause: false,
            });
          if (frame === 2) cutscene.play(handle);
          if (frame === 3) cutscene.skip();
        },
      ],
    });
    const guest = createGuest(createStubHost(), game);
    guest.init(stubConfig());

    expect(cutscenes(guest.tick(stubFrame(0)).commands)).toEqual([
      { action: 'preload', asset: 1, fadeInMs: 400, fadeOutMs: 400, skippable: true, pause: true },
    ]);
    expect(handle).toBe(1);
    frame = 1;
    expect(cutscenes(guest.tick(stubFrame(1)).commands)).toEqual([
      { action: 'play', asset: 1, fadeInMs: 250, fadeOutMs: 0, skippable: false, pause: false },
    ]);
    frame = 2;
    expect(cutscenes(guest.tick(stubFrame(2)).commands)).toEqual([
      { action: 'play', asset: 1, fadeInMs: 400, fadeOutMs: 400, skippable: true, pause: true },
    ]);
    frame = 3;
    expect(cutscenes(guest.tick(stubFrame(3)).commands)).toEqual([
      { action: 'skip', asset: 0, fadeInMs: 400, fadeOutMs: 400, skippable: true, pause: true },
    ]);
  });

  it('sends nothing for an unknown id or a zero handle', () => {
    const game = defineGame({
      systems: [
        () => {
          expect(cutscene.play(0)).toBe(0);
        },
      ],
    });
    const guest = createGuest(createStubHost(), game);
    guest.init(stubConfig());
    expect(cutscenes(guest.tick(stubFrame(0)).commands)).toEqual([]);
  });
});
