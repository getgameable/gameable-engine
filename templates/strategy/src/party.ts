import {
  AIController,
  CharacterActor,
  CharacterPawn,
  Health,
  actors,
  createSelection,
  defineActor,
  possess,
  simpleMoveTo,
  spawnActor,
  stopMove,
  type GameContext,
} from 'gameable';
import cast from './cast.json';

// Keep CharacterActor's character contract and compose the premade movement pawn.
const Unit = defineActor('StrategyUnit', {
  ...CharacterActor.spec,
  ...CharacterPawn.spec,
  health: 100,
});
export const rules = { movement: 6, reach: 1.8, damage: 25, interval: 1.2, spacing: 1.5 };
export const party: number[] = [];
export const enemies: number[] = [];
export const selected = createSelection(4);
export const units = new Uint32Array(7);
export const targets = new Uint32Array(7);
export const previousX = new Float32Array(7);
export const previousZ = new Float32Array(7);
export let unitCount = 7;

export function alive(entity: number): boolean {
  return entity !== 0 && Health.current[entity] > 0 && !!actors.of(entity)?.alive;
}
export function initParty(): void {
  if (cast.heroes.length < 3 || cast.heroes.length > 4)
    throw new Error('Strategy needs three or four cast members');
  unitCount = cast.heroes.length + 3;
  selected.clear();
  party.length = enemies.length = 0;
  units.fill(0);
  targets.fill(0);
}

export function spawnParty(ctx: GameContext): void {
  for (let i = 0; i < unitCount; i++) {
    const friend = i < Math.min(4, cast.heroes.length);
    const pawn = spawnActor(ctx, Unit, {
      position: { x: friend ? (i - 1.5) * 2 : (i - 5) * 3, y: 0.922, z: friend ? 7 : -8 },
      props: {
        character: friend ? `char.hero.${cast.heroes[i].id}` : 'char.soldier',
        maxWalkSpeed: 4,
      },
    });
    const ai = spawnActor(ctx, AIController, { position: pawn.position });
    possess(ctx, ai, pawn);
    // Allocate command storage at setup, before any frame runs.
    simpleMoveTo(ctx, pawn.entity, pawn.position);
    stopMove(ctx, pawn.entity);
    units[i] = pawn.entity;
    (friend ? party : enemies).push(pawn.entity);
    previousX[i] = pawn.position.x;
    previousZ[i] = pawn.position.z;
  }
}
