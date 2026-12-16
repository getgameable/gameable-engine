/**
 * How every WIT command crosses a room, decided once per tag.
 *
 * The table is a `Record` over the SDK's `CommandTag`, so a command added to
 * the WIT (and so to `CommandTag`) fails the typecheck here until someone
 * decides how it replicates and what a client guest's copy of it does. Without
 * it a new command would fall through the replicator's and `LocalIds`'s
 * `default` arms silently: dropped on the way to the clients, or applied with
 * a client's entity id unshifted. `commandRoutes.test.ts` checks the table
 * against those switches tag by tag.
 */
import type { CommandTag } from '@gameable/sdk';

/**
 * How the authority's command reaches the players.
 *
 * - `state`: rebuilt from the server's world record and sent reliably when it
 *   changes (and to a late joiner), not forwarded.
 * - `transient`: a one-shot the replicator copies and forwards
 *   (`copyTransient`).
 * - `per-player`: addressed to one player (or everyone), merged into each
 *   player's view.
 * - `authority`: applied on the authority (physics, data, its own presentation)
 *   and never sent to a client.
 */
export type WireRoute = 'state' | 'transient' | 'per-player' | 'authority';

/**
 * What `LocalIds.map` does with a client-role guest's own command.
 *
 * - `drop`: refused; the authority owns it (physics).
 * - `shift`: copied with its entity, sound or camera-follow id moved into the
 *   client's local range.
 * - `pass`: applied as it is; it names no id.
 */
export type ClientRoute = 'drop' | 'shift' | 'pass';

/** One command's routes. */
export interface CommandRoute {
  readonly wire: WireRoute;
  readonly client: ClientRoute;
}

/** Every WIT command's route; adding a WIT command fails the typecheck here. */
export const COMMAND_ROUTES = {
  'set-spot-light': { wire: 'authority', client: 'drop' },
  'add-vehicle': { wire: 'authority', client: 'drop' },
  'set-vehicle-input': { wire: 'authority', client: 'drop' },
  'reset-vehicle': { wire: 'authority', client: 'drop' },
  'remove-vehicle': { wire: 'authority', client: 'drop' },
  spawn: { wire: 'state', client: 'shift' },
  despawn: { wire: 'state', client: 'shift' },
  'set-asset': { wire: 'state', client: 'shift' },
  'set-parent': { wire: 'state', client: 'shift' },
  'set-anim': { wire: 'state', client: 'shift' },
  'set-material-param': { wire: 'state', client: 'shift' },
  'add-joint': { wire: 'authority', client: 'drop' },
  'remove-joint': { wire: 'authority', client: 'drop' },
  'set-joint-motor': { wire: 'authority', client: 'drop' },
  'add-body': { wire: 'authority', client: 'drop' },
  'remove-body': { wire: 'authority', client: 'drop' },
  'set-body-transform': { wire: 'authority', client: 'drop' },
  'set-body-velocity': { wire: 'authority', client: 'drop' },
  'apply-impulse': { wire: 'authority', client: 'drop' },
  'set-body-enabled': { wire: 'authority', client: 'drop' },
  'move-character': { wire: 'authority', client: 'drop' },
  'spawn-character': { wire: 'state', client: 'shift' },
  'set-character-state': { wire: 'state', client: 'shift' },
  'set-clip-weights': { wire: 'state', client: 'shift' },
  'set-expression': { wire: 'state', client: 'shift' },
  'look-at': { wire: 'state', client: 'shift' },
  say: { wire: 'transient', client: 'shift' },
  'play-sound': { wire: 'transient', client: 'shift' },
  effect: { wire: 'transient', client: 'shift' },
  'set-post': { wire: 'transient', client: 'pass' },
  'stop-sound': { wire: 'transient', client: 'shift' },
  'set-listener': { wire: 'transient', client: 'pass' },
  'play-music': { wire: 'transient', client: 'pass' },
  'stop-music': { wire: 'transient', client: 'pass' },
  'set-music-layer': { wire: 'transient', client: 'pass' },
  'play-sound-on-beat': { wire: 'transient', client: 'pass' },
  'set-bus-fx': { wire: 'transient', client: 'pass' },
  'set-sound-occlusion': { wire: 'transient', client: 'pass' },

  'load-asset': { wire: 'transient', client: 'pass' },
  'set-pointer-lock': { wire: 'authority', client: 'pass' },
  'set-time-scale': { wire: 'authority', client: 'pass' },
  'pause-push': { wire: 'authority', client: 'pass' },
  'pause-pop': { wire: 'authority', client: 'pass' },
  // Not replicated today: a conversation runs where its guest runs.
  conversation: { wire: 'authority', client: 'shift' },
  // Not replicated today: each runs where its guest runs. A character's hit and its
  // recovery, and what is asked of a made world's thing, are physics, which the authority
  // owns, so a client guest's copy is refused; a cutscene is the page's own and names no id.
  'hit-character': { wire: 'authority', client: 'drop' },
  'recover-character': { wire: 'authority', client: 'drop' },
  // The fight kit's script door: a fighter's body is posed where it draws (the page's); not replicated.
  'fight-state': { wire: 'authority', client: 'drop' },
  'fight-hit': { wire: 'authority', client: 'drop' },
  'fight-fall': { wire: 'authority', client: 'drop' },
  'fight-get-up': { wire: 'authority', client: 'drop' },
  'fight-camera': { wire: 'authority', client: 'drop' },
  cutscene: { wire: 'authority', client: 'pass' },
  thing: { wire: 'authority', client: 'drop' },
  // The movement system moves a character where its game runs (a walk to a spot is walked
  // on the host and moves the body, as `move-character` does): not replicated today, and a
  // client guest's copy is refused.
  'set-character-motion': { wire: 'authority', client: 'drop' },
  'walk-character-to': { wire: 'authority', client: 'drop' },
  'stop-character-walk': { wire: 'authority', client: 'drop' },
  'do-character-action': { wire: 'authority', client: 'drop' },
  'cancel-character-action': { wire: 'authority', client: 'drop' },
  // The racing kit's script door: a move from the seat and a throw off it are played where the
  // rider's body draws (the page's), a rider sat on a thing is the authority's physics; not replicated.
  'seated-move': { wire: 'authority', client: 'drop' },
  'stop-seated-move': { wire: 'authority', client: 'drop' },
  'seated-target': { wire: 'authority', client: 'drop' },
  'eject-character': { wire: 'authority', client: 'drop' },
  ride: { wire: 'authority', client: 'drop' },
  machine: { wire: 'authority', client: 'drop' },
  'face-character': { wire: 'authority', client: 'drop' },
  send: { wire: 'per-player', client: 'pass' },
  'set-player-camera': { wire: 'per-player', client: 'shift' },
  'set-player-hud': { wire: 'per-player', client: 'pass' },
  'save-player-data': { wire: 'authority', client: 'pass' },
  'save-game-data': { wire: 'authority', client: 'pass' },
  exchange: { wire: 'authority', client: 'pass' },
  // Reaches each player as their frame's `entity` field, not as a command.
  'set-player-entity': { wire: 'per-player', client: 'pass' },
  // A mark for the page's playtest recorder: it changes nothing, so it is never sent.
  playtest: { wire: 'authority', client: 'pass' },
} as const satisfies Record<CommandTag, CommandRoute>;
