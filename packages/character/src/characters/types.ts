/**
 * The character bridge's public types: its options, what it answers, and the commands' shapes.
 * `createCharacterBridge` (../characters.ts) implements them.
 */
import type { BonePose } from './bonePose.js';
import type { RiderSeatOptions } from './riderSeat.js';
import type { FightContact, FightRequest, FightState } from './fight.js';
import type { FightBounds, FightHit, FightRise } from '@gameable/animation';
import type { HostFightCameraOut, HostFightShot } from '@gameable/wasm-host';
import type {
  ActionAnswer,
  ActionLayer,
  GetUpLayer,
  GetUpStyle,
  ActionRequestOptions,
  ActionTarget,
  AnimationIntent,
  Animator,
  FootGround,
  FootPlant,
  LifeLayer,
  LimbHold,
  MotionLayer,
  MotionStopStyle,
  SeatedFeel,
  SeatedBody,
  SeatedKeepOutField,
  SeatedKeepOutMap,
  SeatedKeepOutSides,
  SeatedMoves,
  SeatedPose,
  SeatedPoses,
  SeatedReference,
  UpperBodyLayer,
} from '@gameable/animation';
import { Object3D } from 'three/webgpu';
import type {
  AnimationClip,
  DirectionalLight,
  PointLight,
  Quaternion,
  Vector3,
  WebGPURenderer,
} from 'three/webgpu';
import type { Engine } from '@gameable/core';
import type { AssetId, Entity, ExpressionSpace, MaterialValue, Quat, Vec3 } from '@gameable/sdk';
import type { CharacterClipEnd, CharacterMotionRequest, HostCharacters } from '@gameable/wasm-host';
export type {
  CharacterClipEnd,
  CharacterMotionRequest,
  CharacterMotionSaid,
} from '@gameable/wasm-host';
import type {
  AosrigCorrectiveState,
  AosrigClothState,
  AosrigHairState,
  AosrigMouth,
  AosrigMouthHiddenState,
  AosrigSplatRuntime,
  BoneMaskChoice,
  CharacterLevel,
} from '@gameable/character';
import type {
  AnimatedGaussianSplat,
  KeyLightEstimate,
  ShadowInfo,
  ShadowPlace,
  ShadowQuality,
} from '@gameable/splat';
import type { LoadOrder, LoadOrderOptions, LoadTicket } from '@gameable/wasm-host';
import type { CharacterRagdoll, HitRequest, LaunchMotion } from '../ragdoll/controller';
import type { AosrigSplatLoadOptions } from '../aosrigSplat/format.js';

/**
 * A parsed skinned glTF: the part of three's `GLTF` this bridge reads.
 *
 * Spelled structurally rather than imported so that a game may inject its own
 * loader — a cache, a fixture, a different container entirely — without
 * `three/addons/loaders/GLTFLoader.js` being reachable from this module at all.
 */
export interface SkinnedGltf {
  /** The default scene, containing at least one `SkinnedMesh`. */
  readonly scene: Object3D;
  /** Every animation in the file, named as the guest will address them. */
  readonly animations: readonly AnimationClip[];
}

/**
 * How an exported character's points follow its bones, on either backend.
 *
 * - `'tsl'` (the default): the character package's TSL passes, built by three for the backend
 *   in use (compute on WebGPU; transform feedback on the WebGL2 fallback).
 * - `'wgsl'`: the WGSL compute deformation (`bound_splat.wgsl`), WebGPU only; on the WebGL
 *   fallback it falls back to `'tsl'` with one warning.
 * - `'webgl-skin'`: the vertex-stage skin sorted in a worker (`createWebglAosrigSplat`), the
 *   path measured on phones without WebGPU; no mouth interior and no shadows.
 */
export type CharacterDeform = 'tsl' | 'wgsl' | 'webgl-skin';

