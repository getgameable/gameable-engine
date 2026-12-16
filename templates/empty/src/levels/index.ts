/**
 * Every level of the game, by name. `main` is `src/level.json`; another level
 * is another file here, listed below, and the game starts on `startLevel`
 * (`src/game.ts`) or on the one `?level=<name>` asks for. A level's `place`
 * names the world it plays in, or is null for an empty scene. The sandbox's edit mode lists these and keeps
 * this file in step when a person adds one.
 */
import { validateLevel, type LevelFile } from 'gameable';
import mainDocument from '../level.json';

export const levels: Record<string, LevelFile> = {
  main: validateLevel(mainDocument),
};
