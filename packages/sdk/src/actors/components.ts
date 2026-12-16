import type { CollisionSetup } from '../collision/channels';
import type { ProfileName } from '../collision/profiles';
import type { PropMeta } from './metadata';
import { describeComponent } from './componentCatalog';
import type { GameContext } from '../defineGame';
import type { ActorHandle } from './types';
import type { CollisionLayers, Quat } from '../types';
const transformMeta: Record<string, PropMeta> = {
  attach: {
    description: 'Parent component name; non-root components default to root.',
    type: 'string',
  },
  offset: {
    description: 'Local translation in parent space.',
    type: 'vec3',
    unit: 'metres',
  },
  rotation: {
    description: 'Local quaternion; defaults to identity.',
    type: 'object',
  },
  scale: {
    description: 'Local per-axis scale; defaults to one.',
    type: 'vec3',
  },
};
const shapeMeta: Record<string, PropMeta> = {
  ...transformMeta,
  collision: {
    description: 'Collision response; defaults to block.',
    type: 'enum',
    values: ['overlap', 'block', 'none'],
  },
  body: {
    description: 'Blocking body motion; defaults to static.',
    type: 'enum',
    values: ['static', 'kinematic', 'dynamic'],
  },
  dimensions: {
    description: 'Spawn-time actor prop names supplying shape dimensions.',
    type: 'array',
  },
  mass: {
    description: 'Dynamic body mass.',
    type: 'number',
    min: 0,
    unit: 'kilograms',
  },
  layer: {
    description: 'Physics collision layer mask.',
    type: 'object',
  },
  ccd: { description: 'Continuous collision detection.', type: 'boolean' },
  reportHits: {
    description: 'Request blocking contact callbacks.',
    type: 'boolean',
  },
};
/**
 * Local transform shared by actor components and actor attachments.
 *
 * @example const local: AttachmentOptions = { offset: [0, 1, 0] };
 */
export interface AttachmentOptions {
  /** Translation in the parent's space. */
  offset?: readonly [number, number, number];
  /** Local quaternion, default identity. */
  rotation?: Quat;
  /** Local per-axis scale, default one. */
  scale?: readonly [number, number, number];
}
/**
 * Options common to scene components.
 *
 * @example const options: ComponentOptions = { attach: 'root' };
 */
export interface ComponentOptions extends AttachmentOptions {
  /** Parent component name; defaults to root for non-root components. */
  attach?: string;
}
/**
 * Collision and rigid body settings.
 *
 * @example const options: ShapeOptions = { collision: 'block', body: 'dynamic' };
 */
export interface ShapeOptions extends ComponentOptions {
  /** Collision response; defaults to block. */
  collision?: 'overlap' | 'block' | 'none' | ProfileName | CollisionSetup;
  /** Blocking body motion; defaults to static. */
  body?: 'static' | 'kinematic' | 'dynamic';
  /** Spawn-time prop names supplying dimensions: ['halfExtents'] or ['radius', 'halfHeight']. */
  dimensions?: readonly string[];
  /** Dynamic mass in kilograms. */
  mass?: number;
  /** Physics collision layer. */
  layer?: CollisionLayers;
  /** Raw physics mask; cannot accompany a named/custom collision policy. */
  mask?: CollisionLayers;
  /** Request blocking contact callbacks. */
  reportHits?: boolean;
  /** Continuous collision detection for fast dynamic bodies. */
  ccd?: boolean;
  /**
   * `mesh()` only: give the mesh a body fitted to its own model, built by the page
   * from the model's geometry and scale once it loads: `'box'` its bounds,
   * `'convex-hull'` its hull, `'mesh'` its triangles (static only).
   */
  fit?: 'box' | 'convex-hull' | 'mesh';
}
/**
 * Declarative scene or primitive component.
 *
 * @example const component: ActorComponent = scene();
 */
export interface ActorComponent extends ShapeOptions {
  /** Initialize JSON-safe component state during authority spawn. */
  create?(self: ActorHandle, ctx: GameContext, name: string): void;
  /** Advance on each authority fixed step, before the actor tick. */
  step?(self: ActorHandle, ctx: GameContext, name: string): void;
  /** Release component bookkeeping on authority destruction, before entities are despawned. */
  destroy?(self: ActorHandle, ctx: GameContext, name: string): void;
  /** Component family. */
  kind: 'scene' | 'box' | 'sphere' | 'capsule' | 'mesh' | 'character';
  /** Primitive dimensions in metres. */
  dims?: readonly number[];
  /** Manifest asset id for a mesh. */
  asset?: string;
}
/**
 * A transform without rendering or collision.
 *
 * @param opts Local transform or spawn options.
 * @returns The component declaration.
 * @example
 * ```ts
 * import { scene } from 'gameable';
 * const root = scene();
 * ```
 */