/** Options accepted by {@link createCharacterBridge}. */
export interface CharacterBridgeOptions {
  /** The booted engine, for the asset manifest, the camera and the caps. */
  engine: Engine;
  /** Override a character asset's source URL; a change reloads its visual on the next update. */
  srcOf?: (assetId: string) => string | undefined;
  /**
   * The fight kit's script door: defaults to the set at the engine's `FIGHT_MOTION_URL`,
   * fetched once when the first `setFight` asks. Pass `false` to refuse fighting without fetching a pack,
   * or supply a custom `soma-motion-bin` set with a `fight.strikes` block. `random`: the fight's own
   * random numbers (a seeded sequence replays the same fight); `bounds`: the ring a thrown body meets
   * (the walls' half width, the ropes); `cameraRandom`: the fight camera's random numbers.
   */
  fight?:
    | false
    | { set: string; random?: () => number; bounds?: FightBounds; cameraRandom?: () => number };
  /** The renderer that owns the device. Defaults to `engine.renderer`. */
  renderer?: WebGPURenderer;
  /** Parent for a character whose entity has no object. Defaults to `engine.scene`. */
  scene?: Object3D;
  /** Gaussians reserved per character. Defaults to 32768. */
  capacityPerCharacter?: number;
  /**
   * The fallback skin only: the sink's capacity for a character about to be made, at least its own points (the
   * default). A page that will swap levels in place (`runtime.swapLevel`) sizes it for the heaviest level it means
   * to show without a new runtime (a headset's heroes for 256, say): a level past the capacity takes the fresh
   * runtime instead.
   */
  webglCapacity?: (info: { bundleId: string; entity: Entity; points: number }) => number;
  /**
   * Which of an exported package's optional parts to load and draw: the mouth's inside
   * (teeth.json and its files, mouth_hidden.bin: the teeth splat, the mouth meshes and the
   * mask never exist when off) and the pose corrections (corrective/). Both default to
   * true. Off, nothing of that part is fetched and the character draws as a package
   * without it.
   *
   * `mouthMesh` draws the package's frozen mouth (`mouth.glb`, and for 'textured' its picture
   * on the teeth, gums and tongue) through the lips' opening instead of the teeth's points;
   * default 'off', nothing of it fetched. `mouthTextureSize` puts the picture on the GPU at
   * that side (a phone's 1024) instead of the file's.
   *
   * `sharedClips` (default true): a version 2 package's shared clip pack (`sharedClips` in its
   * character.json, fetched once per page). False skips it, for a game that brings its own
   * clips (the manifest's `rig.clips`); the package's own clips and house names still play.
   */
  extras?: {
    mouth?: boolean;
    corrective?: boolean;
    mouthMesh?: 'off' | 'plain' | 'textured';
    /** Build a shadow caster from a creature's points if its package has no body mesh. Defaults to true. */
    pointsBodyShadows?: boolean;
    /**
     * Strand hair, when an exported character's package carries it (`hair/`): its hair rows ride the
     * simulated strands (bone slots after the rig's joints, moved each frame). On by default; false draws the
     * hair as captured, skinned to the rig.
     */
    hair?: boolean;
    /**
     * The cloth, when an exported character's package carries it (`cloth/`): its garments simulated on the
     * character, its points riding them, the character's own rows under them drawn at opacity 0. On by default;
     * false draws the clothes as captured.
     */
    cloth?: boolean;
    /**
     * Keep an exported character's head and skeleton files after it is built, for a later
     * {@link CharacterBridge.upgrade} to the full copy of the same character, which shares them (about 45 MB
     * held until then). Off by default.
     */
    keepSharedFiles?: boolean;
    mouthTextureSize?: number;
    /**
     * How the frozen mouth looks when drawn without its picture: 'studio' (the default) or its alias 'parts' (the teeth, gums and tongue in their own colours, lit as the studio lights them) or
     * 'engine' (the lighter, evenly lit colours of the earlier engine).
     */
    mouthLook?: 'studio' | 'parts' | 'engine';
    sharedClips?: boolean;
    /**
     * How every exported character's points are drawn, over the manifest's `rig.look` and the package's own
     * `look`: `'size-aware'` (nothing asked: the default, chosen by eye against the other looks; the engine's
     * soft point while a point is small on screen, the studio's once large, blended across a band), `'engine'`
     * (three's own 2-sigma point with the small-point fade, the line before), `'studio'` (the Gameable studio's own
     * point: a small point keeping its whole opacity, 2.83 sigma, points under 2 pixels across not drawn) or
     * `'full-opacity'` (the small-point rule alone).
     */
    pointShape?: 'engine' | 'studio' | 'full-opacity' | 'size-aware';
    /**
     * The splat kernel by the splat package's own name, an alias of `pointShape`: `'studio'` is the Gameable
     * studio's kernel (`pointShape: 'studio'`), `'three'` three's own (`pointShape: 'engine'`). `pointShape`
     * wins when both are given.
     */
    kernel?: 'three' | 'studio';
    /**
     * Where every exported character's colours add up, over the manifest's and the package's `look`: `'stored'`
     * (nothing asked: the default, chosen by eye against the other looks; in the file's own space on the engine's
     * splat layer, as the studio adds them; measured +2.7 dB on a head close-up against the training renderer, the
     * washed-out hair gone) or `'linear'` (in linear light, straight into the frame, the line before). `'stored'`
     * needs the engine's layer (`renderer.splatBlend` not `'linear'`, as by default) to take effect.
     */
    blend?: 'stored' | 'linear';
    /**
     * Keep every exported character's rest centres and groups on its points (16 bytes a point), so a game can give
     * its points a hook (`entryOf(e).splat.setPointHook`): the studio's forming, a dissolve, a hit. Off by default:
     * nothing is kept and nothing changes.
     */
    pointHooks?: boolean;
    /**
     * Give every exported character's points a surface direction at load (from the meshes they ride on), so the
     * splat's lighting (`entryOf(e).splat.setEnvironmentLighting`: a sun, lamps, the surrounding light) falls on
     * skin and cloth evenly. Off by default: nothing is read, loading is as before, and a character nobody lights
     * draws as stored. On, loading takes about 2.5 s longer for 336,000 points on a desk (in slices between
     * frames), until the studio's packages carry the directions themselves.
     */
    lighting?: boolean;
  };
  /**
   * How an exported character's points follow its bones (see {@link CharacterDeform}). Defaults
   * to `'tsl'` on both backends.
   */
  deform?: CharacterDeform;
  /** Head placement relative to the entity's origin, in metres. Defaults to `[0, 0.6, 0]`. */
  headOffset?: readonly [number, number, number];
  /** Object-space height the head is fitted to, in metres. Defaults to 0.35. */
  headHeight?: number;
  /**
   * Try the decoder path — `loadCharacterBundle` plus `createCharacter` — for a
   * bundle that is not a bare GNM pack. Defaults to **false**.
   *
   * It is off by default because deciding costs a `scene.json` fetch against a
   * directory that, for every bundle shipped today, is not there: a 404 on
   * every NPC spawn, which every e2e suite in this repository treats as a
   * failure. Turn it on once a bundle with branches is in your manifest.
   */
  decoders?: boolean;
  /**
   * Load a skinned glTF/GLB. Defaults to one lazily imported `GLTFLoader`.
   *
   * The default has no Draco and no KTX2 decoder attached — the rig this path
   * was built for is 3 MB of plain glTF, and a decoder is a second download on
   * a path whose whole point is not needing one. Pass your own loader when your
   * body is compressed, or to serve the file from somewhere else entirely.
   *
   * The bridge caches the returned promise per URL and clones the scene per
   * spawn, so this is called once however many characters share the file.
   *
   * @param url The resolved URL of the manifest entry's `src`.
   *
   * @returns The scene and its animations.
   */
  loadGltf?: (url: string) => Promise<SkinnedGltf>;
  /**
   * The `fetch` an exported character's (`aosrig-splat`) files go through, for characters kept
   * on a private store: `createAamResolver(client).fetch` from `gameable/aam` adds the
   * asset manager's key to its own URLs only. Defaults to the global `fetch`. Under the loading
   * order (`loading`, on by default) the order's own fetch goes out through this one.
   */
  fetch?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  /**
   * With `loading.stillFirst`: the first part of a package's points, by the package's `character.json` address (a
   * packed points file of its own: the studio's published page names one in its lookup, `packages.<level>.first`).
   * It is drawn still before the whole points, which take its place the moment they are in. Null or absent: none.
   */
  firstPoints?: (descriptorUrl: string) => { src: string; sha256: string; count: number } | null;
  /**
   * Build a character's drawing (the card's programs) behind the loading
   * screen, before it is called ready, so its first sight never freezes the
   * picture. On by default; `false` builds on the first draw as before.
   */
  buildAhead?: boolean;
  /**
   * Loading by order (`loading.ts`): every exported character's files go
   * through one ordered, counted `fetch`, the first character first (the
   * game's `order`, or the spawn order), a character's light copy
   * (`rig.light` in the manifest) before its full one, the place after the
   * first character (`bridge.loading.placeTurn()`), with a progress report.
   * On by default; `false` fetches everything at once as before.
   * `fullCopies: false` (a phone) draws a character's light copy and stops.
   * `stillFirst: true` draws an exported character's points still the moment they are in (fetched first and alone),
   * then the posed character in their place once its head, bindings and clips are in and built: the studio's order
   * (webapp/src/studio/characterParts.ts). The progress says it (`stillAt`).
   */
  loading?: (LoadOrderOptions & { fullCopies?: boolean; stillFirst?: boolean }) | false;
  /**
   * Where warnings go. Defaults to `console.warn`, once per distinct message.
   *
   * @param message What went wrong.
   */
  warn?: (message: string) => void;
  /**
   * Told when a character's own load fails for good (its bundle, its rig, its head pack or its
   * splats did not load or did not fit): the character stays a placeholder. A warning about an
   * optional part is not this. A host that retries a load should key on this, never on `warn`.
   */
  onLoadFailed?: (info: { entity: Entity; bundleId: string; message: string }) => void;
  /**
   * Where `say()` lines go. Defaults to `console.log`.
   *
   * @param message The line, already prefixed with the entity.
   */
  log?: (message: string) => void;
  /** Optional speech player; stream/audio ownership remains entirely host-side. */
  speech?: {
    say(entity: Entity, text: string, audio?: AssetId, visemes?: string): void;
    stop(entity: Entity): void;
  };
  /**
   * Shadows for exported (`aosrig-splat`) characters: each one's shadow on the place it stands
   * in, the place's shadow on it and a contact shadow under its feet, from a key light read
   * from the scene (the place's light probe, panorama or own gaussians, else the light in the
   * character's own colours). Nobody places a light. A level (`'off'`, `'contact'`, `'simple'`,
   * `'soft'`), `'auto'` (the default: soft on a computer, simple on a phone, contact on a
   * small-memory phone) or `false` for none at all. Change it later with
   * `bridge.shadows.setQuality()`.
   */
  shadows?: ShadowQuality | 'auto' | false;
  /**
   * On the WebGL fallback (no WebGPU), draw exported (`aosrig-splat`) characters moving: the
   * TSL passes as transform feedback (`deform: 'tsl'`, the default) or the fallback skin
   * (`deform: 'webgl-skin'`: skinned in the vertex stage, sorted in a worker); no mouth interior
   * and no shadows there either way. The default. `false` keeps the placeholder there, as
   * before exported characters drew on WebGL at all.
   */
  webglFallback?: boolean;
  /**
   * The life of an exported character (a version 2 package): the breath, a shift of weight
   * over planted feet, glances away and back, the head and the eyes following the person (the
   * camera, or whatever `look-at` names) by the package's own Life setting, blinks by it, the
   * package's holds. On by default; `false` leaves every character to its clips and the plain
   * head aim. A game turns one character's life off or on later through its animator
   * (`entryOf(entity).animator.life.setOn(false)`).
   */
  life?: boolean;
  /**
   * The Life setting every exported character runs on, in place of its package's own: the
   * studio's words as a published page's lookup carries them (`life`: on, level, variation,
   * follow, lookUp, blink...; `readLifeSetting` reads them; the engine package's `character.json`
   * does not carry the setting, the lookup does). Absent: the package's `life`, else the defaults.
   */
  lifeSetting?: unknown;
  /** Dense blink rows for the fallback face mapper when no fitted face table is usable. */
  blinkRows?: AosrigSplatLoadOptions['blinkRows'];
  /**
   * A version 2 package's `idle` is a copy of the shared pack's standing clip, whose hips
   * stand at the neutral body's height and whose head bows. On by default, the engine plays
   * the character's OWN idle instead: its captured stance, the hips at their rest height,
   * the feet where the stance puts them, with that clip's motion laid over the upper body
   * (`ownIdleClip`). `false` plays the package's idle as it comes. Either way the shared
   * pack's own name (`ual_idle`) plays the clip as made.
   */
  ownIdle?: boolean;
  /**
   * How an exported character (a version 2 package) walks and runs.
   *
   * - `feetOnFloor` (default true): every clip that moves the feet is placed so its planted
   *   feet stand on the character's own floor, at the height its feet stand at rest, instead
   *   of where the neutral body's root put them (8 to 13 cm under a hero's rest, so a hero
   *   sank the moment it moved). Off, the package's root placement as it comes.
   * - `set`: the URL of a `soma-clips` file holding a locomotion set (the supplied
   *   clips, called by `gameable/animation`'s `LOCOMOTION_CLIP_NAMES`: walk, jog, run,
   *   sprint, turns, side steps, a start, a stop, a jump, each gait clip naming its
   *   `gait`), loaded for every exported character and taking the place of the package's
   *   copies of the same names, so the walk blend reads one set with one phase. Absent
   *   (or `'package'`), the package's own `idle`, `walk` and `run` play in the blend, as
   *   before. A package whose animation intent says its clips are `included` keeps its
   *   own under either setting.
   * - `footPlant` (default false: off until judged): while a character walks or runs, a foot
   *   its clips' contacts say is down is held where it landed, on the ground under it (a ray
   *   on the engine's physics, so slopes and steps are stood on; the flat floor under the
   *   character without a physics world), its leg solved, the pelvis lowered when a leg
   *   cannot reach, and every landing said: an `anim-event` named `step` on the clip
   *   `left-foot` or `right-foot`. Released at once while the physics body reacts to a
   *   hit. `true`, or an object: `ground` to say the ground's height yourself (a host
   *   without physics), `mask` for what the ray stands on (collision layer bits; the
   *   default layer and static geometry by default). One character's switch later:
   *   `entryOf(entity).footPlant.on`.
   */
  locomotion?: {
    feetOnFloor?: boolean;
    /** `'package'` (the default), or the URL of a `soma-clips` file. */
    set?: string;
    /** Hold the feet where they land and stand them on the ground. Off by default. */
    footPlant?: boolean | { ground?: FootGround; mask?: number };
  };
  /**
   * Every exported character's physics body: its parts as bodies on the engine's physics
   * (the `physics` service, when the engine has it), led by the animation while it stands,
   * let go by {@link CharacterBridge.hit} (a small hit flinches and recovers, a big one
   * falls and stays down, a push shoves), blended back by {@link CharacterBridge.recover}.
   * On by default; `false` builds none. `layer` and `mask` say what the parts are and
   * what they collide with (bitsets as `add-body` takes them; the defaults: the `debris`
   * layer, colliding with the default layer, static geometry, pickups and other debris,
   * never with a walking capsule).
   */
  ragdoll?: boolean | { layer?: number; mask?: number };
  /**
   * The movement system for exported characters (version 2 packages), ON BY DEFAULT: a
   * character with a motion set is moved by matching whole takes of a performer (standing,
   * moving off, walking, running, turning, slowing, stopping) to the velocity and facing
   * the game gives it (`set-character-state`), so a start, a stop and a turn are the
   * performer's own, joined by an inertial blend, and its feet are held where they land.
   *
   * Which set: the package's own when it carries one (`motion` in its `character.json`, or
   * the manifest's `rig.motion`), laid over the engine's shared set (`shared`), which gives
   * every part (module) the package's own does not; a character with no set of its own
   * moves by the shared one alone; a character for which no set can be found moves exactly
   * as before (the walk blend), said once in the console.
   *
   * Loading by order: the character stands and idles as before at once; its set comes
   * after, is read and its table built on a thread of its own, and the takes take the body
   * over by an inertial blend when the table is ready (the standing and walking parts
   * first, the rest behind them).
   *
   * `false` turns the whole system off for the game: every character moves as before. A
   * game says the same in its definition (`features: { characters: { motion: false } }`),
   * and one character's manifest entry can (`rig: { motion: false }`).
   */
  motion?:
    | false
    | {
        /**
         * The set every character starts on, instead of its own and the shared one: a name
         * in `sets`, or the address of a motion set file (`soma-motion` text or the compact
         * `soma-motion-bin`).
         */
        set?: string;
        /**
         * Named sets (a name to the address of its file: one for each kind of game, say),
         * picked by name with {@link CharacterBridge.setMotionSet} or the guest's
         * `character.motion(entity, { set })`. `'own'` and `'shared'` are always names.
         */
        sets?: Readonly<Record<string, string>>;
        /**
         * The shared set's address; the engine's own (`EVERYDAY_MOTION_URL` of
         * `gameable/animation`) by default. `false`: no shared set (only characters that
         * carry their own are moved by the system).
         */
        shared?: string | false;
        /** How hard the search follows the request, 0 to 1 (default 0.6). */
        responsiveness?: number;
        /** How far the drawn character may leave the entity's place to move as the take does, 0 to 1 (default 0.6). */
        naturalness?: number;
        /**
         * Whether the take carries the walker (default true): a `move-character` for a
         * character under the system moves its body over the ground at the take's own
         * speed, so nothing slides and a start or a stop takes the time the performer
         * took. `false`: the body moves exactly as the game asks, and the feet keep up as
         * they can. One character's own: `character.motion(entity, { carry })`.
         */
        carry?: boolean;
        /**
         * Hold the feet where they land while the takes have the body (default true: the
         * foot hold is on with the system). `false` leaves the feet to the takes alone.
         */
        footPlant?: boolean;
        /**
         * The feel pass on a walk to a spot (default off: a walk is, to the last bit, as it
         * was): what the walk itself drives eased and given weight, never a performed take.
         * `true` for all of it, or its four parts by name, each on unless put off: `steer`
         * (the turn toward the spot eases in and out, the head and chest lead the hips, a
         * run leans into its curve), `pace` (the speed asked rises and falls eased),
         * `settle` (the body comes back over its feet on a spring, the chest after the
         * hips), `facing` (the head goes first to where a turn on the spot will have it
         * face; a small facing is taken up eased).
         */
        feel?: boolean | { steer?: boolean; pace?: boolean; settle?: boolean; facing?: boolean };
        /**
         * The parts of a set to load, by its takes' `module`: `['idle', 'walk']` for a character
         * that only walks (a presenter, a character in a room), `['idle', 'run']` for one that
         * only runs, both with `'blend'` for one that goes from one to the other. Absent: every
         * part but `actions`, the standing and walking parts first.
         */
        modules?: readonly string[];
        /**
         * What the character stands on at rest. `'own'` (the default): its own captured stance
         * (its own idle, with its idle adjustment when it has one): nothing changes a
         * character's rest pose by itself; the body eases into the take inside the move-off
         * and settles back into its own stance at a stop. `'set'`: the set's own standing (the
         * performer's), so standing and the first step are one performance.
         */
        standing?: 'set' | 'own';
        /**
         * How a walk and a stand are stood on the floor: which height the hips are drawn at
         * while a take has the body (`buildMotionTable`'s `stand`). No joint is touched by
         * it, and a run's flight is not either. `'middle'` (the default; left out is the
         * same, to the last number): by the middle of the ankle and the ball joints of the
         * feet the set marks down, which has the heel's tip under the floor through a heel
         * strike. `'sole'`: on the character's own lowest sole point of those feet (the
         * ball of the foot or the heel's tip). `'bearing'`: on her lowest sole point (the
         * toe's end too) of every foot that bears, from the frame a point of its sole is
         * down to the frame its toes leave, whatever the set's marks say: the body is held
         * down over the rear foot while it rolls onto its toes; where the two feet do not
         * agree about the floor it goes from the rear toes to the front heel while both
         * bear, and each foot keeps a share of the difference.
         */
        stand?: 'middle' | 'sole' | 'bearing';
        /**
         * How a take's ankle and toe turns are laid on a character's feet
         * (`buildMotionTable`'s `feet`). `'performed'` (the default; left out is the same,
         * to the last number): the performer's joint turns as they stand, which tilts the
         * sole of a character whose foot joint rests turned otherwise than the performer's
         * flat foot (a skeleton made on a raised heel, a shoe): toes up on every frame, no
         * heel-off. `'own'`: the same turns laid on the character's OWN stand's sole (its
         * rig's rest), by one fixed turn a foot joint: where the performer's foot lies flat
         * the character's sole lies as in its own stand; the roll of the step and where the
         * feet point stay the move's. A character's walk and run takes only: actions,
         * get-ups and moves from the seat play their feet as before.
         */
        feet?: 'performed' | 'own';
        /**
         * How straight a leg the foot hold solves may be (the foot hold's `legs`). `'bent'`
         * (the default; left out is the same, to the last number): never over 0.995 of its
         * length, so a leg the move has straighter is bent a little as soon as the hold
         * moves it and the pelvis is lowered by what that takes: once a walking step, for
         * the front leg just before its heel lands, the hips dip about 4 mm. `'performed'`:
         * where the move has a leg straighter than 0.995, as straight as the move has it at
         * that moment and no straighter: the knee is bent no more than the move bends it
         * and the pelvis is not lowered for it. A leg is never made longer than its bones.
         */
        legs?: 'bent' | 'performed';
        /**
         * The pace of a turn on the spot, where the set marks its turns by pace: `'quick'`
         * (the default: a game that turns a standing character's facing itself, under a
         * stick) or `'easy'` (unhurried: a character in a room). A set that marks no turns
         * is not touched by it.
         */
        turn?: 'quick' | 'easy';
        /**
         * Whether the quick turning starts a set states (a take's `turnStart`) are chosen
         * by the angle asked: a standing character asked a velocity well off its facing
         * moves off by the stated start whose turn serves the way, and a walk sent to a
         * spot counts such a start a little beyond its own turn. Default false: starts are
         * chosen as before. A set that states none is not touched by it.
         */
        turnStarts?: boolean;
        /**
         * `false`: read the sets and build their tables on the page's own thread (it stops
         * for each); a function: how to start the sets' thread. Default: the engine's own
         * thread wherever the page can start one.
         */
        worker?: false | (() => Worker);
        /**
         * Actions (a hurdle, a jump: the `actions` a set's file states beside its takes).
         * With `true`, a set is read with its `actions` part, and a character can be asked
         * to do one, at an object when it needs one ({@link CharacterBridge.doAction}, the
         * guest's `character.do`): the way in is chosen by its feet and the distance, the
         * take is fitted to the real object, the time in the air is gravity's, and what
         * happens is said as `motion` records in {@link CharacterBridge.clipEnds} (the
         * game's `motion-event`s). A character whose physics body takes a small hit stays
         * in its action (only a fall ends it). Its actions come with its motion set, after
         * it stands: asked before, a request is refused as `not-available`. Off by default:
         * nothing of a character's movement changes without it, and the bridge then has no
         * `doAction`.
         */
        actions?: boolean;
        /**
         * A performed get-up for a character that has fallen (a take of a body getting up,
         * from the `getups` part of a motion set). Off by default: {@link
         * CharacterBridge.recover} then blends the lying body back into its animation, as
         * before. `true`: the get-ups of the shared set (`shared`). An address: the get-ups of
         * that file (`soma-motion` text or the compact form). An object: the same, with the
         * style (`'ordinary'`, the default, or `'quick'`: a spring straight back onto the
         * feet, when the set has one for how the body lies). With it, `recover` reads how the
         * body lies (on its back, its front or a side), plays the take whose lying pose is
         * nearest (turned to lie over the body, eased in over a blend as long as its furthest
         * point travels, hands and feet held where they push on the floor), and hands the
         * body back standing in its own stance where it got up: the entity is brought there
         * through {@link CharacterBridge.stepWalks}, and a `motion` record of kind
         * `'arrived'`, name `'get-up'` says where it stands. A body no take fits (it lies on
         * a side the set has no take for) is blended back as before. Only on a character the
         * movement system moves; a set without a `getups` part changes nothing.
         *
         * A get-up has three cures, each ON by default; the object switches one off with
         * `false`, one line each (`handsOverFloor: false`, `feetStay: false`,
         * `standOverFeet: false`; with all three off every frame is drawn as before there
         * were any). `handsOverFloor`: a hand or a foot that is only kept out of the floor is
         * kept over it in height from the first frame, instead of eased onto the floor (at
         * the push-off of the get-up from the front a hand is otherwise drawn a few
         * centimetres under the floor for a moment); `'not-just-held'` does so only for a
         * limb no hold had just let go. `feetStay`: while the body is handed back into a
         * walk or a run, a foot that stands on the floor stays where it stands until the
         * walk lifts it, instead of being drawn across the floor from the get-up's wide
         * stance into the walk's (a body that is left standing is handed back as without
         * it); the hand-back can last a few tenths of a second longer, until the feet are
         * let go. `standOverFeet`: where the character stands when it is up is worked out
         * from where the get-up leaves its feet, not its hips, so the stance it is handed
         * back to stands over the feet (a body left standing too); it stands up to a hand's
         * width from where it stands without it, and a walk to a spot asked out of the
         * get-up can arrive a few tenths of a second apart.
         *
         * `contactFirst`, OFF unless `true` (off, every frame is drawn as before): a hand
         * the take's file states on the floor is ON the floor and the trunk gives, never the
         * arm's reach: where the read has the shoulder higher than the arm is long the trunk
         * leans, eased, until the shoulder is within the arm's reach of the hand's place (40
         * degrees at most), and the hand is not let go for the gap; where the pose has a
         * stated hand or an elbow under the floor the whole body comes up until it is not.
         *
         * Up and running, ON by default (`upAndRunning: false` switches it off, one line:
         * `recovered` then comes when the take has played to its last frame, a walk asked
         * before that is refused `busy`, and every frame is drawn as before there was such
         * a thing). With it: `recovered` comes when the body is up enough to be moved (its
         * hips at 85 % of where they stand, its feet on the floor), before the take's last
         * frame. A move asked from then on takes the body out of the rise: a walk to a spot
         * ({@link CharacterBridge.walkTo}) or a speed ({@link CharacterBridge.setState}):
         * the legs go to the walk or the run over feet that stay where they stand, and the
         * rest of the take plays on over the trunk, the arms and the head while it dies
         * away; there is no standing pose in between. A walk to a spot asked BEFORE that
         * (in the same step as `recover`, say) is taken and kept, and begins the moment the
         * body is up; a speed asked since the get-up began does the same. And while a move
         * waits so, the part of the take on the ground (lying, propping up, a shake of the
         * head) lasts no longer than `shakeOff` seconds from the asking (default 1; 0: none
         * of it), and the rise is played `riseRate` times as fast as performed (default 1;
         * 0.5 to 2). A get-up nothing is asked of plays to its last frame exactly as
         * without it; the motion record `'arrived'`, name `'get-up'`, still says when the
         * get-up has handed the body back (its last frame, or the moment a move took it).
         */
        getUps?:
          | boolean
          | string
          | {
              set?: string;
              style?: GetUpStyle;
              handsOverFloor?: boolean | 'not-just-held';
              feetStay?: boolean;
              standOverFeet?: boolean;
              contactFirst?: boolean;
              upAndRunning?: boolean;
              shakeOff?: number;
              riseRate?: number;
            };
        /**
         * Performed moves from the seat (a kick, a punch, a grab, a throw, a reaction to a
         * hit, on a character that sits on something: {@link CharacterBridge.seat}). The
         * address of a set file (`soma-motion` text or the compact form) whose part
         * `riding` holds the seated takes, each with its own `seated` block (the limb, the
         * strike frame, a throw's let-go frame, the reach to a target). It is a set of its
         * own, read beside the set the character moves by and never laid into it (a take
         * added to that set changes what its search chooses). With it the bridge has
         * {@link CharacterBridge.seatedMove}; a character's seated takes come after it
         * stands. `true` reads the engine's own riding set (`RIDING_MOTION_URL` of
         * `gameable/animation`: a kick, a punch, a grab and a throw, the reactions to a blow).
         * Left out: nothing is read, the bridge has no such call, and a seated character is
         * posed exactly as before.
         */
        riding?: string | true;
      };
}

