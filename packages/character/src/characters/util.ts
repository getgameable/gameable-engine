/** The character bridge's stateless helpers: loaders it imports on demand, and small maths. */
import { gameUrl } from '@gameable/assets';
import { Object3D, Quaternion } from 'three/webgpu';
import type { PerspectiveCamera } from 'three/webgpu';
import type { JointOverride } from '@gameable/character';
import type { SkinnedGltf } from './types.js';

/**
 * The slice of `gameable/character`'s `Character` the decoder path drives.
 *
 * Spelled structurally rather than imported so that naming it does not make
 * `Character.ts` — and through it `onnxruntime-web` — statically reachable from
 * this module. The dynamic `import()` in `bootBundle` is the only reference.
 */
export interface BundleCharacter {
  /** The bundle's expression space. */
  readonly expressionSpace: { readonly kind: string; readonly dim: number };
  /**
   * Set the expression, in the bundle's own space.
   *
   * @param weights The weights.
   */
  setExpression(weights: Float32Array): void;
  /**
   * Aim the eyes at a world-space point.
   *
   * @param target The point, or null.
   */
  setLookAt(target: readonly [number, number, number] | null): void;
  /**
   * Pose the body: per-joint rotations by the rig's own joint names.
   *
   * @param pose The pose, or null for none.
   * @param pose.bones Per-joint parent-relative rotations as `(w, x, y, z)`.
   */
  setBodyPose(pose: { bones?: readonly JointOverride[] } | null): void;
  /**
   * Advance the character.
   *
   * @param dt Seconds since the previous frame.
   * @param camera The camera being rendered from.
   */
  update(dt: number, camera: PerspectiveCamera): void;
  /** Release the character. */
  dispose(): void;
}

/** The one `GLTFLoader` the default loader uses, built on first call. */
let gltfLoader: Promise<{ loadAsync(url: string): Promise<SkinnedGltf> }> | null = null;

/**
 * Load a skinned glTF with three's own loader, imported only when one is asked
 * for.
 *
 * No Draco and no KTX2: attaching a decoder would put a second download in
 * front of a path whose selling point is that it needs none. A game with a
 * compressed body passes {@link CharacterBridgeOptions.loadGltf} instead.
 *
 * @param url The URL to load.
 *
 * @returns The scene and its animations.
 */
export async function defaultLoadGltf(url: string): Promise<SkinnedGltf> {
  gltfLoader ??= import('three/addons/loaders/GLTFLoader.js').then(
    ({ GLTFLoader }) =>
      new GLTFLoader() as unknown as { loadAsync(u: string): Promise<SkinnedGltf> },
  );
  const loader = await gltfLoader;
  const gltf = await loader.loadAsync(gameUrl(url));
  return { scene: gltf.scene, animations: gltf.animations };
}

/** `SkeletonUtils`, imported once and only when a body is actually cloned. */
let skeletonUtils: Promise<{ clone(source: Object3D): Object3D }> | null = null;

/**
 * three's `SkeletonUtils`, lazily.
 *
 * It is a `three/addons` module that imports bare `three`, so keeping it out of
 * the eager graph is worth the one `await` per spawn.
 *
 * @returns The module, or the in-flight import of it.
 */
export function loadSkeletonUtils(): Promise<{ clone(source: Object3D): Object3D }> {
  skeletonUtils ??= import('three/addons/utils/SkeletonUtils.js').then(
    (module) => module as unknown as { clone(source: Object3D): Object3D },
  );
  return skeletonUtils;
}

/**
 * The yaw a rotation carries about `+Y`, in radians.
 *
 * Read by rotating the forward axis rather than decomposing to Euler angles, so
 * it is right for any rotation rather than only for one built from a yaw.
 *
 * @param q The rotation.
 *
 * @returns Yaw in radians.
 */
export function yawOf(q: Quaternion): number {
  // q * (0, 0, 1)
  const fx = 2 * (q.x * q.z + q.y * q.w);
  const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
  return Math.atan2(fx, fz);
}

/**
 * Copy an ARKit-52 vector straight through, for a bundle that already speaks it
 * in a longer vector.
 *
 * @param arkit The ARKit-52 vector.
 * @param out The bundle-space vector.
 *
 * @returns Nothing.
 */
