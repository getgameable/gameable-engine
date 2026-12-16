/** Named levels, validated after registering the game's own actors. */
import { validateLevel, type LevelFile } from 'gameable';
import '../actors/ArenaEnemy';
import '../actors/Medkit';
import mainDocument from '../level.json';

export const levels: Record<string, LevelFile> = {
  main: validateLevel(mainDocument),
};
