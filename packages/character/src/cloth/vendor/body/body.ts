/**
 * The interface the rest of the app sees, so the real aosrig GLB and the procedural
 * placeholder are interchangeable. Everything the cloth needs from a body is here:
 * where a named bone is, which capsules approximate the skin this frame, and how to
 * stand still in the rest pose for the dressing phase.
 */

import type { Matrix4, Object3D, SkinnedMesh } from 'three/webgpu';
import type { Capsule } from '../sim/types';

/** What garments/fit.ts measures a body on. */
export interface MeasureSource {
  /** The authored mesh in the bind pose, at the body scale. */
  positions: Float32Array;
  /** Bind-pose world position of a named joint, at the body scale. */
  joint: (name: string) => [number, number, number] | null;
  /**
   * 1 per vertex to measure, 0 to leave out: the arms and hands hang beside the torso in the bind pose and
   * would otherwise join every slab's hull (measured: 232 cm at the waist with them, the hands).
   */
  mask?: Uint8Array;
}

export interface Body {
  /** Added to the scene by the caller. */
  readonly root: Object3D;
  /** Name -> bone object, in hierarchy order (the aosrig names: Hips, Spine1, ...). */
  readonly bones: Map<string, Object3D>;
  /** World matrix of a named bone for the current frame, or null if the rig lacks it. */
  getBoneMatrixWorld(name: string): Matrix4 | null;
  /** World-space collision capsules for the current frame. The array is reused. */
  getCapsules(): Capsule[];
  /**
   * The skinned mesh to collide with in 'Body mesh' mode (the one with the most vertices),
   * or null when there is none — the placeholder body only has capsules.
   */
  readonly skinnedMesh: SkinnedMesh | null;
  /**
   * What the relative fit measures (garments/fit.ts): the body's authored mesh in the bind pose and the
   * bind-pose world position of a named joint, both at the current body scale. Null when the body has no
   * mesh to measure (the placeholder).
   */
  measureSource(): MeasureSource | null;
  /** Uniform scale of the whole body about the floor origin: a stand-in for a differently sized character. */
  setScale(scale: number): void;
  readonly scale: number;
  /**
   * Stop every clip and stand in the BIND pose: the pose the mesh was authored and skinned in (for the
   * aosrig GLB, recovered from the skin's inverse bind matrices; for the placeholder, its neutral stance).
   * Garments are dressed here, legs straight and arms clear, so a clip never starts with a limb outside
   * its sleeve or trouser leg. The body holds this pose until playClip is called.
   */
  restPose(): void;

  readonly clipNames: string[];
  /** Play a clip; with fadeSeconds > 0 it blends in from whatever pose the body holds now (the rest pose after dressing). */
  playClip(name: string, fadeSeconds?: number): void;
  setPaused(paused: boolean): void;
  setSpeed(speed: number): void;
  setSkinVisible(visible: boolean): void;
  setWireframe(on: boolean): void;
  /** Advance the animation and refresh world matrices. */
  update(dt: number): void;
  /** True for the procedural stand-in, so the UI can say so. */
  readonly isPlaceholder: boolean;
  dispose(): void;
}

/** Joints we never want a collision capsule for. */
export function isSkippedJoint(name: string): boolean {
  return (
    name === 'Root' ||
    name.endsWith('End') ||
    name.includes('Twist') ||
    name.includes('Eye') ||
    name.includes('Jaw') ||
    /Hand(Thumb|Index|Middle|Ring|Pinky)\d?$/.test(name) ||
    name.includes('Toe')
  );
}

/**
 * Radius per bone segment, metres, for the fallback capsules we derive from the
 * skeleton when colliders.json has not been exported yet. Keyed by the segment's
 * parent joint with the Left/Right prefix stripped.
 */
const RADIUS_BY_JOINT: Record<string, number> = {
  Hips: 0.14, Spine1: 0.14, Spine2: 0.14, Chest: 0.13,
  Neck1: 0.055, Neck2: 0.055, Head: 0.11,
  Shoulder: 0.07, Arm: 0.05, ForeArm: 0.04, Hand: 0.04,
  Leg: 0.09, Shin: 0.06, Foot: 0.05,
};

export function fallbackRadius(joint: string): number {
  const bare = joint.replace(/^(Left|Right)/, '');
  return RADIUS_BY_JOINT[bare] ?? 0.05;
}
