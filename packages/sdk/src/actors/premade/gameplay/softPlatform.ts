import { defineActor, markPremadeActor } from '../../registry';
import { box, mesh } from '../../components';
import type { ActorHandle } from '../../types';
import { characterMovementState } from '../components/characterMovementState';
import { activeRuntime } from '../../../runtime';

const worlds = new WeakMap<object, ActorHandle[]>();
/** One-way surface for characterMovement capsules. Pass upward through the underside;
 * downward movement lands on its top. Axis-aligned placement and scale only.
 * Other body/controller types pass through it in either direction. Optional mesh scale
 * affects only the look; the one-way surface keeps its authored dimensions.
 *
 * @example spawnActor(ctx, SoftPlatform, { position: { x: 3, y: 2, z: 0 }, props: { asset: 'platform' } });
 */
export const SoftPlatform = defineActor('SoftPlatform', {
  description: 'One-way top surface for characterMovement; supports per-character drop-through.',
  category: 'Gameplay',
  propsMeta: {
    asset: { description: 'Manifest mesh id; empty means no mesh.' },
    scale: { type: 'vec3', description: 'Mesh scale only; collider remains in world metres.' },
    tint: { type: 'color', min: 0, max: 1, description: 'Mesh RGB material colour.' },
  },
  props: {
    asset: '',
    scale: [4, 0.3, 2] as [number, number, number],
    tint: [1, 1, 1] as [number, number, number],
  },
  components: { root: box([2, 0.15, 1], { collision: 'none' }), mesh: mesh('') },
  configureComponents(props) {
    return { mesh: { asset: props.asset || undefined, scale: props.scale } };
  },

  construct(self, ctx) {
    const [r, g, b] = self.props.tint;
    activeRuntime().commands.setMaterialParam(self.component('mesh'), 'color', {
      tag: 'color',
      val: { r, g, b, a: 1 },
    });

    let list = worlds.get(ctx.world);
    if (!list) {
      list = [];
      worlds.set(ctx.world, list);
    }
    list.push(self);
  },
  endPlay(self, ctx) {
    const list = worlds.get(ctx.world);
    if (list) {
      const i = list.indexOf(self);
      if (i >= 0) list.splice(i, 1);
    }
  },
});
markPremadeActor(SoftPlatform);
/**
 * Borrow the current world's one-way surfaces. Internal query adapter helper.
 *
 * @example const surfaces = softPlatforms();
 */
export function softPlatforms(): readonly ActorHandle[] {
  return worlds.get(activeRuntime().world) ?? empty;
}
const empty: readonly ActorHandle[] = [];
/** Drop through one-way surfaces for a short, per-character interval.
 * Only works while supported by a SoftPlatform; ordinary floors remain solid.
 *
 * @param entity CharacterMovement capsule.
 * @param seconds Ignore interval, default 0.3 seconds.
 * @returns Whether a drop was requested.
 * @example dropThroughPlatform(hero.entity);
 */
export function dropThroughPlatform(entity: number, seconds = 0.3): boolean {
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('Invalid drop interval');
  const s = characterMovementState(entity);
  if (!s || !s.cm.currentFloor.walkableFloor) return false;
  const list = softPlatforms();
  let supported = false;
  for (let i = 0; i < list.length; i++)
    if (list[i].entity === s.cm.currentFloor.hit.entity) supported = true;
  if (!supported) return false;
  s.dropSeconds = seconds;
  s.cm.mode = 'falling';
  s.cm.velocity.y = -1;
  s.cm.currentFloor.walkableFloor = false;
  s.cm.forceNextFloorCheck = true;
  return true;
}
