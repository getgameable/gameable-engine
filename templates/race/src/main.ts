/** One menu, repeatable disposable sessions; the engine owns boot and recovery. */
import { runSessions } from 'gameable/game-host';
import { raceSession } from './instance';

void runSessions({ menu: raceSession });