/**
 * A character's own measures, read off its rig and its points at rest, in metres above the
 * floor it stands on. What a framing is built from (the bridge's `framing` helpers): the
 * eyes' height, the head's top from the joints, the crown of its own points (hair and all),
 * the hips, and the whole height.
 */
export interface CharacterMeasures {
  /** The eyes' height (both eye joints), or the head joint plus 0.07 for a rig without them. */
  eyeY: number;
  /** The head joint's height. */
  headY: number;
  /** The top of the head from the joints (`HeadEnd`), or the head joint plus 0.17. */
  headTopY: number;
  /** The highest of the character's own points (its hair and hat included), or `headTopY`. */
  crownY: number;
  /** The hips' height at rest. */
  hipsY: number;
  /** Where the hips stand at rest across and along, metres from the character's origin. */
  hipsX: number;
  hipsZ: number;
  /** The feet's height at rest (the ankle joints' average). */
  feetY: number;
  /** Floor to crown. */
  stature: number;
  /** How wide the character's points reach across, metres (its widest, for a framing's width). */
  width: number;
}

/**
 * The shadows of the characters a bridge draws, and of the places they stand in.
 *
 * Usable at once: a level or a place given before the first character loads is kept and
 * applied when it does. Places the splat service adds (`engine.get('splat').add`) receive by
 * themselves; one added by hand is announced with `addPlace`.
 */
