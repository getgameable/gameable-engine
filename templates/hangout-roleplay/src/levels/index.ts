/** Registered classes and authored town placements. */
import { validateLevel, type LevelFile } from 'gameable';
import '../actors/Visited';
import '../resident';
import '../stations';
import document from '../level.json';
import visitors from '../visitors.json';
import labels from '../labels.json';
import scenery from '../scenery.json';
export const levels: Record<string, LevelFile> = {
  main: validateLevel({
    ...document,
    actors: [...document.actors, ...visitors.actors, ...labels.actors, ...scenery.actors],
  }),
};
