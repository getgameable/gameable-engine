/** Dungeon-specific rules composed from the engine's character, AI and mesh actors. */
import {
  activeRuntime,
  CharacterActor,
  MeshActor,
  Interactable,
  actors,
  characterMovement,
  defineActor,
  defineAIController,
  faceToward,
  interactable,
  moveStatus,
  moveTo,
  senses,
  stopMovement,
  type ActorHandle,
  type InteractableProps,
  type GameContext,
} from 'gameable';

export const Hero = defineActor('ClickHero', {
  ...CharacterActor.spec,
  props: { character: 'char.hero', animation: '' },
  components: { root: characterMovement({ maxWalkSpeed: 4, dims: [0.35, 0.55] }) },
});

export const Guardian = defineActor('ClickGuardian', {
  ...CharacterActor.spec,
  props: { character: 'char.enemy', animation: '' },
  components: {
    ...CharacterActor.spec.components,
    eyes: senses({
      sightRadius: 7,
      peripheralAngle: 180,
      interval: 0.25,
      onSeePawn(self, pawn, ctx) {
        if (!ctx.started || self.state.hp === 0 || self.state.inactive) return;
        self.state.target = pawn;
        const brain = actors.named(brainNames[guardianNames.indexOf(self.name)]);
        const target = actors.of(pawn);
        if (brain && target && moveStatus(brain) === 'idle') moveTo(ctx, brain, target);
      },
    }),
  },
  beginPlay(self, ctx) {
    CharacterActor.spec.beginPlay?.(self, ctx);
    activeRuntime().commands.setMaterialParam(self.entity, 'color', {
      tag: 'color',
      val: { r: 1, g: 122 / 255, b: 184 / 255, a: 1 },
    });
    self.state.hp = 3;
    self.state.cooldown = 0;
    self.state.target = 0;
    self.state.inactive = false;
  },
});

export const GuardianBrain = defineAIController('ClickGuardianBrain', {
  props: { moveSpeed: 2, acceptanceRadius: 1.3, turnRate: 360, possessOnSpawn: '' },
});

type ChestProps = NonNullable<typeof MeshActor.spec.props> & InteractableProps;

export const Chest = defineActor<ChestProps>('ClickChest', {
  ...MeshActor.spec,
  props: {
    ...MeshActor.spec.props!,
    ...Interactable.spec.props!,
    asset: 'cube-mint',
    scale: [1, 0.6, 0.7] as [number, number, number],
    collision: 'block' as const,
    halfExtents: [0.5, 0.3, 0.35] as [number, number, number],
    prompt: 'Click chest',
    action: 'F',
    range: 1.6,
    facingDegrees: 180,
    once: true,
  },
  components: { ...MeshActor.spec.components, use: interactable() },
  onInteract(self) {
    if (self.state.opened) return;
    self.state.opened = true;
    self.props.enabled = false;
  },
});

export const guardianNames = ['guardian1', 'guardian2', 'guardian3', 'guardian4'];
const brainNames = ['guardian1Brain', 'guardian2Brain', 'guardian3Brain', 'guardian4Brain'];

/** Distance in the floor plane; height does not shorten a melee reach. */
export function distance(a: ActorHandle, b: ActorHandle): number {
  return Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);
}

/** Freeze a defeated guardian's controller before destroying its pawn. */
export function haltGuardian(ctx: GameContext, guardian: ActorHandle): void {
  guardian.state.inactive = true;
  const brain = actors.named(brainNames[guardianNames.indexOf(guardian.name)]);
  if (brain) stopMovement(ctx, brain);
}

const blow = { at: { x: 0, y: 0, z: 0 }, strength: 'small' as const };

/** Enemy attack cadence; sensing and navigation themselves belong to the premades. */
export function enemyCombat(ctx: GameContext, hero: ActorHandle, hp: number): number {
  for (let i = 0; i < 4; i++) {
    const enemy = actors.named(guardianNames[i]);
    if (!enemy || !enemy.state.target) continue;
    enemy.state.cooldown = Math.max(0, Number(enemy.state.cooldown) - ctx.dt);
    if (distance(enemy, hero) <= 1.6 && enemy.state.cooldown === 0) {
      faceToward(enemy.entity, hero.position);
      hp = Math.max(0, hp - Number(ctx.rules.enemyDamage));
      blow.at.x = hero.position.x;
      blow.at.y = hero.position.y + 0.3;
      blow.at.z = hero.position.z;
      ctx.character.hit(hero.entity, blow);
      enemy.state.cooldown = Number(ctx.rules.enemyCooldown);
    }
  }
  return hp;
}