export interface CharacterShadows {
  /** The level in use (`'off'` when shadows are switched off or there is no WebGPU). */
  readonly quality: ShadowQuality;
  /** What the shadows are doing (which source chose the light, its direction), or null before the first character. */
  readonly info: ShadowInfo | null;
  /**
   * Change the level; `'auto'` picks by device.
   *
   * @param quality The level.
   * @returns Nothing.
   */
  setQuality(quality: ShadowQuality | 'auto'): void;
  /**
   * A place added by hand: its gaussians receive, its collider shadows the characters, its
   * panorama or light probes tell where the light comes from.
   *
   * @param splat The place's gaussians (an `AnimatedGaussianSplat`).
   * @param place Its collider, panorama or light probes.
   * @returns Nothing.
   */
  addPlace(splat: AnimatedGaussianSplat, place?: ShadowPlace): void;
  /**
   * Stop a place receiving.
   *
   * @param splat The place's gaussians.
   * @returns Nothing.
   */
  removePlace(splat: AnimatedGaussianSplat): void;
  /**
   * Set the key light yourself, or null to read it from the scene again.
   *
   * @param light The light, world space.
   * @returns Nothing.
   */
  setKeyLight(light: KeyLightEstimate | null): void;
  /**
   * Let a mesh (or every mesh under a group) cast: a prop, a door, a mesh character. It shades
   * the places from their shadow sources or key light, as the characters' rig meshes do. A splat
   * casts through a mesh built once from its gaussians, and stops receiving these shadows itself.
   *
   * @param object The mesh or group.
   * @returns Nothing.
   */
  addCaster(object: Object3D): void;
  /**
   * Stop a mesh casting.
   *
   * @param object What was given to `addCaster`.
   * @returns Nothing.
   */
  removeCaster(object: Object3D): void;
}

/**
 * The light every exported character is drawn under: far lights, lamps and the surrounding
 * light. The lights are three's own objects and stay live: move, recolour or dim them any frame
 * and the characters follow, with nothing rebuilt.
 */
export interface CharacterLight {
  /**
   * Far lights (a sun, a moon), up to four, each lighting from its `position` toward its
   * `target`. The first is the key: the characters' shadows fall away from it, and a shadow
   * darkens its share alone.
   */
  readonly suns?: readonly DirectionalLight[];
  /** Lamps, up to sixteen. */
  readonly lamps?: readonly PointLight[];
  /**
   * The surrounding light: one even colour (linear), or the nine RGB coefficients of a place's
   * light probe (three's `SphericalHarmonics3` order, world space). Defaults to a dim even grey,
   * `[0.3, 0.3, 0.3]`.
   */
  readonly ambient?:
    readonly [number, number, number] | readonly (readonly [number, number, number])[];
  /** How far light wraps past a surface's edge, 0 to 1. Defaults to 0.3, which suits skin and cloth. */
  readonly wrap?: number;
  /** The share of each character's stored colours kept unlit, 0 to 1. Defaults to 0. */
  readonly stored?: number;
  /**
   * Take the surrounding light from the light probe grid of the place a character stands in
   * (its splat's `assets.json` entry's `lightProbes`), easing to `ambient` outside every grid.
   * Suns and lamps are unchanged. Defaults to true.
   */
  readonly probes?: boolean;
}

/**
 * The exported characters' lighting. Nothing is lit until {@link CharacterLighting.set} is
 * called: a character then draws in its stored colours, as it always has. Create the bridge with
 * `extras: { lighting: true }` so every character's points carry their surface directions;
 * without it the directions are guessed and skin lights unevenly.
 */
export interface CharacterLighting {
  /** The light in force, or null when the characters draw as stored. */
  readonly light: CharacterLight | null;
  /**
   * Light every exported character, those spawned later included, or pass null to draw them as
   * stored again. Call it when the set of lights changes, not every frame: the lights
   * themselves are live.
   *
   * @param light The lights, or null.
   * @returns Nothing.
   */
  set(light: CharacterLight | null): void;
}

/** One `spawn-character`, as the adapter hands it over. */
export interface CharacterSpawnRequest {
  /** The entity the character belongs to. */
  entity: Entity;
  /** Bundle handle the guest named. */
  bundle: AssetId;
  /** The entity's own object. Defaults to the bridge's `scene`. */
  parent?: Object3D;
  /**
   * World position the guest spawned the character at: a place in the WORLD, never an
   * offset inside `parent`. Whatever lies between it and where `parent` stands at the spawn
   * is kept as the character's place inside that object for good (the adapter's entities
   * are spawned at their own place: none). A host that moves and turns `parent` as the
   * character's own place states that object's place here; one that states another is told
   * so in the console, once.
   */
  position: Vec3;
  /** World rotation the guest spawned the character at. */
  rotation: Quat;
  /**
   * Metres from the entity's origin down to the floor, as a signed offset.
   *
   * An entity's transform is its physics body's CENTRE; a skinned body's own
   * origin is between its feet. `createEngineAdapter` computes this from the
   * `add-body` shape and it is what stops a character hovering a metre in the
   * air. Defaults to 0, which is right for a head-only character.
   */
  groundOffset?: number;
  /** Whether a query body belongs to this entity; read live as bodies change. */
  ownsBody?: (body: number) => boolean;
  /**
   * The character's real height, metres, floor to the crown of its own points: it is drawn at
   * that height (its points, joints, physics body, shadow and measures scaled together, from
   * the floor between its feet). Overrides the manifest's `rig.height`; absent: that, else as
   * exported. Exported characters only.
   */
  height?: number;
  /**
   * The bone mask this character is made with ('all', 'arms and hands', 'upper body' or a list of joint names):
   * a first-person hero's arms and hands alone while the characters beside it keep their whole bodies. Decided at
   * load (the points left out cost nothing); the shared default (`setBoneMaskDefault`) when omitted.
   */
  boneMask?: BoneMaskChoice;
  /**
   * Called once the character is really on screen, so the caller can drop
   * whatever placeholder it was drawing. Never called when the spawn falls
   * back to the placeholder.
   */
  onAttached?: () => void;
}

