import { activeRuntime } from '../../../runtime';
import { scene } from '../../components';
import { defineActor, markPremadeActor } from '../../registry';
import type { SpotLightCmd } from '../../../lightTypes';

/**
 * Rendered spotlight. Local forward is -Z; cameraAttached follows the active view.
 * Toggle enabled or change props; settings are sent only when changed.
 *
 * @example spawnActor(ctx, SpotLight, { position: { x: 0, y: 0, z: 0 }, props: { cameraAttached: true } });
 */
export const SpotLight = defineActor('SpotLight', {
  description: 'Entity-owned spotlight with optional active-camera attachment.',
  category: 'Scene',
  props: {
    color: [1, 1, 1],
    intensity: 20,
    radius: 12,
    angle: 30,
    penumbra: 0.4,
    cameraAttached: false,
    enabled: true,
  },
  propsMeta: {
    color: { type: 'color', description: 'RGB light colour.', min: 0, max: 1 },
    intensity: { description: 'Light intensity.', min: 0 },
    radius: { description: 'Light range.', min: 0, unit: 'metres' },
    angle: { description: 'Cone half angle.', min: 0, max: 90, unit: 'degrees' },
    penumbra: { description: 'Edge softness.', min: 0, max: 1 },
    cameraAttached: { description: 'Attach beam to the active camera view.' },
    enabled: { description: 'Whether the light illuminates.' },
  },
  events: [],
  components: { root: scene() },
  construct(self) {
    self.state.light = {
      entity: self.entity,
      color: { x: -1, y: -1, z: -1 },
      intensity: -1,
      radius: -1,
      angle: -1,
      penumbra: -1,
      cameraAttached: false,
      enabled: false,
    } satisfies SpotLightCmd;
  },
  tick(self) {
    const p = self.props,
      s = self.state.light as SpotLightCmd;
    if (
      s.color.x === p.color[0] &&
      s.color.y === p.color[1] &&
      s.color.z === p.color[2] &&
      s.intensity === p.intensity &&
      s.radius === p.radius &&
      s.angle === p.angle &&
      s.penumbra === p.penumbra &&
      s.cameraAttached === p.cameraAttached &&
      s.enabled === p.enabled
    )
      return;
    s.color.x = p.color[0];
    s.color.y = p.color[1];
    s.color.z = p.color[2];
    s.intensity = p.intensity;
    s.radius = p.radius;
    s.angle = p.angle;
    s.penumbra = p.penumbra;
    s.cameraAttached = p.cameraAttached;
    s.enabled = p.enabled;
    activeRuntime().commands.setSpotLight(s);
  },
});
markPremadeActor(SpotLight);
