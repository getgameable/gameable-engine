/** The engine's preallocated trigger watcher grants one boost per pad entry. */
import { actors, createTriggers } from 'gameable';
import { rules } from './content';
import { boost, cars, race, run } from './state';

export const pads = createTriggers({
  capacity: 1,
  watchCapacity: 6,
  onEnter(_ctx, _volume, entity) {
    if (run.phase !== 'racing') return;
    for (let i = 0; i < cars.length; i++) {
      if (cars[i].entity !== entity || race.progress(i + 1)?.status === 'finished') continue;
      boost[i] = Math.max(boost[i], rules.padBoost);
      return;
    }
  },
});

export function resetPads(): void {
  const pad = actors.named('boost-pad');
  if (!pad) throw new Error('Missing boost-pad level marker');
  const half = (pad.props as { halfExtents: number[] }).halfExtents,
    p = pad.position;
  pads.reset();
  pads.addBox(
    p.x - half[0],
    p.y - half[1],
    p.z - half[2],
    p.x + half[0],
    p.y + half[1],
    p.z + half[2],
  );
  for (let i = 0; i < cars.length; i++) pads.watch(cars[i].entity);
}
