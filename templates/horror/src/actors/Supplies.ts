import { defineActor, PickupActor, type PickupProps } from 'gameable';
import { survival } from '../state';
/** One collectible item; the premade pickup owns radius, one-shot collection and visibility. */
export const Supply = defineActor<PickupProps & { kind: string }>('Supply', {
  ...PickupActor.spec,
  props: {
    ...PickupActor.spec.props,
    give: 'custom' as const,
    kind: 'key',
    spin: 30,
    bob: 0,
    respawnSeconds: 0,
    asset: 'sphere-mint',
  },
  tick(self, ctx) {
    if (ctx.started && !survival.outcome) PickupActor.spec.tick?.(self, ctx);
  },
  onBeginOverlap(self, other, ctx) {
    if (ctx.started && !survival.outcome) PickupActor.spec.onBeginOverlap?.(self, other, ctx);
  },
  onPickedUp(self, _who, ctx) {
    if (survival.outcome || !ctx.started) return;
    if (self.props.kind === 'battery') survival.battery = Math.min(100, survival.battery + 40);
    else survival.items++;
    ctx.audio.play('sfx.pickup');
  },
});
