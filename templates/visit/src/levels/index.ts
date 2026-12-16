/** Guest actor levels; src/levels.ts separately reads the published character's detail levels. */
import { validateLevel, type LevelFile } from 'gameable';
import '../actors/Visited';
import mainDocument from '../level.json';

export const levels: Record<string, LevelFile> = {
  main: validateLevel(mainDocument),
};
