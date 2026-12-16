/**
 * Hangout, the rule `tapSends: 'character'` of `src/game.ts`: a tap on the floor sends the
 * CHARACTER to the spot instead of the visitor (the default, `'visitor'`, is unchanged: the
 * visitor walks).
 *
 * The movement system walks it there (`character.walkTo`): it turns, walks by its takes,
 * stops and arrives facing the way asked, here toward the visitor. It never walks onto the
 * visitor: a spot nearer to them than `keepAway` is moved out to that distance. The
 * `motion-event` named `walk` in `ctx.events` says how it ended: `arrived` (with where it
 * stands and which way it faces) or `failed` (a character with no motion set stays where it
 * is); the game's own record of its place (`Transform`) follows by itself.
 *
 * All the rule's working is here, so that `src/game.ts` (the file a person edits, carried
 * whole in the docs bundle `llms-visit.txt`) holds the rule and five short calls on `sent`:
 *
 * | In `src/game.ts`                       | Is                                                |
 * | -------------------------------------- | ------------------------------------------------- |
 * | `sent.to(...)`, at a `goto` line       | The rule: send the character, or leave the tap be |
 * | `sent.toward(...)`, at a `walkto` line | A room view's floor tap: send it, facing the head |
 * | `sent.end(...)`, at each event         | Its walk ended: the facing it arrived with        |
 * | `sent.on`, where it idles and attends  | It is on its way: no idle clip, greeting or turn  |
 * | `sent.from(...)`, `sent.yaw`           | The visitor seen from where it stands now         |
 * | `sent.on = false`, in `init`           | A new start: nobody is on their way               |
 *
 * Compiled into the wasm guest with the game: no DOM, no clock, nothing allocated per call.
 */
import { character, Transform, type GameEvent } from 'gameable';

/** Where it is sent and how it arrives, reused. */
const spot = { x: 0, y: 0, z: 0 };
const how = { facing: 0 };

