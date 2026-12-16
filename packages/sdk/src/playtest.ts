/**
 * The playtest facade: what a game tells a playtest.
 *
 * A playtest is a person playing the game in a recorder, or the page's agent
 * playing it for them. The engine sees most of what happens on its own (a
 * fall, a respawn, a player stuck against a wall), but only the game knows
 * that touching the lava is a death, that the flag is the goal and that the
 * chest is a reward. Each call queues one `playtest` command; the page's
 * recorder, the agent that learns to play and the playtest reports read them.
 * Nothing in the game changes, and a page that is not playtesting ignores
 * them, so they are free to leave in a shipped game.
 *
 * None of the calls allocate: the arguments are positional, and a position is
 * copied into a pooled vector.
 */
import { requireRuntime } from './state';
import type { Entity, Vec3 } from './types';

/**
 * The playtest facade.
 *
 * Call `death` where the game kills the player, `win` where it is won,
 * `goal` with where the player is meant to go, `checkpoint` where they
 * reach one, and `hazard` for what kills on touch (spikes, enemies). That
 * is what lets the agent learn the game and the reports say where and why
 * players die.
 *
 * @example
 * ```ts
 * import { defineGame, playtest } from 'gameable';
 *
 * export default defineGame({
 *   init() {
 *     playtest.goal({ x: 0, y: 12, z: -40 });
 *   },
 *   systems: [
 *     (ctx) => {
 *       if (ctx.frame === 600) playtest.death('lava');
 *     },
 *   ],
 * });
 * ```
 */
export const playtest = {
  /**
   * The player died.
   *
   * @param cause Why, in a few words: `lava`, `fell`, `enemy:slime`.
   * @param position Where, when it is not where the player stands.
   */
  death(cause = '', position: Vec3 | null = null): void {
    requireRuntime().commands.playtest('death', 0, 0, position, cause);
  },

  /**
   * The game is won: the level is done, the race finished, the boss beaten.
   *
   * @param note What was won, or `''`.
   */
  win(note = ''): void {
    requireRuntime().commands.playtest('win', 0, 0, null, note);
  },

  /**
   * The player reached a checkpoint. The playtest agent's next life, after a
   * death, a fall or a timeout, starts at the last checkpoint rather than the
   * run's start, facing as the player did.
   *
   * @param position Where it is, or null for where the player stands.
   * @param note Which one, or `''`.
   */
  checkpoint(position: Vec3 | null = null, note = ''): void {
    requireRuntime().commands.playtest('checkpoint', 0, 0, position, note);
  },

  /**
   * The player took damage.
   *
   * @param amount How much.
   * @param cause From what, or `''`.
   */
  damage(amount: number, cause = ''): void {
    requireRuntime().commands.playtest('damage', amount, 0, null, cause);
  },

  /**
   * Something good happened: a coin, a kill, progress. The agent learns to seek it.
   *
   * @param amount How good; 1 is a typical pickup.
   * @param note What, or `''`.
   */
  reward(amount: number, note = ''): void {
    requireRuntime().commands.playtest('reward', amount, 0, null, note);
  },

  /**
   * Where the player is meant to go next: the flag, the exit, the next
   * checkpoint. Say it again when it moves on.
   *
   * @param position Where, or null when there is no goal.
   * @param entity The goal's entity, when it is one, so its position is followed.
   */
  goal(position: Vec3 | null, entity: Entity = 0): void {
    requireRuntime().commands.playtest('goal', 0, entity, position, '');
  },

  /**
   * Something that hurts or kills on any touch: spikes, lava, an enemy that
   * cannot be stomped. The playtest's route goes around it, or jumps it when
   * there is no way round, and the route pilot jumps one in its way. An enemy
   * the player beats by landing on it is not one: the pilot stomps what is
   * close ahead of its feet. Its body is followed, so a moving one is avoided
   * where it is now; when the entity is gone, so is the hazard. Say it once,
   * when it is spawned.
   *
   * @param entity The hazard's entity.
   * @param radius Metres around its middle to keep clear of; 0 for about its size (half a metre).
   * @param position Where it is, for an entity with no body; null to follow its body.
   */
  hazard(entity: Entity, radius = 0, position: Vec3 | null = null): void {
    requireRuntime().commands.playtest('hazard', radius, entity, position, '');
  },

  /**
   * The entity the player controls. A game whose declarative `player` block
   * spawns it has this said for it; call it when the game spawns its own, or
   * swaps the player to another.
   *
   * @param entity The player's entity.
   */
  player(entity: Entity): void {
    requireRuntime().commands.playtest('player', 0, entity, null, '');
  },

  /**
   * The run starts over: the level reloaded, the round reset.
   *
   */
  restart(): void {
    requireRuntime().commands.playtest('restart', 0, 0, null, '');
  },

  /**
   * A mark of the game's own kind.
   *
   * @param kind A short word: `jump-pad`, `secret`.
   * @param value An amount, or 0.
   * @param entity The entity it concerns, or 0.
   * @param position Where, or null.
   * @param note A few words, or `''`.
   */
  mark(kind: string, value = 0, entity: Entity = 0, position: Vec3 | null = null, note = ''): void {
    requireRuntime().commands.playtest(kind, value, entity, position, note);
  },
};
