/** Prediction reuses the authority module's course colliders. */
import { FLOORS } from './course';
import { movers } from './modules';
export const Floors = movers.spawns.slice(0, FLOORS.length).map((spawn) => spawn.prefab);
export const Movers = movers.spawns.slice(FLOORS.length).map((spawn) => spawn.prefab);
