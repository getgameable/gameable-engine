/** The engine owns boot and failures; customise GameInstance in ./instance. */
import { runHost } from 'gameable/game-host';
import { ArcadeInstance } from './instance';
import { buildManifest } from './assets';
import './style.css';
void runHost({
  levelFromQuery: false,
  game: () => import('./game'),
  instance: ArcadeInstance,
  manifest: async () => (await buildManifest(matchMedia('(pointer: coarse)').matches)).manifest,
  seed: 0x4a63,
  seedFromQuery: false,
  xr: false,
  debug: false,
  canvasStart: false,
});
