/**
 * A made world instead of the arena.
 *
 * When the host loads a world package (`VITE_WORLD`, see `src/main.ts`), the
 * game hears of it as a `world-event` of kind `loaded`. This system then makes
 * the made world the level: it stands the hero at the world's start, facing
 * the way the world says, and takes the arena's own people, chests and door
 * out (they were laid out for the arena). From there the level is yours to
 * build from the world's things: `things.find('the wardrobe')`,
 * `things.standFor(thing)` for where to put a person, `things.near(point, 2)`
 * for what the hero is beside. With no world loaded it does nothing.
 */
import {
  actors,
  destroyActor,
  physics,
  PlayerStart,
  spawnActor,
  things,
  Transform,
  type GameContext,
} from 'gameable';

import { HERO_CENTRE } from '../prefabs';
import { resetDialogue } from './dialogue';
import { resetQuest } from './quest';
import { locomotionState, playerLocomotion } from './locomotion';
import { eachPlayer, type PlayerView } from './players';

const velocity = { x: 0, y: 0, z: 0 };

/**
 * Make a newly loaded world the level, and keep the hero inside its walk limit.
 *
 * @param ctx The frame context.
 * @returns Nothing.
 */
export function madeWorldSystem(ctx: GameContext): void {
  for (const event of ctx.events) {
    if (event.tag !== 'world-event' || event.val.kind !== 'loaded') continue;
    const made = things.world;
    if (made === null) continue;
    // The arena's level goes: its props stand where the arena had them.
    const arena = actors.withTag('arena');
    for (let i = arena.length - 1; i >= 0; i -= 1) destroyActor(ctx, arena[i], 'levelUnload');
    resetQuest(ctx);
    resetDialogue();
    // Keep a spawn marker for later room joins as well as the players here now.
    const previous = actors.named('madeWorldStart');
    if (previous) destroyActor(ctx, previous, 'levelUnload');
    const { spawn } = made;
    spawnActor(ctx, PlayerStart, {
      name: 'madeWorldStart',
      position: { x: spawn.x, y: spawn.y + HERO_CENTRE + 0.05, z: spawn.z },
      yaw: spawn.facing,
    });
    eachPlayer(ctx, standInWorld);
  }
  // An open world has a soft edge; a room's walls do their own stopping.
  const made = things.world;
  if (made === null || made.walk.shape !== 'radius' || ctx.player === 0) return;
  velocity.x = locomotionState.vx;
  velocity.z = locomotionState.vz;
  things.limit(Transform.x[ctx.player], Transform.z[ctx.player], velocity);
  locomotionState.vx = velocity.x;
  locomotionState.vz = velocity.z;
}

/** Place each existing player at the made world's start, preserving their own camera. */
function standInWorld(ctx: GameContext, who: PlayerView): void {
  const made = things.world;
  if (!made) return;
  const { spawn } = made;
  physics.teleport(who.entity, spawn.x, spawn.y + HERO_CENTRE + 0.05, spawn.z);
  const facing = (spawn.facing * Math.PI) / 180;
  const moving = ctx.net.role === 'solo' ? locomotionState : playerLocomotion(who.id);
  const camera = ctx.net.role === 'solo' ? ctx.camera : ctx.players.get(who.id)?.camera;
  if (moving) {
    moving.facing = facing;
    moving.yaw = facing - Math.PI;
  }
  if (camera) camera.look.yaw = facing - Math.PI;
}
