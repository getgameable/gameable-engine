/**
 * The skeletons the character bridge recognises, and what a glTF clip says about itself
 * (`extras.aos`): the part of the bridge with no state.
 */
import {
  HEAD_AIM_DEFAULTS,
  type FootContacts,
  type LocomotionClipMeta,
  type LocomotionIndex,
} from '@gameable/animation';
import type { CreatureBody } from '../aosrigSplat/creature.js';
import type { SomaSkeleton } from '../aosrigSplat/soma.js';
import type { AnimationClip, Object3D } from 'three/webgpu';

/**
 * What a rig calls the bones the animator addresses, and how it shares the aim.
 *
 * Deliberately duplicated from `gameable/aosrig`: this package must
 * not depend on an asset package — a game that ships its own body should not
 * pull `aosrig_v0.glb`'s metadata in to use it — so the two are tested against
 * each other rather than shared.
 */
export interface SkeletonProfile {
  /** Bone the animator reads `bodyPose.rootPos` from. */
  readonly root: string;
  /** Bone head aim measures the look direction from. */
  readonly head: string;
  /** Bones that share the aim, and the fraction each takes. */
  readonly headAim: readonly (readonly [string, number])[];
  /** The foot joints the contact shadow stands on, when the shadows' defaults do not name them. */
  readonly feet?: readonly string[];
}

/** `aosrig_v0`: MHR body joined to a GNM head, 114 joints, `c_`-prefixed. */
export const AOSRIG_PROFILE: SkeletonProfile = {
  root: 'root',
  head: 'c_head',
  // Two joints, not three: aosrig has one neck. The head takes the larger share
  // so the chin leads the turn, which is what reads as "looking", not "leaning".
  headAim: [
    ['c_neck', 0.4],
    ['c_head', 0.6],
  ],
};

/**
 * `aosrig-v2`: SOMA's skeleton, 110 joints (the package format's version 2). Two neck
 * joints and the head share the aim as the studio's package says.
 */
export const SOMA_PROFILE: SkeletonProfile = {
  root: 'Hips',
  head: 'Head',
  headAim: [
    ['Neck1', 0.2],
    ['Neck2', 0.3],
    ['Head', 0.5],
  ],
  feet: ['LeftFoot', 'RightFoot'],
};

/**
 * A creature's profile, from its own skeleton and its body by role: the root joint the clips'
 * root track places, its head (the root when it has none), the look shared down its first neck
 * (half of it over the neck's joints, half on the head; none without a head), and its standing
 * legs' soles for the contact shadow.
 *
 * @param skeleton The creature's skeleton (`kind: 'creature'`).
 * @param body Its body by role (`AosrigSplatBundle.creature`), when the package says.
 * @returns The profile.
 * @example
 * ```ts
 * const profile = creatureProfile(bundle.soma.skeleton, bundle.creature);
 * console.log(profile.headAim); // [['Neck1', 0.25], ['Neck2', 0.25], ['Head', 0.5]] for a lion
 * ```
 */
export function creatureProfile(
  skeleton: Pick<SomaSkeleton, 'names' | 'hips' | 'head'>,
  body: CreatureBody | undefined,
): SkeletonProfile {
  const root = skeleton.names[skeleton.hips];
  const headAt = skeleton.head ?? -1;
  const head = headAt >= 0 ? skeleton.names[headAt] : null;
  const neck = body?.necks[0] ?? [];
  const headAim: [string, number][] = [];
  if (head !== null) {
    const share = neck.length > 0 ? 0.5 / neck.length : 0;
    for (const joint of neck) if (joint !== head) headAim.push([joint, share]);
    headAim.push([head, neck.length > 0 ? 0.5 : 1]);
  }
  const feet = (body?.legs ?? [])
    .filter((leg) => leg.ground && leg.joints.length > 0)
    .map((leg) => leg.joints[leg.joints.length - 1]);
  return {
    root,
    head: head ?? root,
    headAim,
    ...(feet.length > 0 ? { feet } : {}),
  };
}

/** The GNM bone-name table used by GNM packs and retargeted bodies. */
export const GNM_PROFILE: SkeletonProfile = {
  root: 'pelvis',
  head: 'head',
  headAim: HEAD_AIM_DEFAULTS.joints,
};

/**
 * Which skeleton a loaded rig has, probed rather than declared.
 *
 * The manifest says `backend: 'skinned'` and nothing else; making the game
 * author also name their bone convention would be a second thing to get wrong,
 * and the rig itself already knows. `c_head` identifies this rig: the default skeleton has no
 * bone by that name and every aosrig does.
 *
 * @param root The cloned rig root.
 *
 * @returns The profile to configure the animator with.
 */
export function profileFor(root: Object3D): SkeletonProfile {
  return root.getObjectByName(AOSRIG_PROFILE.head) === undefined ? GNM_PROFILE : AOSRIG_PROFILE;
}

/** `extras.aos` on a glTF animation, as the exporter writes it. */
export interface AosClipMeta {
  /** Authored ground speed in metres per second; 0 for idle. */
  readonly speed: number;
  /** Whether the clip loops. */
  readonly loop: boolean;
  /** Whether the clip belongs in the speed-matched locomotion blend. */
  readonly locomotion: boolean;
  /** The clip's forward gait (`walk`, `jog`, `run`, `sprint`), or null. */
  readonly gait: 'walk' | 'jog' | 'run' | 'sprint' | null;
  /**
   * The planted feet's real travel on this skeleton, metres a second, when the clip was
   * read on it (`somaClipFeet`); 0 when unknown. The blend matches speeds to this, so the
   * feet do not slide, and falls back to `speed`.
   */
  readonly travel: number;
  /**
   * When each foot is on the ground over the clip (stated by its file, or read off its
   * feet's height on this skeleton); null when nothing says.
   */
  readonly contacts: FootContacts | null;
}

