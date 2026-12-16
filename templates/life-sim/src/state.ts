import {
  abilities,
  defineActor,
  inventoryComponent,
  PlayerState,
  playerStateOf,
  actors,
  type ActorHandle,
} from 'gameable';
import { items } from './content';
import { requiredRow } from './requiredRow';
import cast from './cast.json';
export interface LifeState {
  day: number;
  moment: number;
  actions: number;
  ended: boolean;
  revision: number;
  talking: number;
  line: number;
  lastLines: number[];
  closeness: number[];
  kindness: number;
  boldness: number;
  curiosity: number;
  initialMood: number;
  summary: string;
  seatedAt: string;
  notice: string;
}
/** PlayerState retains framework seat identity plus needs and a real inventory bag. */
export const LifePlayerState = defineActor('LifePlayerState', {
  ...PlayerState.spec,
  components: {
    ...PlayerState.spec.components,
    needs: abilities({
      attributes: {
        mood: { base: 50, min: 0, max: 100 },
        energy: { base: 80, min: 0, max: 100 },
        hunger: { base: 60, min: 0, max: 100 },
      },
    }),
    bag: inventoryComponent({ slots: 1, items: [requiredRow(items, 'coin')] }),
  },
});
export function resident(): ActorHandle {
  return playerStateOf(0)!;
}
export function life(): LifeState {
  return actors.named('calendar')!.state.life as LifeState;
}
export function fresh(): LifeState {
  return {
    day: 0,
    moment: 0,
    actions: 0,
    ended: false,
    revision: 1,
    talking: -1,
    line: -1,
    lastLines: cast.neighbours.map(() => -1),
    closeness: cast.neighbours.map(() => 0),
    kindness: 0,
    boldness: 0,
    curiosity: 0,
    initialMood: 50,
    summary: '',
    seatedAt: '',
    notice: '',
  };
}
