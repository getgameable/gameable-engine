// A body pose a game solves itself (its own physics, its own fight maths) laid onto a character's skeleton: each
// named joint's rotation and the hips' place, written after the clips and the head aim each frame, so the game's
// numbers are the last word on the body while the face, the blinks and the eyes stay the character's own. Let go,
// the bones go back to what the clips had on them when the game took the body: a bone the clips hold still (one
// their tracks never write) would otherwise keep whatever the game left there, a knocked-out fighter lying down on
// the select screen's turntable.
import type { Object3D } from 'three/webgpu';

/** A body pose a game hands a character: read by reference every frame, so change the numbers in place. */
export interface BonePose {
  /**
   * The joints, by the skeleton's own names (a package's bone names), '' for one the game has and the skeleton does
   * not (a game's own root). Keep the same array: it is bound to the bones once, and a new array binds again.
   */
  readonly names: readonly string[];
  /** Each joint's rotation in its parent's frame, one per name (`x`, `y`, `z`, `w`; three's own quaternions do). */
  readonly rotations: ReadonlyArray<Readonly<{ x: number; y: number; z: number; w: number }>>;
  /** The hips' place on the joint named, in metres as the character is drawn (at its height), or none to leave them. */
  readonly hips?: Readonly<{ joint: string; x: number; y: number; z: number }>;
}

/**
 * Writes a {@link BonePose} onto a skeleton's bones and takes it off again. One per character; the bones are found
 * by name once per `names` array.
 */
export class BonePoseWriter {
  private names: readonly string[] | null = null;
  private bones: (Object3D | null)[] = [];
  private hipsName = '';
  private hipsBone: Object3D | null = null;
  /** The bones as the clips had them when the game took the body; null while the clips have it. */
  private saved: Map<
    Object3D,
    { rotation?: [number, number, number, number]; position?: [number, number, number] }
  > | null = null;
  /** The names given that the skeleton has no bone for (said once, when they are bound). */
  readonly missing: string[] = [];

  /**
   * @param root The skeleton's root (the bones are found under it by name).
   * @param warn Where to say the names the skeleton has no bone for.
   */
  constructor(
    private readonly root: Object3D,
    private readonly warn: (message: string) => void = () => {},
  ) {}

  /** Whether the game has the body now (a pose has been written and not let go). */
  get driven(): boolean {
    return this.saved !== null;
  }

  /**
   * Lay the pose on the bones. Each bone keeps what the clips had on it when first written.
   *
   * @param pose The pose.
   * @param scale How much larger the character is drawn than its rig (the hips are given in drawn metres).
   */
  write(pose: BonePose, scale: number): void {
    if (pose.names !== this.names) {
      if (this.saved !== null) this.release();
      this.bind(pose.names);
    }
    const hips = pose.hips;
    if (hips !== undefined && hips.joint !== this.hipsName) {
      this.hipsName = hips.joint;
      this.hipsBone = this.root.getObjectByName(hips.joint) ?? null;
    }
    if (this.saved === null) this.saved = new Map();
    const bones = this.bones;
    const rotations = pose.rotations;
    const n = Math.min(bones.length, rotations.length);
    for (let i = 0; i < n; i += 1) {
      const bone = bones[i];
      if (bone === null) continue;
      let saved = this.saved.get(bone);
      if (saved === undefined) {
        saved = {};
        this.saved.set(bone, saved);
      }
      if (saved.rotation === undefined) {
        const q = bone.quaternion;
        saved.rotation = [q.x, q.y, q.z, q.w];
      }
      const q = rotations[i];
      bone.quaternion.set(q.x, q.y, q.z, q.w);
    }
    if (hips !== undefined && this.hipsBone !== null) {
      let saved = this.saved.get(this.hipsBone);
      if (saved === undefined) {
        saved = {};
        this.saved.set(this.hipsBone, saved);
      }
      if (saved.position === undefined) {
        const p = this.hipsBone.position;
        saved.position = [p.x, p.y, p.z];
      }
      const s = scale > 0 ? scale : 1;
      this.hipsBone.position.set(hips.x / s, hips.y / s, hips.z / s);
    }
  }

  /** Hand the body back to the clips: the bones as they were when the game took them. */
  release(): void {
    const saved = this.saved;
    if (saved === null) return;
    for (const [bone, original] of saved) {
      const q = original.rotation;
      if (q !== undefined) bone.quaternion.set(q[0], q[1], q[2], q[3]);
      const p = original.position;
      if (p !== undefined) bone.position.set(p[0], p[1], p[2]);
    }
    this.saved = null;
  }

  private bind(names: readonly string[]): void {
    this.names = names;
    this.missing.length = 0;
    this.bones = names.map((name) => {
      if (name === '') return null;
      const bone = this.root.getObjectByName(name);
      if (bone === undefined) {
        this.missing.push(name);
        return null;
      }
      return bone;
    });
    if (this.missing.length > 0) this.warn(`body pose: the skeleton has no bone named ${this.missing.join(', ')}`);
  }
}
