import type { ActorComponent, ComponentOptions } from '../../components';
import { describeComponent } from '../../componentCatalog';
import { sceneCaptureComponent } from './sceneCapture';
import type { SceneCaptureOptions } from '../../../sceneCapture/types';

/** Independent six-face capture attached to an actor; bind its handle to a reflection material.
 *
 * @example const capture = sceneCaptureCubeComponent({ captureRotation: true });
 */
export function sceneCaptureCubeComponent(
  options: ComponentOptions & SceneCaptureOptions = {},
): ActorComponent {
  return sceneCaptureComponent({ ...options, kind: 'cube' });
}

describeComponent({
  name: 'sceneCaptureCubeComponent',
  description: 'An independent cube capture for material environment reflections.',
  options: {
    attach: { description: 'Parent component name.', type: 'string' },
    captureRotation: { description: 'Rotate cube faces with the capture owner.', type: 'boolean' },
    target: { description: 'Square texture width and height.', type: 'object' },
    everyFrame: { description: 'Render on every frame while read.', type: 'boolean' },
    onMovement: { description: 'Refresh when the capture pose changes.', type: 'boolean' },
  },
});
