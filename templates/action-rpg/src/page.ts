/**
 * What the page tells the game, as short status lines on the conversation channel of
 * entity 0 (the page itself), and what the game answers through its HUD model.
 *
 * | Line | Means |
 * | --- | --- |
 * | `setup:<heroes>,<touch>` | How many heroes the page spawned for the selector; 1 on a touch screen |
 * | `aspect:<w/h>` | The screen's shape |
 * | `drawn:<i>` | Hero `i` is on screen (its package stands) |
 * | `frame:<i>,ex,ey,ez,tx,ty,tz,fov` | The body framing for hero `i`, from its own measures, relative to its feet |
 * | `play:<up>,<back>,<pitchDeg>,<fov>` | The play camera rule for the chosen hero, from its measures |
 * | `focus:<i>` / `next` / `prev` | The page's buttons moved the selector's focus |
 * | `retry` | The page's button after a fall or a win |
 *
 * The game answers with the HUD model (`src/hud.ts`): the phase, the focus, the objective, the
 * health, the enemies left, a message, and a `moment` to play.
 */
import type { GameContext } from 'gameable';

import { rpgStatus } from './rpg-page';
import { state, type Frame } from './state';
import { moveFocus } from './systems/select';
import { retry } from './systems/hero';

const PAGE = 0;

function nums(text: string): number[] {
  return text.split(',').map((s) => Number(s));
}

/** One status line. */
export function status(line: string, ctx: GameContext): void {
  if (rpgStatus(line, ctx)) return;
  const colon = line.indexOf(':');
  const key = colon < 0 ? line : line.slice(0, colon);
  const rest = colon < 0 ? '' : line.slice(colon + 1);
  switch (key) {
    case 'setup': {
      const [heroes, touch] = nums(rest);
      state.heroCount = Math.max(0, Math.min(state.heroes.length, heroes ?? 0));
      state.touch = touch === 1;
      return;
    }
    case 'aspect':
      state.aspect = Math.max(0.2, Number(rest) || 1);
      return;
    case 'drawn': {
      const i = Number(rest);
      if (i >= 0 && i < state.heroCount) state.drawn[i] = 1;
      return;
    }
    case 'frame': {
      const [i, ex, ey, ez, tx, ty, tz, fov] = nums(rest);
      if (i === undefined || i < 0 || i >= state.heroCount) return;
      const frame: Frame = {
        eye: [ex ?? 0, ey ?? 1.5, ez ?? 3],
        target: [tx ?? 0, ty ?? 1, tz ?? 0],
        fov: fov ?? 37.85,
      };
      state.frames[i] = frame;
      return;
    }
    case 'play': {
      const [up, back, pitchDeg, fov] = nums(rest);
      state.play = { up: up ?? 4, back: back ?? 9, pitchDeg: pitchDeg ?? 12, fov: fov ?? 52 };
      return;
    }
    case 'focus':
      moveFocus(Number(rest) - state.focus);
      return;
    case 'next':
      moveFocus(1);
      return;
    case 'prev':
      moveFocus(-1);
      return;
    case 'retry':
      retry(ctx);
      return;
    default:
      return;
  }
}

/** Drain the page's lines from this frame's events. */
export function pageSystem(ctx: GameContext): void {
  for (const event of ctx.events) {
    if (event.tag !== 'conversation-event' || event.val.entity !== PAGE) continue;
    if (event.val.kind === 'status') status(event.val.text, ctx);
  }
}