/** What the bridge is doing for one entity. The test seam. */
export interface CharacterBridgeEntry {
  /** The entity. */
  readonly entity: Entity;
  /** Manifest id of the bundle, or `''` when the handle did not resolve. */
  readonly bundleId: string;
  /** Which path this character took. */
  readonly kind: CharacterPath;
  /** True once the rig is initialised and drawing. */
  readonly ready: boolean;
  /** The guest's own state name, from the last `set-character-state`. */
  readonly state: string;
  /** The animator, once one exists. */
  readonly animator: Animator | null;
  /** The control vector last handed to the rig backend, when there is one. */
  readonly controls: Float32Array | null;
  /**
   * Clip names the guest may drive with `set-clip-weights`, in file order.
   *
   * Empty on the `gnm` and decoder paths: a GNM head carries no body animation.
   */
  readonly clips: readonly string[];
  /**
   * The skeleton's joint names, in its order, on an exported character (a version 2 package);
   * null on every other path. What a clip must name to play on it (`addClip`).
   */
  readonly joints: readonly string[] | null;
  /**
   * The inside of the mouth (teeth, gums, tongue), on an exported character whose package
   * carries it; null otherwise. Set `enabled` to false to draw the character without it.
   */
  readonly mouth: AosrigMouth | null;
  /**
   * The pose corrections (the studio's Shoulder fix), on an exported character whose package
   * carries `corrective/`; null otherwise. Its `angles` and `weights` say what the arms are
   * doing this frame; `enabled = false` draws the character without them.
   */
  readonly corrective: AosrigCorrectiveState | null;
  /**
   * The closed mouth's inside points (`mouth_hidden.bin`: faded, and the lip line's plugs
   * moved, as the lips part), on an exported character whose package carries the file; null
   * otherwise. `enabled = false` draws them as any other splat.
   */
  readonly hiddenPoints: AosrigMouthHiddenState | null;
  /**
   * Strand hair, once an exported character with `hair/` is attached (the strands, the bone slots
   * after the rig's joints, the rows on them, the hair runtime's milliseconds a frame); null for a character
   * without it or loaded with `extras.hair: false`.
   */
  readonly hair: AosrigHairState | null;
  /**
   * The cloth, once an exported character with `cloth/` is attached (the pieces, the counts, its solver's
   * milliseconds a frame); null for a character without it or loaded with `extras.cloth: false`.
   */
  readonly cloth: AosrigClothState | null;
  /**
   * The exported character's runtime (the deformation on the GPU, whose `stats` on the fallback
   * skin say what its worker and its main-thread work cost), or null on another path.
   * For measurements; a game has no need of it.
   */
  readonly runtime: AosrigSplatRuntime | null;
  /**
   * The exported character's points (the splat the engine draws them with), for a game's point hook
   * (`setPointHook`) or point shape; null on every other path and before it is drawn.
   */
  readonly splat: AnimatedGaussianSplat | null;
  /**
   * What was loaded for an exported character: its package folder's name, its level name (`_ogs512`,
   * `_ogs256`, `_ogs128`; null for a build) and its points, as the loader said in its first line. Null
   * before the package is read, and for a character that is not an exported one.
   */
  readonly level: CharacterLevel | null;
  /**
   * The character's own measures (the eyes' height, the head's top, the crown of its points,
   * its stature), on an exported character once it draws; null otherwise.
   */
  readonly measures: CharacterMeasures | null;
  /**
   * How much larger (or smaller) the character is drawn than it was exported, for a real
   * height (`rig.height` in the manifest, or `height` on the spawn): 1 as exported. The
   * measures above are the drawn ones; the package's own are these divided by it.
   */
  readonly scale: number;
  /** The character's life layer (its Life setting in force, its switch), or null. */
  readonly life: LifeLayer | null;
  /**
   * The feet's layer (the feet held where they land, its switch `on`, what it did this
   * frame), on an exported character when the bridge was made with `locomotion.footPlant`;
   * null otherwise.
   */
  readonly footPlant: FootPlant | null;
  /**
   * The motion layer (the takes moving the body: its switch `on`, the speed it moves the
   * body at, what it is playing), on an exported character once its motion set has the
   * body; null before that, and for a character with no set or with the system off.
   */
  readonly motion: MotionLayer | null;
  /**
   * How the character's motion set came: which set, how big, how long each step took and
   * when the takes took the body; null while none has, or for a character without one.
   */
  readonly motionLoad: Readonly<CharacterMotionLoad> | null;
  /**
   * The actions (what is asked or playing, where it is in it, what the fit did), on an
   * exported character once its motion set has the body, when the bridge was made with
   * `motion.actions`; null before that and otherwise.
   */
  readonly actions: ActionLayer | null;
  /**
   * The upper body's layer (a take's range played on the spine up, an arm, both arms or the
   * head over whatever moves the body: `play`, `stop`), with the actions; null otherwise.
   */
  readonly upperBody: UpperBodyLayer | null;
  /**
   * The limb hold (a hand or a foot held to a point in the world: `hold`, `release`), with
   * `motion.actions`; null otherwise. An action holds its own contacts through it. It
   * works once the takes have the body.
   */
  readonly limbHold: LimbHold | null;
  /**
   * The seated pose while the character sits on something ({@link CharacterBridge.seat}):
   * how far its back leans (`lean`) and how far each hand and foot is from its spot
   * (`miss`); null while it stands.
   */
  readonly seated: SeatedPose | null;
  /**
   * The performed moves it can play from a seat (what is playing, where it is in it, how
   * much of a bend to a target is on the limb, the takes it can play and the ones left
   * out), once its seated takes have been read, when the bridge was made with
   * `motion.riding`; null before that and otherwise.
   */
  readonly seatedMoves: SeatedMoves | null;
  /**
   * The performed get-up (how the body lay, the take chosen, the pose distance at the
   * hand-over, the blend's seconds, where it stands when it is up), on an exported character
   * once its get-ups have been read, when the bridge was made with `motion.getUps`; null
   * otherwise.
   */
  readonly getUp: GetUpLayer | null;
  /**
   * What the creator meant by the package's animations (`included`: use these; `style`:
   * keep their manner for new ones; `none`: the game is free), with the clips it covers and
   * the clips named for the life's purposes; null when the package says nothing.
   */
  readonly animation: AnimationIntent | null;
  /**
   * The character's physics body (its parts on the engine's physics, its phase: standing,
   * reacting, down, rising), on an exported character once it draws with a physics world
   * to stand in; null otherwise.
   */
  readonly ragdoll: CharacterRagdoll | null;
}

/** Which renderer a character ended up on. */
export type CharacterPath = 'gnm-rig' | 'skinned' | 'aosrig-splat' | 'bundle' | 'placeholder';

/**
 * The surface `createEngineAdapter` drives. Every method is safe to call for an
 * entity the bridge has never heard of.
 */
export interface CharacterBridge extends HostCharacters<Object3D> {
  /**
   * False on the WebGL fallback: GNM heads and the decoder path degrade to placeholders there;
   * skinned glTF characters and the Gameable studio's exports still draw.
   */
  readonly available: boolean;

  /** The characters' shadows (see {@link CharacterBridgeOptions.shadows}). */
  readonly shadows?: CharacterShadows;

  /**
   * The exported characters' lighting: a sun, lamps and the surrounding light, set once for
   * every character.
   *
   * @example
   * ```ts
   * const sun = new DirectionalLight(0xfff1d8, 2.6);
   * sun.position.set(-6, 5, 4);
   * scene.add(sun, sun.target);
   * characters.lighting?.set({ suns: [sun], ambient: [0.3, 0.3, 0.34] });
   * ```
   */
  readonly lighting?: CharacterLighting;

  /**
   * The loading order (see {@link CharacterBridgeOptions.loading}): the
   * progress (bytes and files, per character and in all), `onProgress`,
   * `setOrder`, `placeTurn()`; null when switched off.
   */
  readonly loading: LoadOrder | null;

  /**
   * Clips that ended since the adapter last looked: a once-only clip that
   * finished (`name: 'ended'`) or a looping clip that came round
   * (`name: 'loop'`), with the clip's local time. The adapter drains this into
   * `anim-event`s for the guest each step; a host driving the bridge itself
   * reads and empties it. Records are reused.
   */
  readonly clipEnds: CharacterClipEnd[];

  /**
   * Begin a `spawn-character`. Resolving the manifest, fetching the pack and
   * building the GPU resources are asynchronous; the call returns immediately.
   *
   * @param request The spawn.
   *
   * @returns Nothing.
   */
  spawn(request: CharacterSpawnRequest): void;

  /**
   * Apply a `set-character-state`: locomotion from velocity and grounded.
   *
   * @param entity The entity.
   * @param state The guest's own state name.
   * @param velocity World-space velocity.
   * @param grounded Whether the character controller is on the floor.
   *
   * @returns Nothing.
   */
  setState(entity: Entity, state: string, velocity: Vec3, grounded: boolean, facing?: number): void;

  /**
   * A body pose the game solves itself (its own physics, its own fight maths), laid on the skeleton after the
   * clips and the head aim each frame: the game's numbers are the last word on the body, the face, the blinks
   * and the eyes stay the character's own. `null` hands the body back to the clips, the bones as they were when
   * the game took them. Read by reference every frame: keep the same `names` array (it is bound to the bones
   * once) and change the numbers in place. The hips are given in metres as the character is drawn.
   *
   * @param entity The entity.
   * @param pose The pose, or null.
   *
   * @returns False when the entity is unknown or has no skeleton yet (a pose is kept for when it has).
   */
  setBonePose?(entity: Entity, pose: BonePose | null): boolean;

  /**
   * The fight kit's script door: what this fighter's body is doing, each step (the base take under the state, standing
   * or crouched, the guard, the look, the strike by the pack's id and its frame, the aim). The engine's fight driver
   * makes the pose on the character's own body (one fixed step of its maths per call: ask once a step) and lays it
   * on the bones after its clips and head aim; where the fighter stands is the request's. `null` ends the fight on
   * this body: the clips have it again, and the next request starts afresh. Read by reference. The words back, as `motion-event`s (`clipEnds`): `down` (a thrown body came to rest, `kind` `landed`) and
   * `risen` (the get-up finished, `kind` `done`), each with `point` where the body is and `facing` the yaw it faces.
   *
   * @param entity The entity.
   * @param request What the body is doing, or null.
   *
   * @returns False when the entity is unknown, the bridge has no fight set, or the set or the rig is not read yet
   *   (ask again next step).
   */
  setFight?(entity: Entity, request: FightRequest | null): boolean;
  /** A blow on a fighter: the push on its joints, the stagger, the reaction take. False without a fight layer. */
  fightHit?(entity: Entity, hit: FightHit): boolean;
  /**
   * A fighter thrown into the rag-doll: moving at `v` (m/s, world), spinning at `spin` about the axis across the
   * blow's line (`turn`); `kick`: the body is thrown already and the blow is blended into its flight.
   */
  fightFall?(entity: Entity, v: Vec3, spin: number, turn: number, kick: boolean): boolean;
  /** A fighter up off the floor: the get-up take chosen by how it lies (the kip-up when `quick`); null when it is not down. */
  fightGetUp?(entity: Entity, quick: boolean): FightRise | null;
  /** What the fight camera and the game read of a fighter; null without a fight layer. */
  fightOf?(entity: Entity): FightState | null;
  /**
   * Whether one fighter's strike meets the other's body this step (the strike's areas against the hurt areas, as
   * Fight Lab tests them): the part struck, the point and the nearer leg into `out`. False without the two layers.
   */
  fightContact?(attacker: Entity, target: Entity, out: FightContact): boolean;
  /** The fight set, once read: the pack's name and its fight block as the pack carries it (JSON text); null before, or without a set. */
  fightSet?(): { readonly name: string; readonly json: string } | null;
  /**
   * The fight camera (the engine's `FightCamera`), one step: from the side between the two fighters named, pulled
   * back as they part, inside the ropes of the ring the shot describes; the eye's place, turn and field of view
   * into `out`. False when either fighter has no fight layer yet.
   */
  fightCamera?(shot: HostFightShot, dt: number, aspect: number, out: HostFightCameraOut): boolean;

  /**
   * Apply a `set-clip-weights`.
   *
   * @param entity The entity.
   * @param clips Clip names.
   * @param weights Weight per clip.
   * @param timeScale Playback rate for the set.
   *
   * @returns Nothing.
   */
  setClipWeights(
    entity: Entity,
    clips: readonly string[],
    weights: ArrayLike<number>,
    timeScale: number,
  ): void;

  /**
   * Apply a `set-expression` onto the animator's face layer.
   *
   * @param entity The entity.
   * @param space Which space `weights` is in.
   * @param weights The weights.
   *
   * @returns Nothing.
   */
  setExpression(entity: Entity, space: ExpressionSpace, weights: ArrayLike<number>): void;

  /**
   * Apply a `look-at`: head aim, with whatever the neck could not reach left to
   * the eyes as gaze.
   *
   * @param entity The entity.
   * @param target World-space point, or undefined to look straight ahead.
   * @param weight Zero also means "look straight ahead".
   *
   * @returns Nothing.
   */
  lookAt(entity: Entity, target: Vec3 | undefined, weight: number): void;

