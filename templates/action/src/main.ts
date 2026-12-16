/** The engine owns boot and failures; customise GameInstance in ./instance. */
import { runHost } from 'gameable/game-host';
import { ActionInstance } from './instance';
import './style.css';

void runHost({
  game: () => import('./game'),
  instance: ActionInstance,
  seed: 0x4a63,
  levelFromQuery: false,
  debug: false,
  canvasStart: false,
});
