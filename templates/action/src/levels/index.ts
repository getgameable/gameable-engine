import { validateLevel, type LevelFile } from 'gameable';
import '../actors/Mode';
import '../actors/Selector';
import '../actors/Soldier';
import mainDocument from '../level.json';

/** Actor layouts; add another level file here when extending the route. */
export const levels: Record<string, LevelFile> = {
  main: validateLevel(mainDocument),
};