  /**
   * Apply a `say` to the optional host speech player; otherwise log the line.
   *
   * @param entity The entity.
   * @param text What was said.
   * @param audio Optional voice-line asset handle.
   * @param visemes Optional viseme track.
   *
   * @returns Nothing.
   */
  say(entity: Entity, text: string, audio?: AssetId, visemes?: string): void;

  /**
   * Apply a `set-material-param` to a character's own meshes.
   *
   * Only meaningful on the `skinned` path, and only for `color` today. The
   * adapter calls this when the entity has no placeholder left to tint, which
   * is what keeps a template's enemies red once real bodies replace the
   * capsules.
   *
   * @param entity The entity.
   * @param name Parameter name; `color` is the one this understands.
   * @param value The value, in the guest's own tagged union.
   *
   * @returns True when something was actually repainted.
   */
  setMaterialParam?(entity: Entity, name: string, value: MaterialValue): boolean;

  /**
   * Advance every animator and redraw every rig.
   *
   * @param dt Seconds since the previous frame.
   * @param alpha The frame's interpolation factor, handed to a seat's `refresh`; 1 when omitted.
   *
   * @returns Nothing.
   */
  update(dt: number, alpha?: number): void;

  /**
   * Release everything one entity owns.
   *
   * @param entity The entity.
   *
   * @returns Nothing.
   */
  despawn(entity: Entity): void;

  /**
   * What the bridge is doing for an entity.
   *
   * @param entity The entity.
   *
   * @returns The record, or null when the entity has no character.
   */
  entryOf(entity: Entity): CharacterBridgeEntry | null;

  /**
   * Add a clip to a standing exported character (a version 2 package), in the package's own
   * clip form (`soma-clips`: `bones` x y z w per frame by SOMA joint name, `root` the Hips'
   * path): a clip the conversation service made for a reply, carried onto the standard rig.
   * Registered on the animator under `name` (a name already there is replaced) and added to
   * the entry's `clips`, so the game may play it by name (`set-clip-weights`). Once-only
   * (never looping); its planted feet stand on the character's own floor as any clip's.
   *
   * @param entity The character's entity.
   * @param name The clip's name.
   * @param clip The clip: `fps`, `frames`, `bones`, `root` (optional).
   * @returns True when it was added; false before the character stands, on another path, or
   * for a clip that names none of the rig's joints.
   */
  addClip(
    entity: Entity,
    name: string,
    clip: {
      fps: number;
      frames: number;
      bones: Readonly<Record<string, ArrayLike<number>>>;
      root?: ArrayLike<number>;
    },
  ): boolean;

  /**
   * A joint's world position and turn, by name, read off the live rig as it is
   * posed now: where the head is for a camera, where the hand is for a hit.
   *
   * `'head'` and `'root'` name the rig's own head and root joints whatever the
   * rig calls them (`Head`, `c_head`, `head`; `Hips`, `root`, `pelvis`); any
   * other name is the joint's own. Nothing to reach into the scene for.
   *
   * @param entity The character's entity.
   * @param joint The joint's name, or `'head'` / `'root'`.
   * @param out A sample to fill, so a frame body allocates nothing.
   *
   * @returns The sample, or null before the rig draws or when the rig has no such joint.
   */
  jointOf(entity: Entity, joint: string, out?: JointSample): JointSample | null;

  /**
   * Hang an object on a joint, so it moves with the character: a weapon in the
   * hand, a hat on the head. The object becomes the joint's child at the
   * offset given (metres and a quaternion in the joint's own frame).
   *
   * @param entity The character's entity.
   * @param joint The joint's name (`'head'` / `'root'` allowed as in {@link CharacterBridge.jointOf}).
   * @param object The object to hang.
   * @param offset Where on the joint, in its frame; identity when omitted.
   *
   * @returns A function that takes the object off again, or null when the rig is not up or has no such joint.
   */
  attach(
    entity: Entity,
    joint: string,
    object: Object3D,
    offset?: JointOffset,
  ): (() => void) | null;

  /**
   * Sit a character on something that moves, or stand it up again (`null`).
   *
   * While seated the character leaves its entity's place: every frame, after its animation,
   * its hips are put on the seat, each hand is held to its grip and each foot to its rest by
   * a two-joint solve, the back leans as far as the hands need and the head looks where the
   * seat goes (`createSeatedPose` in `gameable/animation`: worked out from the character's
   * own skeleton, no numbers per character). Its physics body is taken out while it sits
   * (it would shove what it sits on) and made again when it stands. Standing up puts the
   * character back on its entity: move the entity to where it should stand first.
   *
   * A character that is still loading sits the moment it draws.
   *
   * The movement system leaves a seated character alone: its takes write nothing, its feet
   * are not held, no take carries its walker ({@link CharacterBridge.carriedVelocity} answers
   * false), a walk to a spot under way is given up (it says `arrived` where it stopped), a
   * performed get-up under way lets go at once, and a walk, a turn or an action asked while
   * it sits is answered `failed` with the reason `seated`
   * ({@link CharacterBridge.motionRefusal}). When it stands up its takes take the
   * body back by their own inertial blend, from the pose it stands in.
   *
   * @param entity The character's entity.
   * @param seat The seat, the grips and the rests, as objects in the scene; null to stand up.
   *
   * @returns False when there is no such character, or it has no body to seat (a head by itself).
   *
   * @example
   * ```ts
   * const ride = engine.get('world').rideOf(bike); // a made world's thing with rider spots
   * if (ride) characters.seat(hero, ride);
   * characters.seat(hero, null); // off again
   * ```
   *
   * With `options` (a rider's seat: the hips shifted, the rider's own foot rests, the knees
   * fitted to the machine's side: `createRiderSeat`), the seat given is a thing's rider spots
   * (its `hands` and `feet` named) and the character sits on the rider's seat made of them.
   */
  seat(entity: Entity, seat: CharacterSeat | null, options?: Readonly<RiderSeatOptions>): boolean;

  /**
   * Throw a character off what it rides, or let a standing one go, moving as told: its
   * physics body starts from the pose it has on screen now (the seat's), every part with the
   * speed of what it rode at that point, and falls as {@link CharacterBridge.fall} lets it.
   * The seat is let go; the character's own frame goes back to its entity. A seated character
   * has no body while it sits (it would shove what it sits on): this builds it at once.
   *
   * @param entity The character's entity.
   * @param motion What it rode: metres a second, radians a second, and the point it turned about.
   *
   * @returns False when there is no such character, no physics, or it has no body.
   *
   * @example
   * ```ts
   * // The bike's speed where the rider sat, its turn about its middle.
   * characters.eject(rider, { linear: [0, 0.5, 22], angular: [0, 0.4, 0], centre: [0, 0.6, 0] });
   * ```
   */
  eject(entity: Entity, motion: LaunchMotion): boolean;

  /**
   * A blow on a character: the nearest part to `at` takes an impulse along `direction`,
   * the body reacts on its physics (the parts, the joints, the floor), and the skin follows.
   * `'small'`: a flinch and a recovery over about a second. `'big'`: a fall that stays down
   * until {@link CharacterBridge.recover}. `'shot'` / `'big-shot'`: sharper, with a flinch.
   * A number: a push of that many newton-seconds (40 staggers, 90 and over floors). The
   * `anim-event`s `hit`, `fell` and `recovered` on the clip `ragdoll` say what happened.
   *
   * @param entity The character's entity.
   * @param request Where, which way, how hard.
   *
   * @returns What happened in plain words, or null when nothing was hit (no character, no
   *   physics, or the point is not near the body).
   */
  hit(entity: Entity, request: HitRequest): string | null;

  /**
   * Let a character's body go where it stands: a fall that stays down.
   *
   * @param entity The character's entity.
   *
   * @returns Nothing.
   */
  fall(entity: Entity): void;

  /**
   * Back into the animation: a character that is down (or reacting) blends back over
   * {@link RECOVER_S} seconds, where it stood. On a bridge made with `motion.getUps`, a
   * character that is down gets up as a performer did, where it lies, when its set has a
   * get-up for how it lies (else the blend, as before).
   *
   * @param entity The character's entity.
   *
   * @returns Nothing.
   */
  recover(entity: Entity): void;

  /**
   * Pick the motion set a character moves by, by its name in `motion.sets`: the body moves
   * over to it by an inertial blend (nothing is cross-faded). Called before the character
   * has loaded, the set is the one it starts on.
   *
   * @param entity The character's entity.
   * @param name The set's name in the bridge's `motion.sets`.
   * @returns False when the bridge has no set by that name.
   */
  setMotionSet?(entity: Entity, name: string): boolean;

  /**
   * How the movement system moves one character (the guest's `character.motion`): off or
   * on, another set by name, whether the take carries the walker, the two dials, which kind
   * of stop it makes from a run. What is left out (a dial below 0, no `set`, no `stop`)
   * stays as it is. Asked before the character has loaded, it is how the character starts.
   *
   * @param entity The character's entity.
   * @param how What to change.
   * @returns Whether the entity is a character.
   */
  setMotion?(entity: Entity, how: Readonly<CharacterMotionRequest>): boolean;

  /**
   * The speed over the ground the take moves a character's walker at, when the take carries
   * it: the host moves the walker by this instead of by the speed the game asked for, so
   * nothing slides and a start or a stop takes the time the performer took. A velocity in
   * the WORLD's axes (as the one asked with `setState` is), whichever way the entity's own
   * object is turned; it is the speed of the last `update`, so a host moves its walker by
   * it for one frame at a time.
   *
   * @param entity The character's entity.
   * @param out Filled with world metres a second along x and z.
   * @returns Whether a take carries this character's walker now (false: move it as asked).
   */
  carriedVelocity?(entity: Entity, out: [number, number]): boolean;