/** The place's walls, as the game keeps them. */
interface Walls {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** The game's rules this file reads. */
interface Rules {
  /** `'character'`: a tap on the floor sends the character; anything else, the visitor. */
  tapSends: string;
  /** Metres kept from a wall. */
  wallMargin: number;
  /** Metres kept from the visitor. */
  approachDistance: number;
}

/**
 * Send the character to a tapped spot, to arrive facing the visitor.
 *
 * @param npc The character's entity.
 * @param visitor The visitor's entity.
 * @param x The spot's world x.
 * @param z The spot's world z.
 * @param walls The place's walls; the spot is kept `margin` inside them.
 * @param margin Metres kept from a wall.
 * @param keepAway Metres kept from the visitor.
 * @returns Nothing.
 *
 * @example
 * ```ts
 * sendCharacter(npc, visitor, 2, -1, room, rules.wallMargin, rules.approachDistance);
 * ```
 */
export function sendCharacter(
  npc: number,
  visitor: number,
  x: number,
  z: number,
  walls: Readonly<Walls>,
  margin: number,
  keepAway: number,
): void {
  sendFrom(npc, Transform.x[visitor], Transform.z[visitor], x, z, walls, margin, keepAway);
}

/**
 * Send the character to a spot, to arrive facing a person who stands at (`vx`, `vz`): the
 * working of {@link sendCharacter}, with the person given as a place rather than an entity
 * (in a headset or a phone's room view the person is the head the device tracks, no entity).
 *
 * @param npc The character's entity.
 * @param vx The person's world x.
 * @param vz The person's world z.
 * @param x The spot's world x.
 * @param z The spot's world z.
 * @param walls The place's walls; the spot is kept `margin` inside them.
 * @param margin Metres kept from a wall.
 * @param keepAway Metres kept from the person.
 * @returns Nothing.
 */
export function sendFrom(
  npc: number,
  vx: number,
  vz: number,
  x: number,
  z: number,
  walls: Readonly<Walls>,
  margin: number,
  keepAway: number,
): void {
  spot.x = Math.min(walls.x1 - margin, Math.max(walls.x0 + margin, x));
  spot.z = Math.min(walls.z1 - margin, Math.max(walls.z0 + margin, z));
  const d = Math.hypot(spot.x - vx, spot.z - vz);
  if (d < keepAway) {
    // Out to talking distance from the visitor, on the line it was sent along (straight
    // ahead of them when the tap was on their own feet).
    const k = d > 0.01 ? keepAway / d : 0;
    spot.x = k > 0 ? vx + (spot.x - vx) * k : vx;
    spot.z = k > 0 ? vz + (spot.z - vz) * k : vz - keepAway;
  }
  // (0 faces +z)
  how.facing = Math.atan2(vx - spot.x, vz - spot.z);
  character.walkTo(npc, spot, how);
}

/**
 * The game's side of the rule: what `src/game.ts` calls, and the two things it reads.
 *
 * @example
 * ```ts
 * // in `status`, at a `goto:<x>,<z>` line, once the numbers are read:
 * if (sent.to(play, npc, visitor, gx, gz, room, rules)) return;
 * // in `update`, for each event:
 * faceYaw = sent.end(event, npc, faceYaw);
 * // where the character faces the visitor:
 * const d = sent.from(npc, visitorEye());
 * if (!sent.on && d < rules.nearDistance) turnTo(sent.yaw);
 * ```
 */
export const sent = {
  /** The character is walking to a tapped spot (the game sets it false in `init`). */
  on: false,
  /** The way from the character to the visitor (radians, 0 faces +z), as `from` last found it. */
  yaw: 0,

  /**
   * A tap on the floor, under the rule: with `tapSends: 'character'` the character is sent
   * there (it goes back to its idle first: the walk plays over that) and the tap is done;
   * with any other value nothing happens here and the game sends the visitor as before.
   *
   * @param play The game's `play`: one clip, alone.
   * @param npc The character's entity.
   * @param visitor The visitor's entity.
   * @param x The spot's world x.
   * @param z The spot's world z.
   * @param walls The place's walls.
   * @param rules The game's rules.
   * @returns True when the character was sent (the tap is done).
   */
  to(
    play: (name: string) => void,
    npc: number,
    visitor: number,
    x: number,
    z: number,
    walls: Readonly<Walls>,
    rules: Readonly<Rules>,
  ): boolean {
    if (rules.tapSends !== 'character') return false;
    sent.on = true;
    play('idle');
    sendCharacter(npc, visitor, x, z, walls, rules.wallMargin, rules.approachDistance);
    return true;
  },

  /**
   * The floor tapped in a headset or a phone's room view, once the character stands in the
   * room (`walkto:<x>,<z>,<px>,<pz>` from the page: the spot, and where the person's head is).
   * The character is sent there whatever `tapSends` says (the room view has no visitor to walk)
   * and arrives facing the person; it goes back to its idle first, the walk playing over that.
   *
   * @param play The game's `play`: one clip, alone.
   * @param npc The character's entity.
   * @param x The spot's world x.
   * @param z The spot's world z.
   * @param px The person's world x.
   * @param pz The person's world z.
   * @param walls The place's walls.
   * @param rules The game's rules.
   * @returns Nothing.
   */
  toward(
    play: (name: string) => void,
    npc: number,
    x: number,
    z: number,
    px: number,
    pz: number,
    walls: Readonly<Walls>,
    rules: Readonly<Rules>,
  ): void {
    sent.on = true;
    play('idle');
    sendFrom(npc, px, pz, x, z, walls, rules.wallMargin, rules.approachDistance);
  },

  /**
   * One of the frame's events: a `motion-event` named `walk` about the character (`arrived`
   * or `failed`: its walk to a tapped spot ended) means it is no longer on its way.
   *
   * @param event The event.
   * @param npc The character's entity.
   * @param facing The facing the game has for the character now.
   * @returns The facing it arrived with; `facing` as given for any other event.
   */
  end(event: GameEvent, npc: number, facing: number): number {
    if (event.tag === 'motion-event' && event.val.entity === npc && event.val.name === 'walk') {
      sent.on = false;
      if (event.val.kind === 'arrived') return event.val.facing;
    }
    return facing;
  },

  /**
   * The visitor seen from where the character stands (it is at the middle until it is sent
   * somewhere): how far, and which way (`yaw`).
   *
   * @param npc The character's entity.
   * @param v The visitor's eyes, world space.
   * @param v.x World x.
   * @param v.z World z.
   * @returns Metres between them, on the floor.
   */
  from(npc: number, v: { x: number; z: number }): number {
    const dx = v.x - Transform.x[npc];
    const dz = v.z - Transform.z[npc];
    sent.yaw = Math.atan2(dx, dz);
    return Math.hypot(dx, dz);
  },
};
