/**
 * The loader's hook for a crowd (`crowd.ts`): a character made by `loadGameableCharacter` carries, under this
 * symbol and not enumerated, its runtime, rig and clips, which a crowd draws its copies from.
 */
import type { AosrigSplatRuntime } from '@gameable/character/aosrig';
import type { AnimationClip, Object3D } from 'three/webgpu';

/** The symbol a loaded character carries its crowd hook under. */
export const CROWD_HOOK: unique symbol = Symbol('gameable.crowd');

/** What the hook holds. */
export interface CrowdHook {
  readonly runtime: AosrigSplatRuntime | null;
  readonly rig: Object3D;
  readonly animations: readonly AnimationClip[];
  readonly scale: number;
  /** Free the character's own cloud: a crowd's character is drawn only as copies, and never updated after. */
  releaseOwnCloud(): void;
}
