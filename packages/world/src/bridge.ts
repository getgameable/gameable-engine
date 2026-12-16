/**
 * The world bridge: a made world wired to game code.
 *
 * Game code runs in the wasm guest and makes no call to the host per thing.
 * So the world goes to it the engine's usual two ways: what the world does
 * arrives as `world-event`s in the tick's events (`loaded` with the list of
 * things as JSON, `hit`, `moved`, `unloaded`, and for a thing in pieces `broken`
 * and `mended`), and what the game asks of a loose thing leaves as a `thing`
 * command (`push`, `move`, `reset`, `reset-all`, for a thing with moving parts
 * `joint` and `drive`, for a thing with rider spots `ride`, and for a thing in
 * pieces `break`). The SDK's `things` facade reads the first and writes the
 * second, and answers every question (find by words, what is near, where to
 * stand, the walk limit, where a rider's spot is) from the list it was handed.
 *
 * `ride` needs who draws the characters: hand the character bridge in as
 * `characters` and a character named by the command is sat on the thing (its
 * hips on the seat, its hands held to the grips, its feet on the rests) until
 * the command with no character takes it off.
 */
import type { GameEvent, RideCmd, ThingCmd, WorldEvent, WorldThing } from '@gameable/sdk';

import type { WorldRide, WorldService } from './module.js';

/**
 * Who can sit a character on a thing: the character bridge of
 * `gameable/host/characters` is one (its `seat`).
 */
export interface WorldRiders {
  /**
   * Sit a character on a thing's spots, or stand it up again.
   *
   * @param entity The character's entity.
   * @param ride The thing's spots, or null to get off.
   * @returns False when the character cannot be seated.
   */
  seat(entity: number, ride: WorldRide | null, options?: Readonly<WorldRideOptions>): boolean;
}

/**
 * What a racing game adds to a rider's seat (`ride`): the hips shifted from the package's
 * seat spot (metres in the spot's frame), the rider's own left foot rest in the package rest's
 * parent's frame (the right mirrored), the knees fitted to the machine's side once sat. The
 * character bridge's `createRiderSeat` takes the same words.
 */
export interface WorldRideOptions {
  readonly seatShift?: readonly [number, number, number] | null;
  readonly footRests?: readonly [number, number, number] | null;
  readonly knees?: 'fit' | false;
}

/** What {@link createWorldBridge} needs. */
export interface WorldBridgeOptions {
  /** The world service: `engine.get('world')`. */
  readonly world: WorldService;
  /** The queue of events for the game: the engine adapter's `events`. */
  readonly events: GameEvent[];
  /**
   * Who sits a character on a thing when game code says `things.getOn`: the character
   * bridge. Left out, the `ride` command is ignored.
   */
  readonly characters?: WorldRiders | undefined;
}

/** The bridge between a made world and game code. */
export interface WorldBridge {
  /**
   * The `thing` commands' sink: pass it as `createEngineAdapter({ thing: bridge.handle })`.
   *
   * @param command What the game asked of a thing.
   */
  handle(command: ThingCmd): void;
  /**
   * The `ride` commands' sink: pass it as `createEngineAdapter({ ride: bridge.handleRide })`. A
   * character sat on a thing with rider spots as `handle`'s `ride` does, with a racing game's
   * additions; entity 0 takes whoever sits there off.
   *
   * @param command What the game asked.
   */
  handleRide(command: RideCmd): void;
  /** Stop telling the game about the world. */
  dispose(): void;
}

/** How many events wait at most between two ticks before the oldest are reused. */
const POOL = 64;

/**
 * Wire a made world to game code: its events in, the game's `thing` commands out.
 *
 * Make it after the engine adapter and before the world loads, or the game
 * misses the `loaded` event; a world already in when the bridge is made is
 * told at once.
 *
 * @param options The world service and the adapter's event queue.
 * @returns The bridge.
 *
 * @example
 * ```ts
 * import { createWorldBridge } from 'gameable/world';
 *
 * let bridge: WorldBridge | null = null;
 * const adapter = createEngineAdapter(engine, {
 *   modules,
 *   thing: (command) => bridge?.handle(command),
 * });
 * bridge = createWorldBridge({ world: engine.get('world'), events: adapter.events });
 * await engine.get('world').load('worlds/forgotten-attic/');
 * ```
 */
