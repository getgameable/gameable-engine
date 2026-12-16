/** Small game-specific hooks on premade pickups, interaction, and character bodies. */
import {
  actors,
  characterBody,
  defineActor,
  Interactable,
  PickupActor,
  senses,
  type ActorHandle,
  type PickupProps,
} from 'gameable';
import { Cargo, addItem } from './cargo';
import { threats } from './content';
import { run } from './state';

export const Salvager = defineActor('Salvager', {
  components: { ...Cargo.spec.components, root: characterBody() },
  props: { character: '' },
  configureComponents(props) {
    return { root: { character: props.character } };
  },
  construct(self) {
    self.state.dead = false;
  },
});
const threat = threats.get('listener')!;
export const Listener = defineActor('Listener', {
  components: {
    root: characterBody(),
    ears: senses({
      sightRadius: threat.sight,
      peripheralAngle: 90,
      hearingThreshold: threat.hearing,
      losHearingThreshold: threat.hearing,
      interval: 0,
      onlySensePlayers: false,
      onSeePawn(_self, pawn) {
        if (actors.of(pawn)?.state.dead) return;
        if (run.phase === 'expedition' && !run.result && !run.hidden) run.target = pawn;
      },
      onHearNoise(_self, _who, location, _loudness, ctx) {
        if (run.phase !== 'expedition' || run.hidden || run.result) return;
        run.heard++;
        run.investigating = true;
        const marker = actors.named('noise');
        if (marker) marker.setPosition(ctx, location);
      },
    }),
  },
  props: { character: '' },
  configureComponents(props) {
    return { root: { character: props.character } };
  },
});
export const Salvage = defineActor<PickupProps & { item: string }>('Salvage', {
  ...PickupActor.spec,
  props: { ...PickupActor.spec.props!, give: 'custom' as const, item: 'relay' },
  tick(self, ctx) {
    if (run.phase === 'expedition' && !run.result) PickupActor.spec.tick?.(self, ctx);
  },
  onBeginOverlap(self, other, ctx) {
    if (run.phase === 'expedition' && !run.result)
      PickupActor.spec.onBeginOverlap?.(self, other, ctx);
  },
  onPickedUp(self) {
    if (run.phase !== 'expedition' || run.result) return;
    const bag = actors.named('cargo');
    if (bag) addItem(bag, self.props.item);
  },
});
export const Locker = defineActor('Locker', {
  ...Interactable.spec,
  props: { ...Interactable.spec.props!, prompt: 'E: hide / leave locker', facingDegrees: 180 },
  onInteract() {
    if (run.phase !== 'expedition' || run.result) return;
    run.hidden = !run.hidden;
    if (run.hidden) {
      run.target = 0;
      run.investigating = false;
    }
  },
});
export function dead(actor: ActorHandle): boolean {
  return actor.state.dead === true;
}
