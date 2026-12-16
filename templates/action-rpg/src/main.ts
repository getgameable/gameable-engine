/** The engine owns boot and failures; customise GameInstance in ./instance. */
import { runHost } from 'gameable/game-host';
import { ActionRpgInstance } from './instance';

void runHost({
  game: () => import('./game'),
  instance: ActionRpgInstance,
  seed: 0x4a63,
  levelFromQuery: false,
  canvasStart: false,
  debug: false,
});
