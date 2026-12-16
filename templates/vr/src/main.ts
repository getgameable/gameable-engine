/** The engine owns boot and failures; customise GameInstance in ./instance. */
import { runHost } from 'gameable/game-host';
import { VrInstance } from './instance';

void runHost({
  game: () => import('./game'),
  instance: VrInstance,
  canvas: document.querySelector('canvas')!,
  seed: 1,
  seedFromQuery: false,
  levelFromQuery: false,
  canvasStart: false,
  badge: false,
  debug: false,
  xr: false,
});
