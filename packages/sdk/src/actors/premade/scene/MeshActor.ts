import { activeRuntime } from '../../../runtime';
import { mesh, box, scene } from '../../components';
import { defineActor, markPremadeActor } from '../../registry';

/**
 * A prop mesh with optional fixed box collision. Collider dimensions are authored
 * half extents in world metres; the guest manifest exposes no collider geometry.
 * Scale affects the mesh only. Props configure the initial components at spawn.
 *
 * @example
 * spawnActor(ctx, MeshActor, { position: { x: 0, y: 0, z: 0 },
 *   props: { asset: 'crate', collision: 'block', halfExtents: [1, 1, 1] } });
 */
export const MeshActor = defineActor('MeshActor', {
  description: 'A prop mesh with optional fixed box collision.',
  category: 'Scene',

  propsMeta: {
    asset: {
      description: 'Manifest mesh id; empty means no mesh.',
    },
    scale: {
      type: 'vec3',
      description: 'Mesh scale only; collider remains in world metres.',
    },
    tint: {
      type: 'color',
      min: 0,
      max: 1,
      description: 'Mesh RGB material colour.',
    },
    collision: {
      description: 'Optional fixed box collider; authored halfExtents, not manifest geometry.',
      type: 'enum',
      values: ['none', 'block'],
    },
    halfExtents: {
      type: 'vec3',
      description: 'Positive box half sizes [x,y,z], world metres, read at spawn.',
      unit: 'metres',
    },
  },
  events: [],
  components: {
    root: scene(),
    mesh: mesh(''),
    collision: box([0.5, 0.5, 0.5], { collision: 'none' }),
  },
  props: {
    asset: '',
    scale: [1, 1, 1] as [number, number, number],
    tint: [1, 1, 1] as [number, number, number],
    collision: 'none' as 'none' | 'block',
    halfExtents: [0.5, 0.5, 0.5] as [number, number, number],
  },
  configureComponents(props) {
    if (props.halfExtents.some((n) => !Number.isFinite(n) || n <= 0))
      throw new Error('MeshActor halfExtents must be positive and finite');
    return {
      mesh: { asset: props.asset || undefined, scale: props.scale },
      collision: {
        body:
          props.collision === 'block'
            ? { shape: 'box', kind: 'fixed', dims: props.halfExtents }
            : undefined,
        // The mesh is the look; the collider slot is never drawn.
        placeholder: undefined,
      },
    };
  },
  construct(self) {
    const [r, g, b] = self.props.tint;
    activeRuntime().commands.setMaterialParam(self.component('mesh'), 'color', {
      tag: 'color',
      val: { r, g, b, a: 1 },
    });
  },
});

markPremadeActor(MeshActor);
