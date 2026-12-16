import { Player } from '../ecs';
import { prefab, type BodySpec } from '../prefab';
import { createThirdPersonController } from '../thirdPerson';
import type { GameContext, PlayerSpec } from '../defineGame';
import type { PlayerHandle } from '../net';
import type { GameplayModule, MatchModule } from './match';
import { Freeze, storage } from './internal';
/**
 * Existing third-person controls with an invisible prediction capsule.
 *
 * @example
 * ```ts
 * import type { WalkJumpModuleOptions } from 'gameable';
 * const inspect = (options: WalkJumpModuleOptions) => options.walkSpeed;
 * console.log(inspect);
 * ```
 */
export interface WalkJumpModuleOptions {
  scheme: 'third-person';
  prediction: 'own-body';
  body: BodySpec;
  camera: { camera: 'thirdPerson'; distance: number; height: number; sensitivity: number };
  spawns: readonly (readonly number[])[];
  characters: readonly string[];
  walkSpeed: number;
  runSpeed: number;
  jumpSpeed: number;
  cameraPitch: number;
  cameraMinPitch: number;
  cameraMaxPitch: number;
}
/**
 * Walking system and declarative player configuration.
 *
 * @example
 * ```ts
 * import type { WalkJumpModule } from 'gameable';
 * const inspect = (walk: WalkJumpModule) => walk.player.camera;
 * console.log(inspect);
 * ```
 */
export interface WalkJumpModule extends GameplayModule {
  readonly player: PlayerSpec;
}
/**
 * Build the controller adapter; put its tuning in the game rules too.
 *
 * @param match Shared match state.
 * @param options Immutable module configuration.
 * @returns The configured module with reusable state.
 * @example
 * ```ts
 * import { createWalkJumpModule, type MatchModule, type WalkJumpModuleOptions } from 'gameable';
 * const configure = (match: MatchModule, options: WalkJumpModuleOptions) => createWalkJumpModule(match, options);
 * console.log(configure);
 * ```
 */
export function createWalkJumpModule(
  match: MatchModule,
  options: WalkJumpModuleOptions,
): WalkJumpModule {
  const race = match.state,
    MAX_PLAYERS = race.entity.length,
    frozen = storage(match).frozen;
  const Resident = prefab({
    name: 'racer',
    character: options.characters[0],
    body: options.body,
    components: [Player],
  });
  const OwnBody = prefab({ name: 'own-body', body: options.body });
  const controller = createThirdPersonController();
  let own = 0;
  const start = { x: 0, y: 0, z: 0 };
  /**
   *
   * @param ctx The current guest context.
   */
  function init(ctx: GameContext): void {
    own = 0;
    controller.reset(ctx);
  }
  /**
   *
   * @param player The player handle.
   * @returns Whether movement is frozen for this seat.
   */
  function busy(player: PlayerHandle): boolean {
    return frozen[player.id] === 1;
  }
  /**
   *
   * @param ctx The current guest context.
   */
  function system(ctx: GameContext): void {
    if (ctx.net.role === 'client') {
      if (!ctx.net.predicts) return; // no page physics: the authority's camera and rows show instead
      const me = ctx.localPlayer;
      if (me === null || me.id >= MAX_PLAYERS) return;
      const messages = ctx.net.messages(Freeze);
      for (let i = 0; i < messages.length; i += 1)
        frozen[me.id] = messages[i].payload.frozen ? 1 : 0;
      if (own === 0) {
        const at = options.spawns[me.id];
        start.x = at[0];
        start.y = at[1];
        start.z = at[2];
        own = ctx.spawn(OwnBody, start);
      }
      controller.updateLocal(ctx, own, busy(me));
      return;
    }
    controller.updatePlayers(ctx, busy);
    // Override the controller while knocked back.
    for (let seat = 0; seat < MAX_PLAYERS; seat += 1)
      if (!frozen[seat] && race.entity[seat] !== 0 && ctx.elapsed < race.knockUntil[seat])
        ctx.physics.moveCharacter(race.entity[seat], race.knockX[seat], 0, race.knockZ[seat]);
  }
  return {
    init,
    system,
    player: {
      prefab: Resident,
      character: (seat) => options.characters[seat],
      spawn: options.spawns,
      ...options.camera,
    },
  };
}
