import { runHost } from 'gameable/game-host';
import { VisitInstance, visitInputs } from './instance';

void runHost({
  game: async () => ((await visitInputs()).config.thing ? false : import('./game')),
  instance: VisitInstance,
  seed: 1,
  seedFromQuery: false,
  levelFromQuery: false,
  xr: false, // The visit instance places XR entry in its conversation dock.
  badge: false, // The instance applies the publisher's badge credit.
  canvasStart: false,
  debug: false,
});
