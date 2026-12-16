/** Compose existing actors; the template owns only the star reward and course look. */
import {
  box,
  mesh,
  defineActor,
  MovingPlatform,
  JumpPad,
  PickupActor,
  rotatingMovement,
  activeRuntime,
} from 'gameable';
import { course } from '../course';

export const Spinner = defineActor('Spinner', {
  components: {
    root: box([2.5, 0.25, 0.8], { body: 'kinematic' }),
    look: mesh('cube-muted', { scale: [5, 0.5, 1.6] }),
    rotation: rotatingMovement({ degreesPerSecond: [0, 35, 0] }),
  },
});

/** Premade path motion and rider carry with a mesh fitted to its collider. */
export const Ferry = defineActor('Ferry', {
  ...MovingPlatform.spec,
  components: {
    ...MovingPlatform.spec.components,
    look: mesh('cube-mint', { scale: [2, 0.5, 2] }),
  },
});

/** Premade pad launch with a visible surface matching its sensor. */
export const LaunchPad = defineActor('LaunchPad', {
  ...JumpPad.spec,
  components: {
    ...JumpPad.spec.components,
    look: mesh('cube-mint', { scale: [2, 1, 2] }),
  },
});

export const Star = defineActor('Star', {
  ...PickupActor.spec,
  props: {
    ...PickupActor.spec.props,
    give: 'custom',
    bob: 0,
    spin: 100,
    respawnSeconds: 0,
    asset: 'sphere-mint',
  },
  construct(self, ctx) {
    PickupActor.spec.construct?.(self, ctx);
    activeRuntime().commands.setMaterialParam(self.entity, 'color', {
      tag: 'color',
      val: { r: 116 / 255, g: 236 / 255, b: 198 / 255, a: 1 },
    });
  },
  onPickedUp(_self, _who, ctx) {
    if (ctx.started && !course.finished) course.stars++;
  },
});