export function createWorldBridge(options: WorldBridgeOptions): WorldBridge {
  const { world, events } = options;
  /** Who sits on which thing: the character's entity by the thing's place in the list. */
  const riding = new Map<number, number>();
  /**
   * Whoever sits on a thing gets off.
   *
   * @param index The thing's place in the list.
   */
  const getOff = (index: number): void => {
    const who = riding.get(index);
    if (who === undefined) return;
    riding.delete(index);
    options.characters?.seat(who, null);
  };
  // Events are read by the next tick and never kept, so a ring of them is enough.
  const pool: ({ tag: 'world-event'; val: WorldEvent } | undefined)[] = [];
  let next = 0;

  /**
   * A cleared event from the ring.
   *
   * @param kind What happened.
   * @returns The event's record, to fill in.
   */
  const take = (kind: WorldEvent['kind']): WorldEvent => {
    let event = pool[next];
    if (event === undefined) {
      event = {
        tag: 'world-event',
        val: {
          kind,
          thing: 0,
          text: '',
          position: { x: 0, y: 0, z: 0 },
          rotation: { x: 0, y: 0, z: 0, w: 1 },
          strength: 0,
        },
      };
      pool[next] = event;
    }
    next = (next + 1) % POOL;
    const val = event.val;
    val.kind = kind;
    val.thing = 0;
    val.text = '';
    val.position.x = val.position.y = val.position.z = 0;
    val.rotation.x = val.rotation.y = val.rotation.z = 0;
    val.rotation.w = 1;
    val.strength = 0;
    events.push(event);
    return val;
  };

  const off = world.onNotice((notice) => {
    // A world taken out takes its spots with it: nobody is left sitting on them.
    if (notice.kind === 'unloaded') for (const index of [...riding.keys()]) getOff(index);
    // (a thing waiting for its ground: read on the world itself, `isHeld`; not yet a game event)
    if (notice.kind === 'held' || notice.kind === 'freed') return;
    const event = take(notice.kind);
    if (notice.kind === 'loaded') {
      event.text = JSON.stringify(notice.list);
      return;
    }
    const thing = notice.thing;
    if (thing === null) return;
    event.thing = thing.index;
    event.strength = notice.strength;
    // Which pieces came off: their places in the list, with commas.
    if (notice.kind === 'broken')
      event.text = (notice.pieces ?? []).map((piece) => String(piece.index)).join(',');
    if (notice.kind === 'joint') {
      // Which joint, and (as the strength) where it stands.
      event.position.x = notice.joint;
      return;
    }
    event.position.x = thing.position.x;
    event.position.y = thing.position.y;
    event.position.z = thing.position.z;
    event.rotation.x = thing.rotation.x;
    event.rotation.y = thing.rotation.y;
    event.rotation.z = thing.rotation.z;
    event.rotation.w = thing.rotation.w;
  });

  // A world that was in before the bridge existed: the game is told now.
  if (world.current !== null) take('loaded').text = JSON.stringify(world.current.list);

  return {
    handle(command) {
      if (command.action === 'reset-all') {
        world.reset();
        return;
      }
      const thing = world.things[command.thing] as WorldThing | undefined;
      if (thing === undefined || thing.state !== 'loose') return;
      if (command.action === 'push') world.push(thing, command.vector);
      else if (command.action === 'move') world.move(thing, command.vector);
      else if (command.action === 'joint') {
        world.setJoint(thing, Math.round(command.vector.x), command.vector.y);
      } else if (command.action === 'drive') {
        world.drive(thing, command.vector.z, command.vector.x, command.vector.y);
      } else if (command.action === 'break') {
        world.breakThing(thing, { kick: command.vector });
      } else if (command.action === 'ride') {
        const entity = Math.round(command.vector.x);
        getOff(thing.index);
        if (entity <= 0 || options.characters === undefined) return;
        const ride = world.rideOf(thing);
        if (ride !== null && options.characters.seat(entity, ride)) riding.set(thing.index, entity);
      } else world.reset(thing);
    },
    handleRide(command) {
      const thing = world.things[command.thing] as WorldThing | undefined;
      if (thing === undefined || thing.state !== 'loose') return;
      getOff(thing.index);
      if (command.entity <= 0 || options.characters === undefined) return;
      const ride = world.rideOf(thing);
      if (ride === null) return;
      const shift = command.seatShift;
      const rest = command.footRest;
      const seated = options.characters.seat(command.entity, ride, {
        seatShift: shift === undefined ? null : [shift.x, shift.y, shift.z],
        footRests: rest === undefined ? null : [rest.x, rest.y, rest.z],
        knees: command.fitKnees ? 'fit' : false,
      });
      if (seated) riding.set(thing.index, command.entity);
    },
    dispose() {
      for (const index of [...riding.keys()]) getOff(index);
      off();
    },
  };
}
