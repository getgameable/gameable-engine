/**
 * poseAdjust — a character's own pose adjustment, laid on the shared takes.
 *
 * A person may straighten a character by hand in the studio (a chest a little more upright,
 * a head level again) and say it holds under every animation. The studio bakes that into
 * the character's package: its skeleton at rest and its own clips already carry it. A take
 * from a shared motion set does not: it is the performer's pose, written straight onto the
 * joints. So the package also carries the adjustment itself (`poseAdjust` in its
 * `character.json`), and the movement system lays it on every pose it reads from a take
 * (a walk, a turn, an action, a get-up) BEFORE that pose is blended, before the feet are
 * held and before the look and the life:
 *
 * ```
 * shown local rotation = turn * the take's local rotation      (per joint named)
 * shown hips' place    = the take's hips' place + the hips' move
 * ```
 *
 * `turn` is in the frame of the joint's parent. The character's own stand and clips are
 * never touched (they carry it already), so it is never on twice; and because a blend
 * between an own clip and a take then runs between two poses that both carry it, the
 * hand-over has no step in either direction. A package with no `poseAdjust` takes none of
 * this: the takes are written as stored.
 *
 * Of `move` only the hips' entry is used: a take places no other joint (every other joint
 * keeps the place its own skeleton gives it, which the package has adjusted already).
 */

/** A character's pose adjustment, as its package carries it (`poseAdjust` in `character.json`). */
export interface PoseAdjustRecord {
  /** The record's version: 1. */
  version: 1;
  /** The frame the turns are in: the joint's parent's. */
  space: 'parent';
  /** Per joint (the package skeleton's own names): a turn, quaternion x y z w. */
  adjust: Record<string, [number, number, number, number]>;
  /** Per joint: metres in the parent's frame, added to where the joint sits. */
  move?: Record<string, [number, number, number]>;
}

/** A {@link PoseAdjustRecord} bound to a list of joints: what a layer lays on a take's pose. */
export interface BoundPoseAdjust {
  /** Per joint of the list: 1 where the record turns it. */
  readonly turned: Uint8Array;
  /** Per joint of the list: its turn, x y z w (identity where it has none). */
  readonly turns: Float32Array;
  /** The hips' move, metres (zeros when the record has none). */
  readonly hipsMove: Float32Array;
  /** How many joints of the list the record turns. */
  readonly count: number;
  /** The record's joints the list lacks. */
  readonly missing: readonly string[];
}

/**
 * Whether a value is a list of that many finite numbers.
 *
 * @param value Anything.
 * @param length How many.
 * @returns True when it is.
 */
function isNumbers(value: unknown, length: number): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === length &&
    value.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
}

/**
 * Read a package's `poseAdjust`.
 *
 * @param value The field as parsed from `character.json` (anything).
 * @returns The record with every turn at unit length, or null when the field is absent.
 * @throws {Error} When the field is there and is not a version 1 record in the parent's
 *   frame, or a turn or a move is not numbers: the caller says so once and leaves the
 *   character as it is without it.
 *
 * @example
 * ```ts
 * import { parsePoseAdjust } from 'gameable/animation';
 *
 * const record = parsePoseAdjust({
 *   version: 1,
 *   space: 'parent',
 *   adjust: { Chest: [-0.0262, 0, 0, 0.9997] },
 * });
 * console.log(record?.adjust.Chest);
 * ```
 */