  /**
   * Walk a character to a spot, to arrive facing a way, at a pace. What follows is said in
   * {@link CharacterBridge.clipEnds}: a record with `motion.kind` `'arrived'` or `'failed'`.
   *
   * @param entity The character's entity.
   * @param target The spot, world metres, on the floor.
   * @param facing The facing to arrive with, radians about +Y, or undefined.
   * @param pace Metres a second; 0 is the set's own walk. Above what the set's walk covers
   *   it runs, when the set has a run and the spot is far enough to run to; a speed given
   *   that is not the one asked is said once, as a `motion` record of kind `'limited'`.
   * @param quick The shortest stops and turns the set has, instead of unhurried ones.
   * @param stop Which kind of stop this one walk ends with: `'gradual'` (it slows and stands
   *   upright) or `'hard'` (it brakes). It says which kind of stop; `quick` says how soon it
   *   must be there. Left out: the character's own (the `stop` given to
   *   {@link CharacterBridge.setMotion}); a quick walk that states none stops as a quick
   *   walk always did.
   * @param start `'moving'`: the game says the body is under way already (it comes out of a
   *   get-up, it was carried or thrown: its takes do not show it yet). The walk is then
   *   planned as of a body under way: no turn on the spot first, no one take from stand to
   *   stand, and a pace above the walk's needs room for its stop only, not for a start from
   *   standing. Left out: as the takes have the body, as ever.
   * @returns Whether the walk was begun. Not while the character sits, nor while a performed
   *   get-up has its body ({@link CharacterBridge.motionRefusal} says which): asked again
   *   after `recovered`, it walks.
   */
  walkTo?(
    entity: Entity,
    target: Readonly<{ x: number; y: number; z: number }>,
    facing: number | undefined,
    pace: number,
    quick?: boolean,
    stop?: MotionStopStyle,
    start?: 'moving',
  ): boolean;

  /**
   * Turn a character on the spot to face a way, by its set's own turns; a `motion` record
   * of kind `'arrived'` named `'face'` says when.
   *
   * @param entity The character's entity.
   * @param facing Radians about +Y.
   * @param quick The quickest turn the set has, instead of an unhurried one.
   * @returns Whether the turn was begun.
   */
  faceTo?(entity: Entity, facing: number, quick?: boolean): boolean;

  /**
   * Give up a walk to a spot.
   *
   * @param entity The character's entity.
   * @returns Whether one was under way.
   */
  stopWalk?(entity: Entity): boolean;

  /**
   * Step every walk to a spot that is under way, once a frame before {@link
   * CharacterBridge.update}: each walking character's place moves as its takes move its
   * body, and the host is told where its entity now is so it can move the entity (or the
   * entity's physics body) there. A character getting up by a take is brought the same way
   * to where it will stand. An entity is told ONE point a frame, and only while the engine
   * itself moves it; the point is where the entity's own object must stand (for a
   * character spawned away from its object: that object's place, not the body's).
   *
   * @param dt Seconds since the last frame.
   * @param moved Told at most once per character: its entity, where its object must stand
   *   (world x and z) and the facing to give it (radians about +Y).
   */
  stepWalks?(dt: number, moved: (entity: Entity, x: number, z: number, yaw: number) => void): void;

  /**
   * The game has run a fixed step, and whatever it spawned in it has been spawned: said by the host's adapter
   * each drawn frame from then on, before {@link CharacterBridge.update}. A place waiting to hear whether a
   * character is coming ({@link CharacterBridge.loading}) may go if none is.
   */
  stepped?(): void;

  /**
   * Ask a character to do an action of its motion set, at an object when the action needs
   * one. Only on a bridge made with `motion.actions` (absent otherwise). The answer says
   * whether it was taken; a refusal says why in a word a game can branch on and in a
   * sentence with the numbers. What follows is said in {@link CharacterBridge.clipEnds} as
   * records with `motion` (kind `'started'`, `'contact'`, `'release'`, `'landed'`, `'done'`
   * or `'failed'`).
   *
   * @param entity The character's entity.
   * @param name The action's name in the set (`hurdle`, `jump` ...).
   * @param target The object, as the game has it: its middle on its floor, the way across it, its sizes.
   * @param options How it is carried out.
   * @returns The answer, or null when the character has no actions.
   */
  doAction?(
    entity: Entity,
    name: string,
    target?: Readonly<ActionTarget> | null,
    options?: ActionRequestOptions,
  ): Readonly<ActionAnswer> | null;

  /**
   * Take an action's request back (it cannot be taken back between its gathering and its
   * landing). Only on a bridge made with `motion.actions`.
   *
   * @param entity The character's entity.
   * @returns Whether it was.
   */
  cancelAction?(entity: Entity): boolean;

  /**
   * Say that something asked of the movement system could not be done, as the event a game
   * listens for (a `motion` record of kind `'failed'` in {@link CharacterBridge.clipEnds}).
   *
   * @param entity The character's entity.
   * @param name What was asked: the action's name, or `'walk'`.
   * @param reason Why, in a word a game can branch on.
   */
  motionFailed?(entity: Entity, name: string, reason: string): void;

  /**
   * Why the movement system will not move a character just now, in a word a game can branch
   * on: `'seated'` while it sits on something ({@link CharacterBridge.seat}: its takes write
   * nothing, its feet are not held, no take carries its walker, and a walk to a spot, a
   * turn on the spot or an action asked of it is answered `failed` with this word);
   * `'busy'` while a performed get-up has its body (a walk or a turn asked then is not
   * begun: `recovered` says when it may be). Null when nothing stands in the way.
   *
   * @param entity The character's entity.
   * @returns The word, or null.
   */
  motionRefusal?(entity: Entity): string | null;

  /**
   * Play a performed move from the seat on a character that sits on something: a take of
   * the set named in `motion.riding`, on the limb it was performed with, OVER the seated
   * pose. Only on a bridge made with `motion.riding` (absent otherwise).
   *
   * The acting arm or leg leaves its grip or rest for the take and is eased back onto it
   * at the end; the trunk and head take a share of the take's turn; the other three limbs
   * stay held to their spots and the hips stay on the seat. A move asked while another
   * plays replaces it (the limb is carried over, never cut).
   *
   * What follows is said in {@link CharacterBridge.clipEnds} as `motion` records named by
   * the move: `'started'`; `'contact'` on the take's strike frame (`limb`, and `point`:
   * where the wrist or ankle is; with a target, `amount` is how far it is from it and
   * `reason` is `'out-of-range'` when the target lay outside the take's reach and the
   * take played as performed); `'release'` on a throw's let-go frame (`point` and
   * `velocity` of the hand's wrist: give them to the thing thrown); `'done'` on the take's
   * last frame (the limb settles onto its spot over the next half second); `'failed'`
   * with `reason` `'replaced'`, `'cancelled'` or `'unseated'` for a move that had started.
   * A request refused at once is the answer alone: no record is made for it.
   *
   * A take that does NOT end riding (its `seated.endsIn` is a held pose's name: a punch's
   * arm `out`, the `carry` after a grab) KEEPS ITS LAST POSE after its `'done'`, until
   * another move is asked or {@link CharacterBridge.stopSeatedMove} lets go
   * ({@link SeatedMoveOptions.hold}); nothing more is said of a pose that is held. A take
   * that STARTS from a held pose (its `seated.startsIn`: the punch's way back, the carry's
   * hold) is played only while that pose is held, and goes on from it without a jump; asked
   * in any other pose it is refused (`not-in-pose`). So a pair is asked as two moves, the
   * hold between them as long as the game likes: the way out, wait for its `'done'`, later
   * the way back.
   *
   * @param entity The character's entity.
   * @param name The move's name in the set (a take's `seated.move`: `kick`, `punch` ...).
   * @param options The side it is performed on, the rate, a target to strike, the hands, the hold, the lead-in.
   * @returns The answer: taken, or why not in a word a game can branch on (`not-seated`,
   *   `not-available`: no such character or its seated takes are not read (yet),
   *   `unknown-move`: the set has no such move on that side for this body, `not-in-pose`:
   *   the move starts from a held pose the rider is not in) and in a sentence.
   *
   * @example
   * ```ts
   * const answer = characters.seatedMove?.(rider, 'kick', { side: 'right', target: rivalHip });
   * if (answer && !answer.ok) console.log(answer.words);
   * ```
   */
  seatedMove?(
    entity: Entity,
    name: string,
    options?: Readonly<SeatedMoveOptions>,
  ): Readonly<SeatedMoveAnswer>;

  /**
   * Update the aim of a move from the seat.
   *
   * @param entity The seated character.
   * @param target The point in world space, or null to clear it.
   */
  seatedTarget?(entity: Entity, target: Readonly<{ x: number; y: number; z: number }> | null): void;
  /**
   * Let go of the move a seated character is playing: its limb is eased back onto its spot
   * (a `motion` record of kind `'failed'`, reason `'cancelled'`). A pose that is held after
   * a take that did not end riding is let go of the same way, and no record is made (its
   * take was said `'done'`). Only on a bridge made with `motion.riding`.
   *
   * @param entity The character's entity.
   * @returns Whether a move was playing or a pose was held.
   */
  stopSeatedMove?(entity: Entity): boolean;

  /**
   * Replace a drawn exported character's points with another package of the same character (its
   * full copy after a lighter one drew first): the new package's points are bound to the same
   * skeleton and animator, so the pose never jumps, and they take over in one frame, or dissolve in
   * over `fadeMs` drawn over the old ones (the old ones stay whole underneath, so nothing shows
   * through). The package must share the rig (same joints); it is fetched and built while the old
   * points keep drawing.
   *
   * @param entity The character's entity.
   * @param src The other package's `character.json`.
   * @param options `fadeMs` (0: the same-frame swap), and `onStage` for timings.
   * @returns Resolves once the new points are drawing.
   */
  upgrade?(entity: Entity, src: string, options?: CharacterUpgradeOptions): Promise<void>;

  /** Attach an independently loaded face to a skinned bone once both are ready.
   *
   * @param bodyEntity Skinned body entity.
   * @param faceEntity GNM face entity.
   * @param boneName Attachment bone.
   * @param hiddenMaterial Material identifying the static head primitive.
   * @param offset Bone-local position in metres.
   * @returns True once attached; false while either character is loading.
   */
  attachFace?(
    bodyEntity: Entity,
    faceEntity: Entity,
    boneName: string,
    hiddenMaterial: string,
    offset: readonly [number, number, number],
  ): boolean;

  /** Release every character. */
  dispose(): void;
}

