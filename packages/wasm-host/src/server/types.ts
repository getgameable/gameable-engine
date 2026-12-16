/**
 * The server adapter's options, sinks, per-player output and input source.
 * The world record's own shapes are in `recordTypes.ts`, re-exported here.
 */
import type {
  AssetId,
  CameraState,
  Entity,
  ExchangeCmd,
  InputState,
  MachineTuning,
  RideCmd,
  SendCmd,
  ThingCmd,
  WorldEvent,
} from '@gameable/sdk';

export type {
  AnimRecord,
  BodyShapeRecord,
  CharacterRecord,
  EntityRecord,
  EntitySnapshot,
  VisualSnapshot,
  WorldSnapshot,
} from './recordTypes';

/**
 * What one player is shown this tick beyond the shared world.
 *
 * `adapter.perPlayer[id]`. The guest's frame camera and HUD are player 0's;
 * `set-player-camera` and `set-player-hud` land on the player they name.
 *
 * @example
 * ```ts
 * const two = adapter.perPlayer[2];
 * if (two?.hud !== undefined) console.log(two.hud);
 * ```
 */
export interface PerPlayerOutput {
  /** The player id. */
  readonly player: number;
  /** The camera the guest last asked for, copied; `undefined` before the first. */
  camera: CameraState | undefined;
  /**
   * Where `camera` came from: `player` once the guest sent this player a
   * `set-player-camera`, `frame` when it is the frame's own camera (player 0
   * only, and also the guest's default when it never set one), `none` before
   * either.
   */
  cameraSource: 'none' | 'frame' | 'player';
  /** The HUD JSON the guest last sent, or `undefined` before the first. */
  hud: string | undefined;
  /**
   * Messages addressed to this player this tick, as pooled copies; cleared by
   * `beginTick()`. Sends with no `to` are on `adapter.broadcasts` instead.
   */
  readonly sends: SendCmd[];
}

/**
 * Where an authority's data commands go: the room's store (Task 5.2).
 *
 * Every argument is read during the call: `exchange`'s command is pooled by
 * the guest and rewritten on its next tick.
 *
 * @example
 * ```ts
 * const sink: DataSink = {
 *   savePlayer: (player, data) => store.save(player, data),
 *   saveGame: (data) => store.saveGame(data),
 *   exchange: (cmd) => store.exchange({ ...cmd }),
 * };
 * const adapter = createServerAdapter(physics, { dataSink: sink });
 * ```
 */
export interface DataSink {
  /** Persist one player's document (JSON). */
  savePlayer(player: number, data: string): void;
  /** Persist the room's game-wide document (JSON). */
  saveGame(data: string): void;
  /** Trade between two players' documents; answer with an `exchange-result` event. */
  exchange(cmd: ExchangeCmd): void;
}

/**
 * Where the server adapter's one-time warnings go.
 *
 * @example
 * ```ts
 * const warn: WarnSink = (message) => log.warn(message);
 * ```
 */
export type WarnSink = (message: string) => void;

/**
 * Options accepted by `createServerAdapter`.
 *
 * @example
 * ```ts
 * const adapter = createServerAdapter(physics, { maxBodies: 16384, warn: log.warn });
 * ```
 */
/**
 * Where the `thing` command goes on an authority that holds a made world (`openHeadlessWorld` of
 * `gameable/world/server` is one): what the script asks of a loose thing, by its place in the world's list.
 *
 * @example
 * ```ts
 * import type { ThingDoor } from 'gameable/host/server';
 *
 * const door: ThingDoor = { thing: (action, thing, x, y, z) => console.log(action, thing, x, y, z) };
 * ```
 */
