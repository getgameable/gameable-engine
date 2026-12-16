import type { ActorComponent, ComponentOptions } from '../../components';
import { describeComponent } from '../../componentCatalog';
import { sceneCapture } from '../../../sceneCapture';
import type { SceneCaptureOptions } from '../../../sceneCapture/types';

/**
 * Independent capture camera attached to an actor component. The component entity
 * is its capture handle. Configuration and filters are saved with guest state.
 *
 * @param options Local transform, lens, scheduling and render target dimensions.
 * @example const capture = sceneCaptureComponent({ attach: 'arm', target: { width: 256, height: 256 } });
 */
export function sceneCaptureComponent(
  options: ComponentOptions & SceneCaptureOptions = {},
): ActorComponent {
  const { attach, offset, rotation, scale, ...capture } = options;
  // Fail during declaration, before partially spawning an actor.
  sceneCapture.defaults(capture);
  return {
    kind: 'scene',
    attach,
    offset,
    rotation,
    scale,
    create(self, _ctx, name) {
      sceneCapture.create(self.component(name), capture);
    },
    destroy(self, _ctx, name) {
      sceneCapture.destroy(self.component(name));
    },
  };
}

describeComponent({
  name: 'sceneCaptureComponent',
  description: 'An independent 2D scene capture whose texture can be bound to a mesh.',
  options: {
    attach: { description: 'Parent component name.', type: 'string' },
    fovYDeg: {
      description: 'Vertical perspective field of view.',
      type: 'number',
      min: 0,
      max: 180,
      unit: 'degrees',
    },
    orthoWidth: {
      description: 'Orthographic horizontal width.',
      type: 'number',
      min: 0,
      unit: 'metres',
    },
    source: {
      description: 'Capture texture contents.',
      type: 'enum',
      values: ['finalColor', 'sceneColor', 'depth', 'normal', 'baseColor'],
    },
    everyFrame: { description: 'Render on every frame while read.', type: 'boolean' },
    onMovement: { description: 'Refresh when the capture pose changes.', type: 'boolean' },
    target: { description: 'Texture width and height.', type: 'object' },
  },
});
