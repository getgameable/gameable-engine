import {
  box,
  defineActor,
  KillVolume,
  mesh,
  setYaw,
  sphere,
  Velocity,
  addComponent,
} from 'gameable';
import { outOfBounds } from './shots';

/** A reusable resting ball has a different lifetime from a Projectile. */
export const GolfBall = defineActor('GolfBall', {
  overlaps: true,
  components: { root: sphere([0.18], { body: 'dynamic', mass: 1, ccd: true }) },
  construct(self, ctx) {
    addComponent(ctx.world, self.entity, Velocity);
  },
});
/** Inherit KillVolume geometry, replacing destruction with golf's penalty. */
export const GolfBounds = defineActor('GolfBounds', {
  ...KillVolume.spec,
  onBeginOverlap(_self, other, ctx) {
    outOfBounds(ctx, typeof other === 'number' ? other : other.entity);
  },
});
/** The engine has translating platforms but no rotating blocker. */
export const Windmill = defineActor('GolfWindmill', {
  props: { speed: 65 },
  components: {
    root: box([2.8, 0.5, 0.16], { body: 'kinematic' }),
    mesh: mesh('cube-muted', { scale: [5.6, 1, 0.32] }),
  },
  tick(self, ctx) {
    if (!ctx.started) return;
    const angle = (self.state.angle as number | undefined) ?? 0;
    self.state.angle = angle + (ctx.dt * self.props.speed * Math.PI) / 180;
    setYaw(self.entity, self.state.angle as number);
    self.setRotation(ctx, self.rotation);
  },
});