export function scene(opts: ComponentOptions = {}): ActorComponent {
  return { ...opts, kind: 'scene' };
}

describeComponent({
  name: 'scene',
  description: 'Transform without rendering or collision.',

  options: { ...transformMeta },
});

/**
 * A box specified by half extents.
 *
 * @param halfExtents Half size along each axis, in metres.
 * @param opts Local transform or spawn options.
 * @returns The component declaration.
 * @example
 * ```ts
 * import { box } from 'gameable';
 * const root = box([1, 1, 1], { collision: 'block' });
 * ```
 */
export function box(
  halfExtents: readonly [number, number, number],
  opts: ShapeOptions = {},
): ActorComponent {
  return { ...opts, kind: 'box', dims: halfExtents };
}

describeComponent({
  name: 'box',
  description: 'Box collision specified by half extents.',

  options: {
    ...shapeMeta,
    halfExtents: {
      description: 'Half sizes along each axis.',
      type: 'vec3',
      unit: 'metres',
    },
  },
});

/**
 * A sphere specified by radius.
 *
 * @param dims Shape dimensions in metres.
 * @param opts Local transform or spawn options.
 * @returns The component declaration.
 * @example
 * ```ts
 * import { sphere } from 'gameable';
 * const root = sphere([1], { collision: 'overlap' });
 * ```
 */
export function sphere(dims: readonly [number], opts: ShapeOptions = {}): ActorComponent {
  return { ...opts, kind: 'sphere', dims };
}

describeComponent({
  name: 'sphere',
  description: 'Sphere collision specified by radius.',

  options: {
    ...shapeMeta,
    dims: {
      description: 'One-element radius tuple.',
      type: 'array',
      unit: 'metres',
    },
  },
});

/**
 * A vertical capsule specified by radius and half height of its straight section.
 *
 * @param dims Shape dimensions in metres.
 * @param opts Local transform or spawn options.
 * @returns The component declaration.
 * @example
 * ```ts
 * import { capsule } from 'gameable';
 * const root = capsule([0.5, 1]);
 * ```
 */
export function capsule(dims: readonly [number, number], opts: ShapeOptions = {}): ActorComponent {
  return { ...opts, kind: 'capsule', dims };
}

describeComponent({
  name: 'capsule',
  description: 'Vertical capsule collision.',

  options: {
    ...shapeMeta,
    dims: {
      description: 'Radius and straight-section half height tuple.',
      type: 'array',
      unit: 'metres',
    },
  },
});

/**
 * A renderable addressed by its manifest id.
 *
 * @param assetName Manifest asset id.
 * @param opts Local transform or spawn options.
 * @returns The mesh component declaration.
 * @example
 * ```ts
 * import { mesh } from 'gameable';
 * const look = mesh('crate');
 * const house = mesh('thing.house', { fit: 'box' }); // collides as drawn
 * ```
 */
export function mesh(assetName: string, opts: ShapeOptions = {}): ActorComponent {
  return { ...opts, kind: 'mesh', asset: assetName };
}

describeComponent({
  name: 'mesh',
  description: 'Renderable addressed by manifest asset id.',

  options: {
    ...transformMeta,
    assetName: {
      description: 'Manifest mesh id.',
      type: 'string',
    },
    fit: {
      description: 'Body fitted to the model: box bounds, convex-hull or static mesh triangles.',
      type: 'enum',
      values: ['box', 'convex-hull', 'mesh'],
    },
  },
});

/**
 * A character controller with the SDK's default capsule dimensions.
 *
 * @param opts Local transform or spawn options.
 * @returns The component declaration.
 * @example
 * ```ts
 * import { characterBody } from 'gameable';
 * const root = characterBody();
 * ```
 */
export function characterBody(opts: ShapeOptions = {}): ActorComponent {
  return { ...opts, kind: 'character', dims: [0.5, 0.5] };
}

describeComponent({
  name: 'characterBody',
  description: 'Character controller with default capsule dimensions.',

  options: { ...transformMeta },
});
