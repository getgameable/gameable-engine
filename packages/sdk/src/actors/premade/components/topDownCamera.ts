import { createTopDownCamera } from '../../../view/topDown';
import type { TopDownCameraOptions, TopDownCameraState } from '../../../view/topDown';
import type { ActorComponent } from '../../components';
import type { ActorHandle } from '../../types';
import { describeComponent } from '../../componentCatalog';

const declarations = new WeakSet<ActorComponent>();
const STATE = 'camera:top-down';

/**
 * Pan/rotate/zoom a focus point while this actor is the active camera.
 * Attach to a CameraActor subclass and use activateCamera; omit player.camera.
 * Pose and follow bookkeeping live in actor state and survive snapshot restore.
 *
 * @param options Rig controls and limits.
 * @returns A top-down camera scene component.
 * @example const view = defineActor('MapCamera', { ...CameraActor.spec, components: { root: scene(), view: topDownCamera() } });
 */
export function topDownCamera(options: TopDownCameraOptions = {}): ActorComponent {
  // One scratch rig per declaration; all persistent data belongs to each actor.
  const rig = createTopDownCamera(options);
  const component: ActorComponent = {
    kind: 'scene',
    create(self, _ctx, name) {
      const state = createTopDownCamera(options).state;
      state.focus.x = self.position.x;
      state.focus.y = self.position.y;
      state.focus.z = self.position.z;
      const records = (self.state[STATE] ??= {}) as Record<string, TopDownCameraState>;
      records[name] = state;
    },
    step(self, ctx, name) {
      if (!self.hasTag('scene:active-camera')) return;
      // Restore replaces actor JSON; bind it every step, never retain a stale pose.
      (rig as { state: TopDownCameraState }).state = (
        self.state[STATE] as Record<string, TopDownCameraState>
      )[name];
      rig.update(ctx, ctx.dt);
    },
  };
  declarations.add(component);
  return component;
}

/**
 * Whether an actor supplies its camera through a top-down component.
 *
 * @param actor Camera owner.
 * @returns Whether the ordinary CameraActor transform writer should yield.
 * @example if (hasTopDownCamera(view)) return;
 */
export function hasTopDownCamera(actor: ActorHandle): boolean {
  for (let i = 0; i < actor.class.order.length; i++)
    if (declarations.has(actor.class.spec.components[actor.class.order[i]])) return true;
  return false;
}

describeComponent({
  name: 'topDownCamera',
  description: 'Active camera with fixed tilt, focus pan, rotation and zoom. Omit player.camera.',
  options: {
    pitch: {
      description: 'Tilt below horizon; defaults to 55 degrees.',
      type: 'number',
      unit: 'radians',
      min: 0,
      max: Math.PI / 2,
    },
    distance: {
      description: 'Initial eye-to-focus distance; default 14.',
      type: 'number',
      unit: 'metres',
      min: 0,
    },
    minDistance: {
      description: 'Minimum distance; default 6.',
      type: 'number',
      unit: 'metres',
      min: 0,
    },
    maxDistance: {
      description: 'Maximum distance; default 40.',
      type: 'number',
      unit: 'metres',
      min: 0,
    },
    fovYDeg: {
      description: 'Vertical field of view; default 45.',
      type: 'number',
      unit: 'degrees',
      min: 0,
      max: 180,
    },
    panSpeed: {
      description: 'Pan speed at distance 10; default 10.',
      type: 'number',
      unit: 'metres/second',
      min: 0,
    },
    edgePan: { description: 'Enable pointer edge pan; default false.', type: 'boolean' },
    edgeMarginPx: {
      description: 'Viewport edge band; default 24.',
      type: 'number',
      unit: 'pixels',
      min: 0,
    },
    rotateStep: {
      description: 'Q/E rotation speed; default PI/2.',
      type: 'number',
      unit: 'radians/second',
      min: 0,
    },
    zoomStep: {
      description: 'Distance fraction per wheel line; default 0.1.',
      type: 'number',
      min: 0,
    },
    bounds: { description: 'Focus x/z limits: { min: [x,z], max: [x,z] }.', type: 'object' },
    keys: {
      description: 'Pan and rotation key overrides; defaults to WASD/arrows and Q/E.',
      type: 'object',
    },
  },
});