export function passThrough(arkit: Float32Array, out: Float32Array): void {
  out.fill(0);
  out.set(arkit.subarray(0, Math.min(arkit.length, out.length)));
}

/**
 * Resolve a path that sits beside a manifest entry.
 *
 * An absolute path or URL is taken as it is; anything else is read relative to
 * the entry's own directory, which is what "the bundle directory contains the
 * pack" means on disk.
 *
 * @param entryUrl The entry's resolved URL.
 * @param path The sibling path from the manifest.
 *
 * @returns A URL the browser can fetch.
 */
export function resolveSibling(entryUrl: string, path: string): string {
  if (path.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(path)) return path;
  const directory = entryUrl.slice(0, entryUrl.lastIndexOf('/') + 1);
  return `${directory}${path}`;
}

/**
 * The file name at the end of a URL, without its query or fragment.
 *
 * `GnmRigBackend` looks its pack up by bundle-relative file name, so the name
 * handed to the constructor and the name `getBytes` answers to must agree.
 *
 * @param url The URL.
 *
 * @returns The last path segment.
 */
export function fileNameOf(url: string): string {
  const clean = url.split('#')[0].split('?')[0];
  return clean.slice(clean.lastIndexOf('/') + 1);
}

/** A get-up's three cures, as the bridge tells them to the get-up layer. */
export interface GetUpCures {
  /** A limb only kept out of the floor is kept over it in height (`'not-just-held'`: only a limb no hold had just let go). */
  handsOverFloor: boolean | 'not-just-held';
  /** Handed back into a walk or a run, a foot that stands stays where it stands until the walk lifts it. */
  feetStay: boolean;
  /** Where the character stands when it is up is worked out from its feet, not its hips. */
  standOverFeet: boolean;
  /** OFF unless asked: a hand the take's file states on the floor is on the floor and the trunk gives. */
  contactFirst: boolean;
}

/** How a get-up lets a move take the body, as a host's `motion.getUps` says it. */
export interface GetUpPace {
  /** `recovered` when the body is up enough to be moved, and a move asked takes it out of the rise. */
  upAndRunning: boolean;
  /** With a move waiting: the most seconds the body stays on the ground. */
  shakeOff: number;
  /** With a move waiting: how many times as fast as performed the rise is played. */
  riseRate: number;
}

/**
 * What a host's `motion.getUps` says of how soon a body that gets up may be moved.
 * `upAndRunning` is ON unless the option is an object that switches it off with `false`;
 * `shakeOff` is 1 second and `riseRate` 1 unless the object names a number (a shake-off
 * under 0 is 0; a rate is kept between 0.5 and 2).
 *
 * @param asked The option as the host gave it.
 *
 * @returns The three.
 */
export function getUpPaceOf(
  asked:
    boolean | string | { upAndRunning?: boolean; shakeOff?: number; riseRate?: number } | undefined,
): GetUpPace {
  const said = typeof asked === 'object' ? asked : {};
  const shakeOff = said.shakeOff;
  const riseRate = said.riseRate;
  return {
    upAndRunning: said.upAndRunning !== false,
    shakeOff: typeof shakeOff === 'number' && Number.isFinite(shakeOff) ? Math.max(0, shakeOff) : 1,
    riseRate:
      typeof riseRate === 'number' && Number.isFinite(riseRate)
        ? Math.min(2, Math.max(0.5, riseRate))
        : 1,
  };
}

/**
 * What a host's `motion.getUps` says of the get-up's cures. Each is ON unless the option is
 * an object that switches it off with `false` (one line a cure: `handsOverFloor: false`,
 * `feetStay: false`, `standOverFeet: false`); `true`, an address, or an object that does not
 * name a cure leaves it on.
 *
 * @param asked The option as the host gave it.
 *
 * @returns The three cures.
 */
export function getUpCuresOf(
  asked:
    | boolean
    | string
    | {
        handsOverFloor?: boolean | 'not-just-held';
        feetStay?: boolean;
        standOverFeet?: boolean;
        contactFirst?: boolean;
      }
    | undefined,
): GetUpCures {
  const said = typeof asked === 'object' ? asked : {};
  return {
    handsOverFloor: said.handsOverFloor ?? true,
    feetStay: said.feetStay !== false,
    standOverFeet: said.standOverFeet !== false,
    contactFirst: said.contactFirst === true,
  };
}
