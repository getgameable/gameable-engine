/** Register derived actors before validating the level. */
import { validateLevel, type LevelFile } from 'gameable';
import '../actors/Survivor';
import '../actors/InteriorWall';
import '../actors/Supplies';
import '../actors/Stalker';
import mainDocument from '../level.json';
export const levels: Record<string, LevelFile> = { main: validateLevel(mainDocument) };
