/** The level placements and framework, driven through the same guest as the game. */
import {
  actors,
  createGuest,
  Health,
  pawnOf,
  playerControllerOf,
  playerStateOf,
  spawnActor,
  TargetPoint,
  Transform,
  validateLevel,
  type GameContext,
} from 'gameable';
import { createFrameInput, createGameConfig, createMockHost } from 'gameable/test';
import { describe, expect, it } from 'vitest';

import game from '../src/game';
import levelDocument from '../src/level.json';
import { levels } from '../src/levels';
import { PLAYER_CENTRE } from '../src/prefabs';
import { damage } from '../src/systems/combat';

/** Boot the real game, recording observations while the guest is running. */
function boot(init?: (ctx: GameContext) => void, observe?: (ctx: GameContext) => void) {
  const host = createMockHost({
    seed: 1,
    nowMs: () => 0,
    assets: ['env.arena', 'char.enemy', 'sfx.shot', 'sfx.hit', 'sfx.pickup', 'sfx.step'],
    raycast: () => null,
  });
  const guest = createGuest(host, {
    ...game,
    init(ctx) {
      game.init?.(ctx);
      init?.(ctx);
    },
    systems: [...(game.systems ?? []), (ctx) => observe?.(ctx)],
  });
  guest.init(createGameConfig({ seed: 1n, fixedHz: 60 }));
  return guest;
}

describe('the arena level', () => {
  it('validates and loads the named placements with their level sources', () => {
    expect(validateLevel(levelDocument)).toEqual(levels.main);
    const placements: { class: string | undefined; source: unknown; position: number[] | null }[] =
      [];
    const guest = boot(() => {
      for (const placement of levels.main.actors) {
        const actor = actors.named(placement.name ?? '');
        placements.push({
          class: actor?.class.name,
          source: actor?.source,
          position: actor && [actor.position.x, actor.position.y, actor.position.z],
        });
      }
    });
    for (const [entry, placement] of levels.main.actors.entries()) {
      const recorded = placements[entry];
      expect(recorded.class).toBe(placement.class);
      expect(recorded.source).toEqual({ level: 'main', entry });
      expect(recorded.position).not.toBeNull();
      for (let axis = 0; axis < 3; axis += 1)
        expect(recorded.position?.[axis]).toBeCloseTo(placement.position[axis]);
    }
    const player = guest.state.player;
    expect(player).toBeGreaterThan(1);
    expect(Transform.x[player]).toBe(0);
    expect(Transform.y[player]).toBeCloseTo(PLAYER_CENTRE);
    expect(Transform.z[player]).toBe(9);
  });

  it('possesses the PlayerStart body and keeps death terminal', () => {
    let possessed = 0;
    let deaths: number | undefined;
    const guest = boot(undefined, () => {
      const controller = playerControllerOf(0);
      possessed = controller ? pawnOf(controller) : 0;
      deaths = playerStateOf(0)?.props.deaths;
    });
    const player = guest.state.player;
    guest.tick(createFrameInput({ frame: 0 }));
    expect(possessed).toBe(player);
    Health.current[player] = 0;
    for (let frame = 1; frame <= 240; frame += 1) guest.tick(createFrameInput({ frame }));
    expect(guest.state.player).toBe(player);
    expect(Health.current[player]).toBe(0);
    expect(deaths).toBe(1);
  });

  it('destroys a defeated enemy actor while keeping the player and code spawns', () => {
    const placements: number[] = [];
    let survivor = 0;
    let defeated = 0;
    let enemyPresent = true;
    let survivorAlive = false;
    const guest = boot(
      (ctx) => {
        for (const actor of actors.withTag('arena'))
          for (const name of actor.class.order) placements.push(actor.component(name));
        survivor = spawnActor(ctx, TargetPoint, { position: { x: 1, y: 0, z: 1 } }).entity;
        const actor = actors.named('enemy1');
        if (!actor) throw new Error('Missing enemy');
        defeated = actor.entity;
      },
      (ctx) => {
        // Queue destruction from a running system, just as combat does.
        if (ctx.frame === 0) damage.kill(ctx, defeated, ctx.player);
        enemyPresent = actors.named('enemy1') !== null;
        survivorAlive = actors.of(survivor)?.alive ?? false;
      },
    );
    const player = guest.state.player;
    // Actor destruction is flushed after systems; the despawn may land on any of these steps.
    const commands = [0, 1, 2].flatMap((frame) => guest.tick(createFrameInput({ frame })).commands);
    expect(enemyPresent).toBe(false);
    expect(commands.some((c) => c.tag === 'despawn' && c.val === defeated)).toBe(true);
    expect(placements).toContain(defeated);
    expect(survivorAlive).toBe(true);
    expect(guest.state.player).toBe(player);
  });
});
