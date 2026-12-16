/**
 * The cast: which entity, which package, which voice folder each person is. Read by the game and the host alike.
 * The entity ids follow the spawn order in `game.ts` (the player first).
 */
import type { Who } from './day/rules';

/** Entity per person: Saskia is the player (1); the rest in the order they load. */
export const ENTITY: Readonly<Record<Who, number>> = {
  saskia: 1,
  betsy: 2,
  meg: 3,
  granny: 4,
  jimmy: 5,
  nigel: 6,
  boss: 7,
};

/** The manifest id of each person's character. */
export const ASSET: Readonly<Record<Who, string>> = {
  saskia: 'char.saskia',
  betsy: 'char.betsy',
  meg: 'char.meg',
  granny: 'char.granny',
  jimmy: 'char.jimmy',
  nigel: 'char.nigel',
  boss: 'char.boss_man',
};

/** The package folders (`<Folder>_claude/` the full copy, `phone/<Folder>/` the phone copy). */
export const FOLDER: Readonly<Record<Who, string>> = {
  saskia: 'Saskia',
  betsy: 'Betsy',
  meg: 'Meg',
  granny: 'Granny',
  jimmy: 'Jimmy',
  nigel: 'Nigel',
  boss: 'Boss_Man',
};

/** Who an entity is. */
export function whoOf(entity: number): Who | null {
  for (const [w, e] of Object.entries(ENTITY)) if (e === entity) return w as Who;
  return null;
}
