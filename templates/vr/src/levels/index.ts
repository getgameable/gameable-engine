import { validateLevel, type LevelFile } from 'gameable';
import '../actors/Visited';
import '../actors/Room';
import mainDocument from '../level.json';

/** Authored VR room, with the person's character first.
 * @example loadLevel(ctx, levels.main);
 */
export const levels: Record<string, LevelFile> = { main: validateLevel(mainDocument) };