/**
 * A clip's contacts as `userData.aos.contacts` carries them, or null when they are not two
 * tracks of one length at a frame rate.
 *
 * @param raw The value.
 * @returns The contacts.
 */
function contactsOf(raw: unknown): FootContacts | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const c = raw as Record<string, unknown>;
  const track = (v: unknown): v is ArrayLike<number> =>
    Array.isArray(v) || v instanceof Uint8Array || v instanceof Float32Array;
  if (!track(c.left) || !track(c.right) || c.left.length !== c.right.length) return null;
  if (typeof c.fps !== 'number' || !Number.isFinite(c.fps) || c.fps <= 0) return null;
  return { left: c.left, right: c.right, fps: c.fps, authored: c.authored === true };
}

/** The forward gaits, slowest first. */
const GAIT_NAMES: readonly string[] = ['walk', 'jog', 'run', 'sprint'];

/**
 * Read `clip.userData.aos`, filling in what the exporter left out.
 *
 * `GLTFLoader` copies an animation's glTF `extras` straight into `userData`, so
 * everything in here came from a file and none of it is trustworthy: a string
 * `"1.4"` where a number belongs must not become a NaN blend weight ten layers
 * down.
 *
 * @param clip The clip.
 *
 * @returns The metadata, with `speed: 0`, `loop: true`, `locomotion: false`,
 *   `gait: null`, `travel: 0`, `contacts: null` as the defaults for anything missing or of
 *   the wrong type.
 */
export function aosMetaOf(clip: AnimationClip): AosClipMeta {
  const raw = (clip.userData as { aos?: unknown } | undefined)?.aos;
  const aos = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const speed = aos.speed;
  const loop = aos.loop;
  const locomotion = aos.locomotion;
  const gait = aos.gait;
  const travel = aos.travel;
  return {
    speed: typeof speed === 'number' && Number.isFinite(speed) && speed >= 0 ? speed : 0,
    loop: typeof loop === 'boolean' ? loop : true,
    locomotion: locomotion === true,
    gait:
      typeof gait === 'string' && GAIT_NAMES.includes(gait)
        ? (gait as 'walk' | 'jog' | 'run' | 'sprint')
        : null,
    travel: typeof travel === 'number' && Number.isFinite(travel) && travel >= 0 ? travel : 0,
    contacts: contactsOf(aos.contacts),
  };
}

/**
 * The house names of a package's own locomotion clips: what a version 2 package calls its
 * standing, walking and running clips, and what the blend reads when no clip names a gait.
 */
const HOUSE_LOCOMOTION: readonly string[] = ['idle', 'walk', 'run'];

/**
 * The locomotion blend space a file's animations describe: the forward gaits by speed.
 *
 * The blend takes a clip's speed from its planted feet's real travel on the skeleton it
 * was read on (`travel`), the authored `speed` when that is unknown. Which clips are in it:
 *
 * - the standing clip (speed 0: the first clip tagged locomotion at speed 0, `idle` first);
 * - every clip that names a forward gait (`walk`, `jog`, `run`, `sprint`), when any does;
 * - otherwise the house names (`idle`, `walk`, `run`) among the clips tagged locomotion, so
 *   a shared pack's turns, side steps, crouches, crawls, climbs and swims never enter the
 *   blend (they did: a hero at 4.5 m/s played a side jog mixed with a backward one, at
 *   2 m/s a climb mixed with a swim);
 * - a file with no house names and no gaits: every clip tagged locomotion, as before (the
 *   sample rig's `idle`, `walk`, `run` carry no gait yet).
 *
 * @param clips Every animation in the file.
 * @param url The file, which is what `LocomotionClipMeta.file` records.
 *
 * @returns The index, or null when no clip claims to be locomotion.
 *
 * @example
 * ```ts
 * import { locomotionIndexOf } from 'gameable/host/characters';
 *
 * const index = locomotionIndexOf(gltf.animations, '/aosrig_v0.glb');
 * console.log(index?.clips.map((c) => c.name)); // ['idle', 'walk', 'run']
 * ```
 */
export function locomotionIndexOf(
  clips: readonly AnimationClip[],
  url: string,
): LocomotionIndex | null {
  const tagged = clips
    .map((clip) => ({ clip, meta: aosMetaOf(clip) }))
    .filter(({ meta }) => meta.locomotion);
  if (tagged.length === 0) return null;
  const gaits = tagged.filter(({ meta }) => meta.gait !== null);
  const house = tagged.filter(({ clip }) => HOUSE_LOCOMOTION.includes(clip.name));
  const standing =
    tagged.find(({ clip, meta }) => clip.name === 'idle' && meta.speed === 0) ??
    tagged.find(({ meta }) => meta.speed === 0);
  let chosen: { clip: AnimationClip; meta: AosClipMeta }[];
  if (gaits.length > 0) chosen = gaits;
  else if (house.length > 0) chosen = house.filter(({ meta }) => meta.speed > 0);
  else chosen = tagged;
  const out: LocomotionClipMeta[] = [];
  if (standing && !chosen.includes(standing))
    out.push({ name: standing.clip.name, file: url, loop: standing.meta.loop, speed: 0 });
  for (const { clip, meta } of chosen) {
    if (out.some((c) => c.name === clip.name)) continue;
    out.push({
      name: clip.name,
      file: url,
      loop: meta.loop,
      speed: meta.travel > 0 ? meta.travel : meta.speed,
      ...(meta.contacts ? { contacts: meta.contacts } : {}),
    });
  }
  return out.length === 0 ? null : { clips: out };
}
