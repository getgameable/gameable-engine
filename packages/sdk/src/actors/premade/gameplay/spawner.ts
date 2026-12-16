import { defineActor, actorClass, markPremadeActor } from '../../registry';
import { scene } from '../../components';
import { actors } from '../../query';
import { spawnActor } from '../../spawn';
import { createWaves, type Waves } from '../../../gameplay/waves';
import { activeRuntime } from '../../../runtime';
import type { ActorHandle } from '../../types';

/**
 * Wave spawner level data. Points selects TargetPoint actors by tag; an empty tag uses the spawner transform.
 *
 * @example const props: Partial<SpawnerProps> = {actorClass: 'Enemy', waves: [{count: 3,every: 1}],maxAlive: 2};
 */
export interface SpawnerProps {
  actorClass: string;
  points: string;
  waves: { count: number; every: number; delay?: number }[];
  maxAlive: number;
  autoStart: boolean;
}
const worlds = new WeakMap<object, Map<number, Waves>>();
/**
 * Borrow a spawner's waves controller, for manual start/stop and progress queries.
 *
 * @param self Actor instance.
 * @example spawnerWaves(spawner).start(ctx);
 * @returns The waves controller for this instance.
 */
export function spawnerWaves(self: ActorHandle): Waves {
  const waves = worlds.get(activeRuntime().world)?.get(self.entity);
  if (!waves) throw new Error('Spawner is not initialized in this guest');
  return waves;
}
/**
 * Spawn registered actor classes in gameplay waves; destruction counts as a kill on the next fixed step.
 *
 * @example spawnActor(ctx, Spawner, {position: {x: 0,y: 0,z: 0},props: {actorClass: 'Enemy'}});
 */
export const Spawner = defineActor<SpawnerProps>('Spawner', {
  description:
    'Spawn registered actor classes in gameplay waves; destruction counts as a kill on the next fixed step.',
  category: 'Gameplay',

  propsMeta: {
    actorClass: {
      description: 'Registered class name to spawn; must be supplied.',
    },
    points: {
      description: 'TargetPoint tag; empty or no matches uses this actor pose.',
    },
    waves: {
      description: 'Wave counts, spawn interval and optional pre-wave delay in seconds.',
      type: 'array',
      items: {
        description: 'One spawn wave.',
        type: 'object',
        fields: {
          count: {
            description: 'Number of actors to spawn.',
            type: 'number',
            min: 0,
            unit: 'actors',
          },
          every: {
            description: 'Interval between spawns.',
            type: 'number',
            min: 0,
            unit: 'seconds',
          },
          delay: {
            description: 'Pre-wave delay; defaults to zero.',
            type: 'number',
            min: 0,
            unit: 'seconds',
            optional: true,
          },
        },
      },
    },
    maxAlive: {
      description: 'Maximum living wave children at once.',
      min: 0,
    },
    autoStart: {
      description: 'Start waves at beginPlay.',
    },
  },
  events: [],
  components: { root: scene() },
  props: {
    actorClass: '',
    points: '',
    waves: [{ count: 1, every: 1 }],
    maxAlive: 8,
    autoStart: true,
  },
  construct(self) {
    initialize(self);
  },
  saveState(self) {
    self.state.waves = spawnerWaves(self).snapshot();
  },
  restoreState(self) {
    initialize(self);
    spawnerWaves(self).restore(self.state.waves);
  },
  beginPlay(self, ctx) {
    if (self.props.autoStart) spawnerWaves(self).start(ctx);
  },
  tick(self, ctx) {
    const waves = spawnerWaves(self),
      children = self.state.children as number[];
    for (let i = 0; i < children.length; i++)
      if (children[i] && actors.of(children[i])?.name !== (self.state.childNames as string[])[i]) {
        waves.killed(children[i]);
        children[i] = 0;
      }
    waves.step(ctx);
  },
  endPlay(self) {
    spawnerWaves(self).stop();
    worlds.get(activeRuntime().world)?.delete(self.entity);
  },
});

/**
 * Rebuild waves from JSON props; called on spawn and restore, never in a fixed-step loop.
 *
 * @param self Spawner instance.
 */
function initialize(self: ActorHandle<SpawnerProps>): void {
  let map = worlds.get(activeRuntime().world);
  if (!map) {
    map = new Map();
    worlds.set(activeRuntime().world, map);
  }
  const root = self.entity;
  let capacity = 0;
  for (const wave of self.props.waves) capacity = Math.max(capacity, wave.count);
  if (!self.state.children) self.state.children = new Array<number>(capacity).fill(0);
  if (!self.state.childNames) self.state.childNames = new Array<string>(capacity).fill('');
  if (!self.state.sequence) self.state.sequence = 0;
  if (self.props.points) actors.withTag(self.props.points);
  const waves = createWaves({
    waves: self.props.waves,
    maxAlive: self.props.maxAlive,
    onSpawn(c, _wave, index) {
      const owner = actors.of(root) as ActorHandle<SpawnerProps> | null;
      if (!owner) return 0;
      const cls = actorClass(owner.props.actorClass);
      if (!cls) throw new Error(`Unknown spawner actor class: ${owner.props.actorClass}`);
      const candidates = owner.props.points ? actors.withTag(owner.props.points) : null;
      let point = owner;
      if (candidates) {
        let count = 0;
        for (let i = 0; i < candidates.length; i++)
          if (candidates[i].class.name === 'TargetPoint') count++;
        if (count > 0) {
          let chosen = index % count;
          for (let i = 0; i < candidates.length; i++)
            if (candidates[i].class.name === 'TargetPoint' && chosen-- === 0) {
              point = candidates[i] as ActorHandle<SpawnerProps>;
              break;
            }
        }
      }
      const child = spawnActor(c, cls, {
        position: point.position,
        rotation: point.rotation,
        owner,
        name: `spawner:${String(root)}:${String((owner.state.sequence = (owner.state.sequence as number) + 1))}`,
      });
      const children = owner.state.children as number[];
      for (let i = 0; i < children.length; i++)
        if (children[i] === 0) {
          children[i] = child.entity;
          (owner.state.childNames as string[])[i] = child.name;
          break;
        }
      return child.entity;
    },
  });
  map.set(root, waves);
}

markPremadeActor(Spawner);
