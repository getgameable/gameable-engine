import { describeComponent } from '../../../componentCatalog';
import type { ActorHandle } from '../../../types';
import type { ActorComponent } from '../../../components';

/**
 * Rotate the root about its local axes each authority step. Rates are degrees/second.
 *
 * @param source Static degrees-per-second rates or an allocation-free per-actor selector.
 * @example const spin = rotatingMovement({ degreesPerSecond: [0, 90, 0] });
 * @returns The reusable rotation component.
 */
export function rotatingMovement(
  source:
    | { degreesPerSecond: readonly [number, number, number] }
    | ((actor: ActorHandle) => { degreesPerSecond: readonly [number, number, number] }),
): ActorComponent {
  const fixed = typeof source === 'function' ? null : [...source.degreesPerSecond];
  if (fixed?.some((v) => !Number.isFinite(v))) throw new Error('Invalid rotation rate');
  const out = { x: 0, y: 0, z: 0, w: 1 };
  return {
    kind: 'scene',
    step(self, ctx) {
      const rate = typeof source === 'function' ? source(self).degreesPerSecond : fixed;
      if (!rate) return;
      const x = (rate[0] * ctx.dt * Math.PI) / 360,
        y = (rate[1] * ctx.dt * Math.PI) / 360,
        z = (rate[2] * ctx.dt * Math.PI) / 360;
      const sx = Math.sin(x),
        cx = Math.cos(x),
        sy = Math.sin(y),
        cy = Math.cos(y),
        sz = Math.sin(z),
        cz = Math.cos(z);
      const bx = sx * cy * cz + cx * sy * sz,
        by = cx * sy * cz - sx * cy * sz;
      const bz = cx * cy * sz + sx * sy * cz,
        bw = cx * cy * cz - sx * sy * sz;
      const a = self.rotation;
      out.x = a.w * bx + a.x * bw + a.y * bz - a.z * by;
      out.y = a.w * by - a.x * bz + a.y * bw + a.z * bx;
      out.z = a.w * bz + a.x * by - a.y * bx + a.z * bw;
      out.w = a.w * bw - a.x * bx - a.y * by - a.z * bz;
      self.setRotation(ctx, out);
    },
  };
}

describeComponent({
  name: 'rotatingMovement',
  description: 'Rotate the root about local axes each authority step.',

  options: {
    degreesPerSecond: {
      description: 'Local angular rates about x, y and z.',
      type: 'vec3',
      unit: 'degrees/second',
    },
  },
});
