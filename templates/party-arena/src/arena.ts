import {
  defineActor,
  box,
  activeRuntime,
  KillVolume,
  Interactable,
  interactable,
  characterBody,
  scene,
  abilities,
  grantAbility,
  defineAbility,
  spawnActor,
  type ActorHandle,
  type GameContext,
} from 'gameable';
import { eliminate } from './roster';
import { roundState, goals, goalKeys, collapse } from './content';
import { lightGoal } from './rules';
export const Tile = defineActor('PartyTile', {
  components: { root: box([1, 0.2, 1]) },
  props: { ring: 0 },
  construct(self) {
    paint(self);
  },
});
function paint(self: ActorHandle): void {
  activeRuntime().commands.setMaterialParam(self.entity, 'color', {
    tag: 'color',
    val: { r: 0.455, g: 0.925, b: 0.776, a: 1 },
  });
}
export const SkillOwner = defineActor('PartySkills', {
  components: { root: scene(), skills: abilities({ attributes: { energy: { base: 1 } } }) },
  construct(self) {
    grantAbility(self, 'party.shove');
  },
});
export const Competitor = defineActor('PartyCompetitor', {
  components: { root: characterBody(), skills: abilities({ attributes: { energy: { base: 1 } } }) },
  props: { character: 'char.guide' },
  overlaps: true,
  configureComponents(props) {
    return { root: { character: props.character } };
  },
  construct(self) {
    grantAbility(self, 'party.shove');
  },
  endPlay(self) {
    if (roundState.phase === 'round') eliminate(self.entity);
  },
});
export const Fall = defineActor('PartyFall', {
  ...KillVolume.spec,
  onBeginOverlap(self, other, ctx) {
    if (roundState.phase === 'round') eliminate(typeof other === 'number' ? other : other.entity);
    KillVolume.spec.onBeginOverlap?.(self, other, ctx);
  },
});
export const Lantern = defineActor('PartyLantern', {
  components: { root: box([0.3, 0.6, 0.3], { collision: 'none' }), interaction: interactable() },
  props: {
    ...Interactable.spec.props!,
    key: 0,
    prompt: 'E: light lantern',
    facingDegrees: 180,
  },
  construct(self) {
    paint(self);
  },
  onInteract(self, who, ctx) {
    lightGoal(ctx, who, self.props.key);
  },
});
export const tiles: ActorHandle<{ ring: number }>[] = [];
export const lanterns: ActorHandle<NonNullable<typeof Lantern.spec.props>>[] = [];
const position = { x: 0, y: 7.8, z: 0 };
export function registerAbilities(): void {
  defineAbility({ id: 'party.shove', cooldown: 2, cost: { attribute: 'energy', amount: 0 } });
}
export function makeArena(ctx: GameContext): void {
  tiles.length = 0;
  lanterns.length = 0;
  for (let x = -2; x <= 2; x++)
    for (let z = -2; z <= 2; z++) {
      tiles.push(
        spawnActor(ctx, Tile, {
          position: { x: x * 2, y: 7.8, z: z * 2 },
          props: {
            ring: Math.max(Math.abs(x), Math.abs(z)),
          },
        }),
      );
    }
  for (let i = 0; i < goalKeys.length; i++) {
    const goal = goals.get(goalKeys[i])!;
    lanterns.push(spawnActor(ctx, Lantern, { position: goal, props: { key: i } }));
  }
}
export function resetArena(ctx: GameContext): void {
  for (let i = 0; i < tiles.length; i++) {
    const tile = tiles[i];
    position.x = tile.position.x;
    position.z = tile.position.z;
    position.y = 7.8;
    tile.setPosition(ctx, position);
  }
  for (let i = 0; i < lanterns.length; i++) {
    lanterns[i].props.enabled = roundState.kind === 'hidden';
  }
}
export function shrink(ctx: GameContext): void {
  if (roundState.kind !== 'knock') return;
  const outer = collapse.get('outer')!,
    inner = collapse.get('inner')!;
  for (let i = 0; i < tiles.length; i++) {
    const tile = tiles[i],
      ring = tile.props.ring;
    if (tile.position.y < 0 || ring === 0) continue;
    if (roundState.elapsed >= (ring === outer.ring ? outer.at : inner.at)) {
      position.x = tile.position.x;
      position.z = tile.position.z;
      position.y = -20;
      tile.setPosition(ctx, position);
    }
  }
}