/** How {@link CharacterBridge.seatedMove} plays a move. */
export interface SeatedMoveOptions {
  /**
   * The side the move goes TO: the take that says it goes there (its `seated.toward`: a
   * punch across the body to the left is thrown with the right arm; a hit to the left
   * drives the body to the left). For a take that says no side, or `ahead`, the side of its
   * limb. With a side, the name may be given without the side a take's name ends in
   * (`'kick_long'` with `side: 'left'` for the take `kick_long_left`). Left out: the first
   * take of that move in the set. (A move performed to the right is stored also as its
   * mirror, as another take: the engine does not mirror a take.)
   */
  side?: 'left' | 'right';
  /** How fast the take is played. Default 1. */
  rate?: number;
  /**
   * What the hands that do not act do in a performed kick whose lean a fixed grip cannot
   * follow: `'follow'`, the hand on the far side from the lean goes with the body as the
   * performer's did and comes back onto its grip, the other hand holds; `'hold'`, both
   * hands stay on their grips and the lean is taken back as far as they need. Left out:
   * what the take says (`seated.hands`), else `'hold'`. Where the set holds the move twice
   * for a side (performed with both hands on the bars, and again with a hand let go), it
   * also picks the take: the one whose `seated.hands` is what is asked (left out: `'hold'`).
   */
  hands?: 'follow' | 'hold';
  /**
   * For a take that does not end riding (`seated.endsIn` is a held pose's name): whether its
   * last pose is KEPT after its last frame (limb, trunk, head and the pelvis' turn on the
   * seat) until another move is asked or {@link CharacterBridge.stopSeatedMove} lets go.
   * Left out or true: kept. False: it is let go of on its last frame and the limb eased
   * back onto its spot. The `'done'` record is made on the take's last frame either way. For
   * a take that ends riding it changes nothing.
   */
  hold?: boolean;
  /**
   * True: the take starts on the frame the performer first moves on (its
   * `seated.firstMovesFrame`: a few still frames lie before it), so its strike and its end
   * come that much sooner. Left out or false, or for a take that states none: from its
   * first frame.
   */
  skipLead?: boolean;
  /**
   * Where the acting wrist or ankle should strike, world metres. The object is kept and
   * READ EVERY FRAME around the strike: move it with what is struck (a rival riding
   * alongside). The limb is bent to it by a two-joint solve, blended in over the 0.2 s
   * before the take's strike frame and out over the 0.25 s after it, when it lies within
   * the take's stated reach of where the take itself puts the limb; outside it the take
   * plays as performed and the `contact` record says `out-of-range`. A take with no
   * strike frame, or no reach, is never bent.
   */
  target?: { x: number; y: number; z: number } | null;
}

/** The answer to {@link CharacterBridge.seatedMove}. One object is reused: copy what you keep. */
export interface SeatedMoveAnswer {
  /** Whether the move was taken. */
  ok: boolean;
  /** Why not, in a word a game can branch on; empty when taken. */
  reason: '' | 'not-seated' | 'not-available' | 'unknown-move' | 'not-in-pose';
  /** The same in a sentence. */
  words: string;
}

/** What the bridge tells a seat each frame the character sits on it (`CharacterSeat.settle`). */
export interface SeatSettle {
  /** How long the character has sat on this seat, seconds. */
  readonly seconds: number;
  /**
   * Where one of the character's joints is now, world space, by its name on the rig
   * (`LeftShin`, `RightShin` ...), written into `out`; null for a name the rig lacks.
   *
   * @param name The joint's name.
   * @param out Where to write.
   * @returns `out`, or null.
   */
  jointAt(name: string, out: Vector3): Vector3 | null;
}

/**
 * Where a seated character meets what it sits on: objects in the scene, read every frame.
 * Each object's own +z is forward, its +y up and its +x the character's left; a grip's +x
 * runs along its bar. A made world's thing gives one (`engine.get('world').rideOf(thing)`).
 */
export interface CharacterSeat {
  /** The seat: the top of its surface under the hips. */
  readonly seat: Object3D;
  /** The grips, left then right; null (or left out) leaves that arm to the animation. */
  readonly hands?: readonly [Object3D | null, Object3D | null];
  /** The foot rests, left then right (the top of each); null (or left out) leaves that leg to the animation. */
  readonly feet?: readonly [Object3D | null, Object3D | null];
  /**
   * An object that stands on the floor under the seat (the base of what is sat on). The
   * character's own frame goes there while it sits, as it stands on the floor between the
   * feet while it walks, so its shadow falls on the floor. Left out, its frame goes to the seat.
   */
  readonly floor?: Object3D | null;
  /**
   * Where each knee rests on the side of what is sat on (a motorbike's tank), left then
   * right: an object at the point on the surface the knee's inner side lies against; null
   * leaves that knee to the pose. The leg is bent so that its knee rests there with the foot
   * on its rest; a spot the leg cannot bring the knee to keeps the knee against the same
   * side (the plane through the object across its own +x), as near the spot as it can go,
   * so one spot serves a rider of any size (`entryOf(entity).seated.kneeMiss` says how far
   * off it ends, metres). Left out: the knees point forward and a little out, as before.
   */
  readonly knees?: readonly [Object3D | null, Object3D | null] | null;
  /**
   * The reference pose this rider follows on this seat where the seat leaves the body
   * free: named amounts in degrees (the hips' turn and tilt on the seat, the chest's turn
   * and side lean, a shoulder forward, each elbow, each wrist, the head, each foot on its
   * rest), written by hand or read off a performed take (`readSeatedReference`). The hands,
   * the feet and the hips stay where the seat puts them. Never mirrored: one record is one
   * whole pose. It is read every frame, so it may be changed while the character sits. Left
   * out: the pose's own, the same on both sides, as before.
   */
  readonly pose?: Readonly<SeatedReference> | null;
  /**
   * Several poses of this rider on this seat, mixed by what the machine does: the pose
   * running straight and the pose in a turn to each side (in full once the machine leans
   * `leanFull`, 35 degrees unless stated). A pose may also set the hips back along the
   * saddle, off its middle and down (hundredths of the rider's own height), stand each foot
   * on its ball with the heel up, and say where each knee rests. The hips and the head go
   * into a turn before the rest of the body; with `feel` the mix follows the feel's springs
   * and comes back out of a turn with a settle. Used in place of `pose`. Read every frame.
   * Left out: `pose`, as before.
   */
  readonly poses?: Readonly<SeatedPoses> | null;
  /**
   * The feel: the rider's trunk and head follow the machine's lean, its bars and its
   * changes of speed by springs (they lag, pass their rest a little and settle; a heavier
   * rider slower: `mass`, kilograms), instead of being a direct function of the machine
   * each frame. The hips stay on the seat and every hand and foot on its spot. Left out:
   * off, as before.
   */
  readonly feel?: Readonly<SeatedFeel> | null;
  /**
   * The shape of the thing sat on that no part of the rider may enter (a motorbike's tank,
   * its bars, its sides): `map`, the thing's top as a grid of heights made once from its own
   * model, stated in the frame of `frame` (the thing's own object: its +y up, its +z
   * forward), and the gap to leave (`clearance`, metres; left out: 0.01). The trunk and the
   * head then go no lower than where they touch it, whatever a pose, a spring or the feel
   * asks, and an elbow that would be inside is raised outward. With `sides` (the thing's
   * sides as a second map from the same model) a part counts as inside only where it is both
   * under the top and between the sides, and a leg that would be inside a side is moved
   * outward until it lies against it. With `body` (the rider's own body as rounded shapes,
   * measured off its mesh) the limit is where the rider truly touches; left out, shapes from
   * the skeleton's proportions. With `field` (the same shape as distances, made once from
   * the two maps) the seated pose's `gapAt` and `keepGap` are true distances to the shape's
   * surface with no step; the pose itself is the same with it and without. A move played
   * from the seat ({@link CharacterBridge.seatedMove}) is laid on as it is, whatever it goes
   * into, unless `laid: true` asks for it to be kept out of the shape too: its trunk and
   * head (the back is raised; the lean to the side stays). That limit is OFF UNLESS ASKED
   * because it is not usable yet (it comes on within two drawn frames and takes more of a
   * move than touching would); the gaps are measured and said either way. The limb a move
   * drives is NOT kept out yet (`laidLimbs: true` with `laid: true` turns on a first try
   * that is not ready: it can jump). Read every frame.
   * Left out: no limit, as before.
   */
  readonly keepOut?: {
    readonly frame: Object3D;
    readonly map: Readonly<SeatedKeepOutMap>;
    readonly clearance?: number;
    readonly sides?: Readonly<SeatedKeepOutSides> | null;
    readonly field?: Readonly<SeatedKeepOutField> | null;
    readonly body?: Readonly<SeatedBody> | null;
    readonly laid?: boolean;
    readonly laidLimbs?: boolean;
  } | null;
  /**
   * Called each frame before the objects are read: bring them to where they are drawn this
   * frame (the characters update before most modules do).
   *
   * @param alpha The frame's interpolation factor between the last two fixed steps.
   */
  refresh?(alpha: number): void;
  /**
   * Each frame the character sits, after `refresh`: the seconds sat and its joints by name,
   * for a seat that settles the rider on the thing once it has sat a moment (a rider's seat
   * fits the knees to the machine's side: `createRiderSeat`). Left out: nothing.
   *
   * @param seated The seconds sat and the joints.
   */
  settle?(seated: SeatSettle): void;
}

/** A joint's world position and turn, as {@link CharacterBridge.jointOf} fills it. */
export interface JointSample {
  /** World position, metres. */
  readonly position: Vector3;
  /** World rotation. */
  readonly quaternion: Quaternion;
  /** The joint's own name in the rig (what `'head'` resolved to). */
  name: string;
}

/** Where an attached object sits on its joint, in the joint's frame. */
export interface JointOffset {
  /** Metres from the joint. */
  position?: readonly [number, number, number];
  /** Turn from the joint, `xyzw`. */
  rotation?: readonly [number, number, number, number];
  /** A uniform scale. */
  scale?: number;
}

/** How a character's motion set came (the bridge's `entryOf(entity).motionLoad`). */
export interface CharacterMotionLoad {
  /** The set's name: `'own'`, `'shared'`, or a name in the bridge's `motion.sets`. */
  set: string;
  /** The file (the package's own when it has one; `over` is then the shared file under it). */
  url: string;
  over: string | null;
  /** The parts in the table now, the takes and the frames a search looks at. */
  modules: readonly string[];
  takes: number;
  frames: number;
  /** The files' bytes, and whether the main one was the compact binary. */
  bytes: number;
  binary: boolean;
  /** Milliseconds: the download, the reading, the table's build (as the page waited for them). */
  fetchMs: number;
  readMs: number;
  tableMs: number;
  /** Whether the reading and the table were made on the sets' own thread. */
  threaded: boolean;
  /** When the takes first took the body, and when the table last changed, `performance.now()`. */
  readyAt: number;
  changedAt: number;
  /** How many tables the character has had (the standing and walking parts, then the rest). */
  stages: number;
}

/** How {@link CharacterBridge.upgrade} swaps a character's points. */
export interface CharacterUpgradeOptions {
  /** 0 swaps in one frame; more dissolves the new points in over that many milliseconds. */
  fadeMs?: number;
  /** Called at each stage (`start`, `downloaded`, `built`, `compiled`, `swapped`, `faded`) with `performance.now()`. */
  onStage?: (stage: string, at: number) => void;
  /**
   * The loading order's ticket for this copy, when the bridge itself runs the
   * upgrade from a manifest `rig.light`; a host calling `upgrade` leaves it out
   * and the bridge takes one.
   */
  ticket?: LoadTicket;
}
