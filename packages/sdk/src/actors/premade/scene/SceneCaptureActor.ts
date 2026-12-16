import { sceneCapture } from '../../../sceneCapture';
import { sceneCaptureComponent } from '../components/sceneCapture';
import { defineActor, markPremadeActor } from '../../registry';

/**
 * Placeable independent capture. Its root entity is the capture handle; the enabled
 * prop pauses rendering while preserving the target. Read camera settings through
 * sceneCapture.get(actor.entity), and bind its texture with sceneCapture.bind.
 *
 * @example
 * const monitor = spawnActor(ctx, SceneCaptureActor, { position: { x: 0, y: 4, z: 0 } });
 * sceneCapture.bind(monitor.entity, screenEntity);
 */
export const SceneCaptureActor = defineActor('SceneCaptureActor', {
  description: 'A placeable independent 2D scene capture.',
  category: 'Scene',
  props: { enabled: true },
  propsMeta: { enabled: { description: 'Enable or pause capture rendering.' } },
  events: [],
  components: { root: sceneCaptureComponent() },
  tick(self) {
    if (sceneCapture.get(self.entity).enabled !== self.props.enabled)
      sceneCapture.configure(self.entity, { enabled: self.props.enabled });
  },
});
markPremadeActor(SceneCaptureActor);
