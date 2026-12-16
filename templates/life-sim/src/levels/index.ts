/**
 * Every level of the game, by name. `main` is `src/level.json`; another level
 * is another file here, listed below, and the game starts on `startLevel`
 * (`src/game.ts`) or on the one `?level=<name>` asks for. A level's `place`
 * names the world it plays in. The sandbox's edit mode lists these and keeps
 * this file in step when a person adds one.
 */
import { validateLevel, type LevelFile } from 'gameable';
import mainDocument from '../level.json';
import cast from '../cast.json';
for (const who of cast.neighbours) {
  const entry = mainDocument.actors.find((actor) => actor.name === who.id);
  if (entry?.props) Object.assign(entry.props, { character: who.character });
}

export const levels: Record<string, LevelFile> = {
  main: validateLevel(mainDocument),
};