export interface ThingDoor {
  thing(action: ThingCmd['action'], thing: number, x: number, y: number, z: number): void;
  /**
   * Sit an entity on a thing's seat, or take whoever sits there off with entity 0 (`ride`). Without it the server
   * warns once and ignores the command.
   *
   * @param thing The thing's place in the world's list.
   * @param entity The rider's entity, or 0.
   * @param options The seat's own fields, as the command carries them (a page's drawing uses them; a world may not).
   * @returns False when the thing has no seat.
   */
  ride?(thing: number, entity: number, options: Omit<RideCmd, 'thing' | 'entity'>): boolean;
  /**
   * How a thing that drives is driven for the game (`machine`): its handling for the engine's own driving layer
   * and the conditions the game's rules set. Without it the server warns once and ignores the command.
   *
   * @param thing The thing's place in the world's list.
   * @param tuning The handling and the conditions, the timed effects and the place, as the command carries them.
   * @returns False when the thing does not drive.
   */
  machine?(thing: number, tuning: MachineTuning): boolean;
  /**
   * After each physics step: what the page's world bridge tells a script (`loaded` with the list once, then
   * `moved` and `hit`), each a `world-event` the server sends on.
   *
   * @param push Told each event; the record may be reused by the door after the call.
   */
  notices?(push: (event: WorldEvent) => void): void;
  /**
   * After a physics step: where every rider's entity now is (on its thing's base, turned as the seat is); the
   * server writes each onto the entity. `snap` on a seat's first step: the entity is put there, not glided.
   *
   * @param write Told each rider.
   */
  riders?(
    write: (
      entity: number,
      x: number,
      y: number,
      z: number,
      qx: number,
      qy: number,
      qz: number,
      qw: number,
      snap: boolean,
    ) => void,
  ): void;
}

/**
 * Where the riders' commands go on an authority that holds the riders' bodies (`createRiderDoor` of
 * `gameable/characters/server` is one): a rider thrown off (`eject-character`), a blow on its body
 * (`hit-character`), and the body brought up (`recover-character`).
 */
export interface RiderDoor {
  /**
   * Throw a rider off its seat, moving as what it rode moved.
   *
   * @returns False for an entity on no seat or with no body of its own.
   */
  eject(
    entity: Entity,
    linear: readonly [number, number, number],
    angular: readonly [number, number, number],
    centre: readonly [number, number, number] | null,
    bundle: AssetId | undefined,
  ): boolean;
  /**
   * A blow on a thrown body.
   *
   * @returns False for an entity with no thrown body (a rider on its feet is drawn on the page).
   */
  hit(
    entity: Entity,
    at: readonly [number, number, number],
    direction: readonly [number, number, number],
    strength: number | 'small' | 'big' | 'shot' | 'big-shot',
  ): boolean;
  /**
   * Bring a thrown rider up where it lies.
   *
   * @returns Where its entity stands now, or null for an entity with no thrown body.
   */
  recover(entity: Entity): {
    readonly position: readonly [number, number, number];
    readonly rotation: readonly [number, number, number, number];
  } | null;
  /**
   * After each physics step: every thrown rider's entity where its hips are, and the bodies that came to rest
   * this step (the `anim-event` `fell` on the clip `ragdoll`).
   */
  thrown(
    write: (
      entity: number,
      x: number,
      y: number,
      z: number,
      qx: number,
      qy: number,
      qz: number,
      qw: number,
    ) => void,
    say: (entity: number, name: 'fell') => void,
  ): void;
  /**
   * A move from the seat (`seated-move`), its moments said through `moves`.
   *
   * @returns False (`failed` said with its reason) for a rider on no seat or a move the set has not.
   */
  seatedMove?(
    entity: Entity,
    ask: {
      readonly move: string;
      readonly side: 'either' | 'left' | 'right';
      readonly hands: 'performed' | 'follow' | 'hold';
      readonly rate: number;
      readonly hold: boolean;
      readonly target?: readonly [number, number, number];
    },
  ): boolean;
  /** A move stopped (`stop-seated-move`). */
  stopSeatedMove?(entity: Entity): boolean;
  /** Where a move is aimed now (`seated-target`); null takes the target away. */
  seatedTarget?(entity: Entity, target: readonly [number, number, number] | null): void;
  /** After each physics step: the moves' moments (the `motion-event`s the page's bridge sends). */
  moves?(
    say: (
      entity: number,
      said: {
        readonly kind: 'started' | 'contact' | 'release' | 'done' | 'failed';
        readonly name: string;
        readonly reason: string;
        readonly limb: number;
        readonly point: readonly [number, number, number];
        readonly velocity: readonly [number, number, number];
        readonly facing: number;
        readonly amount: number;
      },
    ) => void,
  ): void;
}

