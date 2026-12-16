import { sceneCapture } from '../../../sceneCapture';
import { sceneCaptureCubeComponent } from '../components/sceneCaptureCube';
import { defineActor, markPremadeActor } from '../../registry';

/**
 * Placeable independent cube capture. Its root entity is the capture handle; the enabled
 * prop pauses rendering while preserving the target. Read camera settings through
 * sceneCapture.get(actor.entity), and bind its texture with sceneCapture.bind.
 *
 * @example
 * const monitor = spawnActor(ctx, SceneCaptureCubeActor, { position: { x: 0, y: 4, z: 0 } });
 * sceneCapture.bind(monitor.entity, screenEntity);
 */
export const SceneCaptureCubeActor = defineActor('SceneCaptureCubeActor', {
  description: 'A placeable independent cube scene capture.',
  category: 'Scene',
  props: { enabled: true },
  propsMeta: { enabled: { description: 'Enable or pause capture rendering.' } },
  events: [],
  components: { root: sceneCaptureCubeComponent() },
  tick(self) {
    if (sceneCapture.get(self.entity).enabled !== self.props.enabled)
      sceneCapture.configure(self.entity, { enabled: self.props.enabled });
  },
});
markPremadeActor(SceneCaptureCubeActor);
