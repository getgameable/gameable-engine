/** Reused loop records. Reset by init, including a fresh guest in direct mode. */
import { playerStateOf, type ActorHandle } from 'gameable';
export const session = {
  started: false,
  loaded: false,
  ended: false,
  zone: 'commons',
  role: '',
  outfit: 'pearl',
  pet: null as ActorHandle | null,
  petAi: null as ActorHandle | null,
  fishing: 'idle',
  bite: 0,
  bar: 0,
  species: '',
  result: '',
  jobReady: 0,
  nextCare: 0,
  nextFollow: 0,
  nextVisit: 0,
  visit: 0,
  pending: null as string | null,
  dirty: true,
};
export function bag(): ActorHandle {
  return playerStateOf(0)!;
}
export function resetSession(): void {
  session.started = session.loaded = session.ended = false;
  session.zone = 'commons';
  session.role = '';
  session.outfit = 'pearl';
  session.pet = session.petAi = null;
  session.fishing = 'idle';
  session.species = session.result = '';
  session.pending = null;
  session.bite = session.bar = session.jobReady = session.nextCare = 0;
  session.nextFollow = session.nextVisit = session.visit = 0;
  session.dirty = true;
}