export interface ServerAdapterOptions {
  /** Body ids the body-to-entity table holds before it first grows. Defaults to 4096. */
  maxBodies?: number;
  /** Where the `thing` command goes; without it the server warns once and ignores it (a made world's things are a page's). */
  things?: ThingDoor;
  /** Where the riders' commands go (a thrown rider's body); without it the server warns once and ignores them. */
  riders?: RiderDoor;
  /** Where the one-time warnings go. Defaults to `console.warn`. */
  warn?: WarnSink;
  /**
   * Where `save-player-data`, `save-game-data` and `exchange` go. Defaults to
   * a sink that drops them and warns once each: a room with no store.
   */
  dataSink?: DataSink;
}

/**
 * Where the server loop gets each player's input for the next tick.
 *
 * The loop reads it once per fixed step and never keeps it. Edges
 * (`keys.pressed`, `keys.released`, the mouse edges and deltas) are the
 * source's to clear between steps: the loop hands the guest exactly what it is
 * given. Player 0's snapshot is `frame-input.input`; every id in `players()`
 * is also handed over in `frame-input.players`.
 *
 * @example
 * ```ts
 * import { createInputState, press } from 'gameable/test';
 * import type { InputSource } from 'gameable/host/server';
 *
 * const input = createInputState();
 * press(input, 'W');
 * const inputs: InputSource = { players: () => [0], snapshotFor: () => input };
 * ```
 */
export interface InputSource {
  /**
   * @returns The ids of the players in the room this tick, **in ascending
   *   order** (the WIT's `frame-input.players` is ascending by id, and the
   *   loop does not sort). Must not allocate per call. A server loop in dev
   *   mode warns once when the order is wrong.
   */
  players(): readonly number[];
  /**
   * @param player A player id from {@link InputSource.players}.
   * @returns That player's input for the next tick; read during the call, not retained.
   */
  snapshotFor(player: number): PlayerInput;
  /**
   * @param player A player id from {@link InputSource.players}.
   * @returns The client sequence number of that input, for `player-input.seq`.
   *   Optional: without it every `seq` is 0.
   */
  seqFor?(player: number): number;
}

/**
 * One player's input in the WIT `input-state` shape, with the key bitsets as
 * `KEY_WORDS`-long `Uint32Array`s (the shape the frame encoder aliases).
 *
 * `createInputState()` from `gameable/test` makes one.
 *
 * @example
 * ```ts
 * import { KEY_WORDS } from 'gameable';
 * import type { PlayerInput } from 'gameable/host/server';
 *
 * const keys = () => new Uint32Array(KEY_WORDS);
 * const idle: PlayerInput = {
 *   keys: { down: keys(), pressed: keys(), released: keys() },
 *   mods: { shift: false, ctrl: false, alt: false, meta: false, capsLock: false, numLock: false },
 *   mouse: { x: 0, y: 0, dx: 0, dy: 0, wheel: 0, buttons: 0, pressed: 0, released: 0, locked: true },
 *   gamepads: [],
 *   focused: true,
 * };
 * ```
 */
export interface PlayerInput extends InputState {
  /** Held keys and this step's edges, `KEY_WORDS` words each. */
  keys: { down: Uint32Array; pressed: Uint32Array; released: Uint32Array };
}