export function parsePoseAdjust(value: unknown): PoseAdjustRecord | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object') throw new Error('poseAdjust: not a record');
  const raw = value as Record<string, unknown>;
  if (raw.version !== 1) throw new Error(`poseAdjust: version ${String(raw.version)} is not known`);
  if (raw.space !== 'parent')
    throw new Error(`poseAdjust: space ${String(raw.space)} is not known`);
  if (typeof raw.adjust !== 'object' || raw.adjust === null)
    throw new Error('poseAdjust: no adjust');
  const adjust: PoseAdjustRecord['adjust'] = {};
  for (const [joint, turn] of Object.entries(raw.adjust as Record<string, unknown>)) {
    if (!isNumbers(turn, 4)) throw new Error(`poseAdjust: ${joint}'s turn is not four numbers`);
    const length = Math.hypot(turn[0], turn[1], turn[2], turn[3]);
    if (length < 1e-6) throw new Error(`poseAdjust: ${joint}'s turn has no length`);
    adjust[joint] = [turn[0] / length, turn[1] / length, turn[2] / length, turn[3] / length];
  }
  const record: PoseAdjustRecord = { version: 1, space: 'parent', adjust };
  if (raw.move !== undefined && raw.move !== null) {
    if (typeof raw.move !== 'object') throw new Error('poseAdjust: move is not a record');
    const move: NonNullable<PoseAdjustRecord['move']> = {};
    for (const [joint, by] of Object.entries(raw.move as Record<string, unknown>)) {
      if (!isNumbers(by, 3)) throw new Error(`poseAdjust: ${joint}'s move is not three numbers`);
      move[joint] = [by[0], by[1], by[2]];
    }
    record.move = move;
  }
  return record;
}

/**
 * Bind a record to the joints a layer writes, in the layer's own order.
 *
 * @param record The record ({@link parsePoseAdjust}).
 * @param joints The layer's joints, by name.
 * @param hips The hips' name among them, for the record's move.
 * @returns The turns as arrays, joint by joint: made once, read every frame.
 *
 * @example
 * ```ts
 * import { bindPoseAdjust, parsePoseAdjust } from 'gameable/animation';
 *
 * const record = parsePoseAdjust({ version: 1, space: 'parent', adjust: { Chest: [0, 0, 0, 1] } });
 * if (record !== null) console.log(bindPoseAdjust(record, ['Hips', 'Chest'], 'Hips').count);
 * ```
 */
export function bindPoseAdjust(
  record: PoseAdjustRecord,
  joints: readonly string[],
  hips = 'Hips',
): BoundPoseAdjust {
  const turned = new Uint8Array(joints.length);
  const turns = new Float32Array(joints.length * 4);
  for (let j = 0; j < joints.length; j++) turns[j * 4 + 3] = 1;
  const missing: string[] = [];
  let count = 0;
  for (const [joint, turn] of Object.entries(record.adjust)) {
    const j = joints.indexOf(joint);
    if (j < 0) {
      missing.push(joint);
      continue;
    }
    // (a turn that turns nothing is not laid: the take's own numbers stay to the last digit)
    if (Math.abs(turn[3]) >= 1 - 1e-12) continue;
    turns.set(turn, j * 4);
    turned[j] = 1;
    count += 1;
  }
  const hipsMove = new Float32Array(3);
  const by = record.move?.[hips];
  if (by !== undefined) hipsMove.set(by);
  return { turned, turns, hipsMove, count, missing };
}

/**
 * Lay a joint's turn on a pose read from a take: `q = turn * q`, in place. A joint the
 * record does not turn is left exactly as it is.
 *
 * @param bound The bound record.
 * @param j The joint's place in the list it was bound to.
 * @param q Quaternions, x y z w.
 * @param o The joint's offset into `q`.
 *
 * @example
 * ```ts
 * import { bindPoseAdjust, layPoseAdjust, parsePoseAdjust } from 'gameable/animation';
 *
 * const record = parsePoseAdjust({
 *   version: 1,
 *   space: 'parent',
 *   adjust: { Chest: [0.0262, 0, 0, 0.9997] },
 * });
 * const pose = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1]); // Hips, Chest as a take has them
 * if (record !== null) layPoseAdjust(bindPoseAdjust(record, ['Hips', 'Chest']), 1, pose, 4);
 * console.log(pose[4]); // the chest, turned by the record
 * ```
 */
export function layPoseAdjust(bound: BoundPoseAdjust, j: number, q: Float32Array, o: number): void {
  if (bound.turned[j] === 0) return;
  const t = bound.turns;
  const a = j * 4;
  const ax = t[a];
  const ay = t[a + 1];
  const az = t[a + 2];
  const aw = t[a + 3];
  const bx = q[o];
  const by = q[o + 1];
  const bz = q[o + 2];
  const bw = q[o + 3];
  q[o] = aw * bx + ax * bw + ay * bz - az * by;
  q[o + 1] = aw * by - ax * bz + ay * bw + az * bx;
  q[o + 2] = aw * bz + ax * by - ay * bx + az * bw;
  q[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
