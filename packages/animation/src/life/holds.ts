/**
 * holds — the package's `holds`: parts of the character that stay as captured under every clip.
 *
 * A character whose arms stay as captured (the studio's "Arms stay as captured", on by itself
 * for one captured with both arms crossed, Meg for one) carries in its `character.json`
 * (the package's `holds` field):
 *
 * ```json
 * "holds": { "arms": true, "at": "rest", "joints": ["LeftShoulder", "LeftArm", ...] }
 * ```
 *
 * `joints` is both collar bones and every joint below them, in the skeleton's order. The
 * core holds each at its rest rotation every frame, after the clips are applied, whatever
 * plays: the spine, the neck and the head move as the clips have them and the chest carries
 * the arms as one piece. Until now each game did this itself; the life layer does it now.
 * Pure: no three.
 */

/** A package's holds, read. */
export interface Holds {
  /** The arms are held. */
  arms: boolean;
  /** Where they are held: at the rest (the captured pose). */
  at: 'rest';
  /** The held joints, in the skeleton's order. */
  joints: readonly string[];
}

const isRecord = (x: unknown): x is Record<string, unknown> =>
  x !== null && typeof x === 'object' && !Array.isArray(x);

/**
 * Read a package's `holds`. A package without one, or with one that names no joints, holds
 * nothing (null); a joint name that is not a string is left out.
 *
 * @param raw `character.json`'s `holds`, or undefined.
 * @returns The holds, or null for none.
 *
 * @example
 * ```ts
 * import { readHolds } from 'gameable/animation';
 *
 * const holds = readHolds({ arms: true, at: 'rest', joints: ['LeftShoulder', 'LeftArm'] });
 * console.log(holds?.joints.length); // 2
 * console.log(readHolds(undefined)); // null
 * ```
 */
export function readHolds(raw: unknown): Holds | null {
  if (!isRecord(raw) || !Array.isArray(raw.joints)) return null;
  const joints = raw.joints.filter((j): j is string => typeof j === 'string' && j.length > 0);
  if (joints.length === 0) return null;
  return { arms: raw.arms === true, at: 'rest', joints };
}
