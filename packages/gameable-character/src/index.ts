/**
 * `gameable/three` — a character made in the Gameable studio, in your own
 * three.js scene.
 *
 * One call loads a published character (its `character.json` URL, any origin that sends CORS)
 * onto the app's own `WebGPURenderer`; the result is an `Object3D` to add to the app's own
 * scene, an `update(dt, camera)` to call each frame, clips by name and an ARKit-52 or native face. No
 * engine, no ECS, no wasm: the app keeps its renderer, scene, camera and loop. The character's
 * splats blend on their sRGB colours, as they were trained, in a pass that `gameable/core`'s
 * `attachSrgbPass` hooks into the scene's `onBeforeRender` / `onAfterRender` on the first
 * `update`, so the app's own `renderer.render(scene, camera)` draws it.
 *
 * WebGPU first: on a browser without it three's renderer falls back to WebGL2, and the character
 * draws there too, slower (`allowWebGL: false` refuses the fallback with a
 * {@link GameableCharacterError} instead).
 */
import {
  ARKIT_NAMES,
  createAnimator,
  createLifeLayer,
  readHolds,
  readLifeSetting,
  SOMA_LIFE_JOINTS,
  type Animator,
  type CharacterClipRequest,
  type LifeLayer,
  type LifeSetting,
} from '@gameable/animation';
import {
  type AosrigClothState,
  type AosrigHairState,
  buildAosrigCharacter,
  characterMeasuresSliced,
  clothRowCount,
  correctivePoints,
  createSomaRig,
  loadAosrigSplatBundle,
  prepareCharacterPrograms,
  releaseSharedClips,
  SOMA_MEASURE_JOINTS,
  BonePoseWriter,
  yieldingPause,
  somaAnimationClip,
  type AosrigSplatBundle,
  type AosrigSplatDescriptor,
  type GnmHeadLayout,
  type AosrigSplatRuntime,
  type BonePose,
  type EyeShear,
  type CharacterMeasures,
  type SomaSkeleton,
} from '@gameable/character/aosrig';
export type { BonePose, EyeShear, EyeShearVolume } from '@gameable/character/aosrig';
import {
  acquireStorageGPUBuffer,
  createAnimatedSplat,
  releaseStorageAttribute,
  releaseStorageCopies,
  type AnimatedSplat,
  type SplatEnvironmentLighting,
} from '@gameable/splat';
import { shownInTree, sliceOf, type CharacterSink } from './sharedSplat.js';
import { CROWD_HOOK } from './crowdHook.js';

import { attachSrgbPass, type SrgbPass } from '@gameable/core/render';

/**
 * The characters' pass driven by the app (see {@link attachManualPass}).
 *
 * @example
 * ```ts
 * const pass: ManualPass = attachManualPass(renderer, scene);
 * pass.begin(camera);
 * renderer.render(scene, camera);
 * pass.end();
 * ```
 */
export interface ManualPass {
  /**
   * Call just before `renderer.render(scene, camera)`: draws the characters for this camera.
   *
   * @param camera The camera the app renders with.
   * @returns Nothing.
   */
  begin(camera: Camera): void;
  /**
   * Call just after the render.
   *
   * @returns Nothing.
   */
  end(): void;
  /**
   * Take the pass off the scene.
   *
   * @returns Nothing.
   */
  dispose(): void;
}

/**
 * The pass the characters are drawn in, driven by the app instead of by the scene's
 * `onBeforeRender` / `onAfterRender` hooks: for an app that assigns those itself, or renders
 * through something that skips them. Load the characters with `{ attachPass: false }`, attach this
 * once per scene, and call `begin(camera)` just before each render and `end()` just after.
 *
 * @param renderer The app's renderer.
 * @param scene The scene the characters are in.
 * @returns The pass.
 * @example
 * ```ts
 * const character = await loadGameableCharacter(renderer, url, { attachPass: false });
 * scene.add(character.object3D);
 * const pass = attachManualPass(renderer, scene);
 * renderer.setAnimationLoop(() => {
 *   character.update(timer.getDelta(), camera);
 *   pass.begin(camera);
 *   renderer.render(scene, camera);
 *   pass.end();
 * });
 * ```
 */
export function attachManualPass(renderer: WebGPURenderer, scene: Scene): ManualPass {
  const pass = attachSrgbPass(renderer, scene, { hook: false });
  return {
    begin: (camera) => {
      pass.begin(camera);
    },
    end: () => {
      pass.end();
    },
    dispose: () => {
      pass.dispose();
    },
  };
}

import { writeArkitWeights } from './arkit.js';
import { createClipDrive } from './clipDrive.js';
import {
  Color,
  Group,
  MeshBasicNodeMaterial,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  Vector3,
  type Bone,
  type ColorRepresentation,
  type AnimationClip,
  type Camera,
  type Material,
  type Object3D,
  type Scene,
  type Texture,
  type WebGPURenderer,
} from 'three/webgpu';

/**
 * Package identity marker.
 *
 * @example
 * ```ts
 * import { PACKAGE } from 'gameable/three';
 * console.log(PACKAGE); // 'gameable/three'
 * ```
 */
export const PACKAGE = 'gameable/three' as const;

/**
 * Why a character could not be loaded.
 *
 * @example
 * ```ts
 * import type { GameableCharacterErrorCode } from 'gameable/three';
 * const code: GameableCharacterErrorCode = 'webgpu-required';
 * ```
 */
export type GameableCharacterErrorCode =
  /** The renderer is on the WebGL2 fallback and `allowWebGL` is false. */
  | 'webgpu-required'
  /** `renderer.init()` has not finished. */
  | 'renderer-not-ready'
  /** The package could not be fetched, failed its sha256 checks, or is not a character. */
  | 'load-failed'
  /**
   * The renderer runs in software (no GPU: SwiftShader, llvmpipe, Windows' basic driver), where a
   * character draws at well under a frame a second; see `allowSoftwareRenderer`.
   */
  | 'software-renderer';

/**
 * A character could not be loaded; `code` says why, `message` says what to do.
 *
 * @example
 * ```ts
 * import { GameableCharacterError, loadGameableCharacter } from 'gameable/three';
 *
 * try {
 *   await loadGameableCharacter(renderer, url);
 * } catch (error) {
 *   if (error instanceof GameableCharacterError && error.code === 'webgpu-required') {
 *     console.warn('this browser cannot show the character yet');
 *   }
 * }
 * ```
 */
export class GameableCharacterError extends Error {
  /** Why. */
  readonly code: GameableCharacterErrorCode;

  /**
   * @param code Why.
   * @param message What happened and what to do.
   * @param options The underlying error, when there is one.
   */
  constructor(code: GameableCharacterErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'GameableCharacterError';
    this.code = code;
  }
}

/**
 * Options for {@link loadGameableCharacter}.
 *
 * @example
 * ```ts
 * const character = await loadGameableCharacter(renderer, url, {
 *   clip: 'wave',
 *   fetch: (input, init) => fetch(input, { ...init, credentials: 'include' }),
 * });
 * ```
 */
export interface LoadGameableCharacterOptions {
  /**
   * Fetch every file of the package with this instead of the global `fetch` (for credentials,
   * a proxy, or an asset manager). Same signature as `fetch`.
   */
  readonly fetch?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  /** The clip to start with. Defaults to `idle` when the character has one, else its first. */
  readonly clip?: string;
  /**
   * A colour to multiply the character's by (in linear light), to fit it into your scene's
   * light: `'#ffe6cc'` warms it. White (the default) keeps the captured colours. See `setTint`.
   */
  readonly tint?: ColorRepresentation;
  /** A multiplier on the character's brightness, like `renderer.toneMappingExposure`. Default 1. */
  readonly exposure?: number;
  /**
   * Cast a shadow into your scene's shadow maps (the renderer's `shadowMap.enabled` and a light
   * with `castShadow`), from the character's body mesh, skinned to its skeleton. Default false:
   * it costs a skinned draw per shadow-casting light each frame (six for a point light). The mesh
   * is made the first time it turns on. See `castShadow`.
   */
  readonly castShadow?: boolean;
  /**
   * Draw the inside of the mouth (teeth, gums, tongue) when the lips part, for a package that
   * carries the teeth's files. Default false, as on the studio's own stage, where it is off
   * unless switched on.
   */
  readonly mouth?: boolean;
  /**
   * Draw the package's frozen mouth mesh with plain colours or its texture. Enables the mouth
   * draw and loads `mouth.json` / `mouth.glb` (and `mouth_texture.png` for textured).
   * Omit to keep the default mouth behaviour.
   *
   * @example
   * ```ts
   * const character = await loadGameableCharacter(renderer, 'characters/miranda/character.json', {
   *   mouthMesh: 'textured',
   * });
   * scene.add(character.object3D);
   * ```
   */
  readonly mouthMesh?: 'plain' | 'textured';
  /**
   * Mouth-neighbourhood expression motion: `frame` (default) keeps the triangle frame;
   * `studio` uses four weighted vertex displacements without expression rotation/stretch.
   * Body skinning, plugs and visibility rules are retained. As in the studio, band
   * size caps apply while the mouth interior is drawn; the dark sheet keeps the skin's
   * full coverage. Selected at load, independently of whether the interior is drawn.
   *
   * @example
   * ```ts
   * const character = await loadGameableCharacter(renderer, 'characters/miranda/character.json', {
   *   mouthMotion: 'studio',
   * });
   * scene.add(character.object3D);
   * ```
   */
  readonly mouthMotion?: 'frame' | 'studio';
  /**
   * Strand hair, when the package carries it (`hair/`): its rows ride the simulated strands
   * and `character.hair` reports it. Default true. False loads the character with the hair as
   * captured (skinned to the rig).
   */
  readonly hair?: boolean;
  /**
   * The cloth, when the package carries it (`cloth/`): its garments simulated on the character, its points
   * riding them, the character's own rows under them drawn at opacity 0; `character.cloth` reports it. Default
   * true. False loads the character with its clothes as captured.
   */
  readonly cloth?: boolean;
  /** Aborts the download. */
  readonly signal?: AbortSignal;
  /**
   * The studio face basis's `blink_left` and `blink_right` rows from `face/blink.json`. They
   * supply the lid motion for the fallback face mapping. Both rows must match the head's
   * expression width or they are ignored. Omit to use the package loader's defaults.
   */
  readonly blinkRows?: { left: number[]; right: number[] };
  /**
   * Add breathing, weight shifts, glances and talking gestures over the body clip. `true`
   * uses the package's Life setting or the engine defaults. Pass a {@link LifeSetting} to
   * use your own. Default `false`. A rig missing SOMA body joints plays the clip as usual.
   */
  readonly life?: boolean | LifeSetting;
  /**
   * Draw the character into a cloud it shares with other characters ({@link createSharedCharacterSplat}),
   * so the points of all of them are sorted together: where two overlap, each point is drawn in its true
   * order (a fighter's arm round the other's legs in front of them, his back behind them), not one whole
   * character over the other. Its tint and exposure are then the cloud's, and the inside of its mouth is
   * not drawn. Ignored on the WebGL2 fallback, and for a character the cloud has no room for, or whose
   * colours are not sRGB: it draws in a cloud of its own, as without the option.
   */
  readonly shared?: SharedCharacterSplat;
  /**
   * Give every point a surface direction at load, read from the meshes the points ride on and turned with the
   * joints every frame, so a scene's lights fall evenly on skin and cloth once the character is lit (a shared
   * cloud's {@link SharedCharacterSplat.setLighting}). Default false: nothing is read and the load is as before.
   * Lit without it, each point's direction is guessed from its own shape, which breaks a face and a chest into
   * blotches close up. It costs loading time, read in slices between frames: about 11 s more for four fighters of
   * 2.5 million points between them on a desk (5.4 s to 16 s). WebGPU only.
   *
   * @example
   * ```ts
   * const fighter = await loadGameableCharacter(renderer, url, { shared: cloud, lighting: true });
   * ```
   */
  readonly lighting?: boolean;
  /**
   * Draw the character at its real height, metres, floor to the crown of its own points (hair
   * and all). The studio makes every character about 1.75 m tall; a 1.88 m person's character
   * is then drawn 1.88 m tall: its points, its joints (`object3D` is scaled, from the floor
   * between its feet), its shadow and its {@link GameableCharacter.measures} all at that size.
   * Default: as exported ({@link GameableCharacter.scale} 1).
   *
   * @example
   * ```ts
   * const fighter = await loadGameableCharacter(renderer, url, { height: 1.88 });
   * ```
   */
  readonly height?: number;
  /**
   * Attach the sRGB pass (see `attachSrgbPass`) to the character's scene on its first update, with
   * the scene's `onBeforeRender` / `onAfterRender` hooks. Default true. False for an app that
   * assigns those hooks itself or renders through something that skips them: it attaches the pass
   * with {@link attachManualPass} and calls `begin(camera)` just before its render and `end()` just
   * after.
   */
  readonly attachPass?: boolean;
  /**
   * Draw on the WebGL2 fallback, when the browser has no WebGPU. Default true: the same passes
   * run there as transform feedback, slower, and the gaussians' draw order is sorted on the CPU and
   * lags the camera by a frame or a few. False refuses the fallback: the load throws
   * `webgpu-required`, for an app that would rather show something else.
   */
  readonly allowWebGL?: boolean;
  /**
   * Draw even when the renderer runs in software (no GPU; see {@link isSoftwareRenderer}). Default
   * false: the load throws `software-renderer` there, before anything is downloaded, since a
   * character draws at well under a frame a second on the CPU and freezes the page. Left unset, the
   * page decides: a headless capture browser that wants the characters in its pictures sets
   * `globalThis.__gameableAllowSoftwareRenderer = true` before the game loads (see
   * {@link pageAllowsSoftwareRenderer}).
   */
  readonly allowSoftwareRenderer?: boolean;
  /**
   * Told as the character's files arrive: the bytes so far and the bytes expected in all (the
   * sizes the package lists, its shared clip pack included). Both count the files as they are,
   * not as they travel compressed. The last call has `loadedBytes === totalBytes`; the
   * character is then built on the GPU (a moment more) before `loadGameableCharacter` resolves.
   *
   * @example
   * ```ts
   * onProgress: (loaded, total) => (bar.value = total > 0 ? loaded / total : 0),
   * ```
   */
  readonly onProgress?: (loadedBytes: number, totalBytes: number) => void;
}

/**
 * Options for {@link GameableCharacter.play}.
 *
 * @example
 * ```ts
 * character.play('wave', { fade: 0.4 });
 * ```
 */
export interface PlayOptions {
  /** Cross-fade time from the current clip, seconds. Default 0.25. */
  readonly fade?: number;
  /**
   * Loop the clip. Defaults to what the clip says (the studio marks one-shot gestures such as
   * a wave as not looping). A clip that does not loop fades back to the previous looping clip
   * when it ends.
   */
  readonly loop?: boolean;
}

/**
 * Each part's share of a look (see {@link GameableCharacter.lookAt}).
 *
 * @example
 * ```ts
 * const mostlyEyes: LookAtOptions = { head: 0.3, eyes: 1 };
 * character.lookAt(camera, mostlyEyes);
 * ```
 */
export interface LookAtOptions {
  /** How far the face turns toward the target, of the whole look. Default 0.55. */
  readonly head?: number;
  /** How much of what the head leaves the eyes take. Default 1. */
  readonly eyes?: number;
}

/**
 * What a face frame given to {@link GameableCharacter.setExpression} carries.
 *
 * @example
 * ```ts
 * // a take read from a video: its own blinks and looks, no random blink laid over them
 * const fromTake: ExpressionFrame = { eyes: true };
 * character.setExpression('native', takeFrame, fromTake);
 * ```
 */
export interface ExpressionFrame {
  /**
   * The frame carries the eyes: it blinks and looks itself (a recording or an animation).
   * The character's random blink is not laid over it. Default false: speech that moves
   * the mouth alone keeps the character blinking.
   */
  readonly eyes?: boolean;
}

/**
 * A loaded character.
 *
 * @example
 * ```ts
 * scene.add(character.object3D);
 * character.play('idle');
 * character.setExpression('arkit52', { jawOpen: 0.3 });
 * // every frame: character.update(dt, camera)
 * ```
 */
export interface GameableCharacter {
  /** Add this to your scene. Move, turn and parent it like any `Object3D`; its feet are at its origin. */
  readonly object3D: Object3D;
  /**
   * The clip names this character can play, e.g. `idle`, `wave`: its own at once, the shared clip pack's added when
   * they are in ({@link clipsReady}).
   */
  readonly clips: readonly string[];
  /**
   * Resolves when the face can move. The character stands first, its face at rest (the rig
   * loads in after): the face's expression table and its UV binding come after it stands and are put
   * into it where it stands (no second copy of it on the card), its look at rest unchanged. Until then expressions
   * are held at rest (a line's mouth stays shut), and they come in over a third of a second after: a host starts a
   * spoken line once this has resolved. Resolved at once for a character loaded whole, and when it is disposed before
   * its face is in; never rejects (a face whose files do not come stays at rest, said in the console).
   */
  readonly faceReady: Promise<void>;
  /**
   * Resolves when the shared clip pack's clips are in {@link clips} (read after the character stands, off the page's
   * thread). A clip of the pack played before then plays when it is in, unless another is played meanwhile. Resolved at
   * once when there is none, and when the character is disposed before they are asked for.
   */
  readonly clipsReady: Promise<void>;
  /** The head's own expression space; native frames must have exactly `dim` coefficients. */
  readonly expressionSpace: {
    readonly kind: 'arkit52' | 'gnm' | 'gnm68';
    readonly dim: number;
  };
  /** The clip playing now (the one fading in, during a fade). */
  readonly clip: string;
  /** The optional life layer for conversation state and talking gestures. */
  readonly life: LifeLayer | null;
  /**
   * Play a body clip by name.
   *
   * Playing the clip that is already playing does nothing: a one-shot runs on to its end (and
   * returns to the looping clip as it would have), a looping clip keeps looping.
   *
   * @param name One of {@link clips}.
   * @param options Fade time and looping.
   * @returns Nothing.
   * @throws {Error} When the character has no clip by that name.
   */
  play(name: string, options?: PlayOptions): void;
  /**
   * Look at something: the eyes, the head and a little of the upper body turn toward it, over
   * whatever clip plays, and follow it while it moves (an `Object3D` such as your camera is
   * read every frame; so is a `Vector3` you keep changing). `null` hands the head back to the
   * clip.
   *
   * The shares are the Gameable studio's defaults ("Looks at you"): the face turns `head` of the
   * way (0.55, a tenth of the look taken by the upper body), and the eyes take `eyes` of what is
   * left (1: all of it). The head turns at most 45 degrees from the body, the eyes 35 more.
   *
   * @param target What to look at, in world space, or null.
   * @param options Each part's share, 0..1.
   * @returns Nothing.
   * @example
   * ```ts
   * character.lookAt(camera); // the visitor
   * character.lookAt(new Vector3(2, 1.5, 0), { head: 0.3 }); // a shelf, mostly with the eyes
   * character.lookAt(null); // back to the clip
   * ```
   */
  lookAt(target: Vector3 | Object3D | null, options?: LookAtOptions): void;
  /**
   * Attach the studio's trained UV head motion at runtime. Off until called.
   * Covered rows take the cage's expression Jacobian (including covariance and area-scaled depth)
   * instead of nearest-face or mouth translation motion. Uncovered rows keep their motion.
   * GNM1 maps cage vertices to the native head's vertex ids; no nearest-vertex matching is used.
   * Requires the default TSL deformation on WebGPU. Body skinning retains the package's existing policy.
   *
   * @param bytes The companion's GUV2 uvbind.bin or compact GUVZ (?z=1, currently .z3); null clears it.
   * @returns Resolves when GPU tables and normal passes are ready; replacements are atomic.
   * @throws {Error} On an incompatible file, row count, head map, concurrent call or unsupported deformation.
   * @example
   * ```ts
   * const response = await fetch(uvBindingUrl);
   * await character.setUvAttachment(await response.arrayBuffer());
   * await character.setUvAttachment(null);
   * ```
   */
  setUvAttachment(
    bytes: ArrayBuffer | null,
    options?: { decoderRows?: Uint32Array },
  ): Promise<void>;

  /**
   * DEC1, a texel character's facial expression decoder (studio texelDecoder.ts; the binding's DEC1 block): its
   * answer for the pose on its rows, 16 floats a decoder row in the order of the `decoderRows` given to
   * `setUvAttachment` (the mean's change at rest, the opacity's factor, the covariance at rest xx xy xz yy yz zz, one
   * unused, the colour's change, two unused: the studio's DECODER_FLOATS, layout 'cov6'), or null for the rows' own.
   * The decoder itself runs in the host (its worker); the engine draws its answer on the UV attachment's rows.
   *
   * @param frame The answer, or null.
   * @returns Nothing.
   */
  setFaceDecoderFrame(frame: Float32Array | null): void;

  /**
   * DEC1's physical cage (GPC1): the UV attachment's GNM1 head vertices moved from rest by these (x y z each, in the
   * binding's frame and order), in place of the engine head's own expression; null gives the cage back. Set it with the
   * decoder's answer for the same command, so no frame draws one command's cage with another's answer.
   *
   * @param moves `x y z` a GNM1 vertex, or null.
   * @returns Nothing.
   */
  setFaceCage(moves: Float32Array | null): void;

  /** The UV attachment's DEC1 rows and those on no covered row (drawn without it), or null without a decoder. */
  readonly faceDecoder: { rows: number; uncovered: number } | null;

  /**
   * DEC1 as the package carries it (character.json `faceDecoder`, opt-in at the packer): its entry (the block's place,
   * its rows, the physical route's files `cage`, `remap`, `basis` beside character.json) and whether the decoder's rows
   * went on with the package's own UV attachment and are still on (`applied`: false once the host's own
   * `setUvAttachment` replaced it), and why not (`reason`, null when applied: a block that did not read or whose rows do
   * not fit the binding, in which case the attachment went on without them). Null for a package without it.
   */
  readonly facePackageDecoder: {
    info: Readonly<Record<string, unknown>>;
    applied: boolean;
    reason: string | null;
  } | null;

  /**
   * DEC1's block (from its magic to the end of the UV attachment's file) for the host's decoder, once: the engine lets go
   * of it after. Available while the package's decoder is applied, until taken.
   *
   * @returns The block's bytes, or null.
   */
  takeFaceDecoderBlock(): ArrayBuffer | null;

  /**
   * Where the UV attachment the character was built with came from: 'package' when its package carries one
   * (`character.json`'s `uvAttachment`) and the engine applied it as it loaded, null otherwise. A host that sets its
   * own (`setUvAttachment`) does so only when this is not 'package'.
   */
  readonly uvAttachmentFrom?: 'package' | null;

  /**
   * Compensate each point's projected opacity per view. Off by default; installing a UV
   * binding takes its AA flag, and clearing the binding turns AA off. Stored opacity is unchanged.
   *
   * @param on Enable AA compensation with the studio's 0.075 pixel covariance blur.
   * @returns Nothing.
   * @example
   * ```ts
   * character.setAntialiased(true);
   * ```
   */
  setAntialiased(on: boolean): void;
  /**
   * Replace surface proportions with the studio's per-joint affine deltas, before skinning.
   * Centres and covariances take the same normalized weighted affine. Off by default.
   * Skeleton transforms remain supplied by the caller through setBonePose.
   *
   * @param names Package joint names in the same order as the affine blocks; omitted joints are identity.
   * @param affines Three row-major [A-I | offset] rows (12 finite floats) per name; null clears.
   * @returns Nothing.
   * @throws {Error} On invalid names/data or the vertex-only WebGL skin path.
   * @example
   * ```ts
   * character.setJointAffines(['Hips'], new Float32Array([
   *   0.1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
   * ]));
   * character.setJointAffines([], null);
   * ```
   */
  setJointAffines(names: readonly string[], affines: Float32Array | null): void;
  /**
   * Apply the studio's calibrated virtual-eye shear on rest centres and covariances.
   * Caller computes shearVector/viewSlope and converts centres/vectors into the package frame.
   * An explicit frame replaces procedural eye requests; null restores them. Off by default.
   *
   * @param frame Two eye volumes with effective radii, shear vectors and optional reach fade, or null.
   * @returns Nothing.
   * @throws {Error} For invalid values or the vertex-only WebGL skin path.
   * @example
   * ```ts
   * character.setEyeShear({
   *   left: { centre: [0.03, 1.6, 0], radius: 0.014, shear: [0.2, 0, 0] },
   *   right: { centre: [-0.03, 1.6, 0], radius: 0.014, shear: [0.2, 0, 0] },
   *   fade: [1, 1.35],
   * });
   * character.setEyeShear(null);
   * ```
   */
  setEyeShear(frame: EyeShear | null): void;
  /**
   * Set the face, in Apple ARKit's 52 blendshapes: an array of 52 weights in ARKit order, or
   * named weights (`{ jawOpen: 0.4, eyeBlinkLeft: 1 }`; names not given are 0; any
   * capitalisation). The weights
   * hold until the next call. Blinking carries on on top of ARKit input.
   *
   * Use `'native'` for the head's own GNM coefficients (see {@link expressionSpace}). Native
   * frames are copied, keep signed values without clamping, and replace non-finite values with 0.
   *
   * @param space `'arkit52'` or `'native'`.
   * @param weights ARKit weights in `[0, 1]` (clamped; `NaN` is 0), or exactly
   *   `expressionSpace.dim` native coefficients.
   * @param frame What the frame carries: `{ eyes: true }` for a recording or an animation
   *   that blinks and looks itself, such as a take read from a video. The character's random
   *   blink is not laid over such a frame; speech that moves the mouth alone omits it and
   *   keeps blinking.
   * @returns Nothing.
   * @throws {Error} For a native frame of the wrong length, or native input on an ARKit head.
   * @example
   * ```ts
   * if (character.expressionSpace.kind !== 'arkit52') {
   *   const frame = new Float32Array(character.expressionSpace.dim);
   *   frame[0] = -0.5; // signed coefficients from the head's lip-sync model
   *   character.setExpression('native', frame);
   * }
   * character.setExpression('arkit52', { jawOpen: 0.3 });
   * ```
   */
  setExpression(
    space: 'arkit52',
    weights: ArrayLike<number> | Readonly<Record<string, number>>,
    frame?: ExpressionFrame,
  ): void;
  /**
   * Set the face directly in the head's own space; see {@link expressionSpace}.
   *
   * @param space `'native'`.
   * @param weights Exactly `expressionSpace.dim` coefficients, copied without clamping;
   *   non-finite values become 0.
   * @param frame What the frame carries: `{ eyes: true }` for a recording or an animation
   *   that blinks and looks itself (the random blink is not laid over it).
   * @returns Nothing.
   * @throws {Error} For a different length, or a character whose space is `arkit52`.
   * @example
   * ```ts
   * if (character.expressionSpace.kind !== 'arkit52') {
   *   character.setExpression('native', new Float32Array(character.expressionSpace.dim));
   * }
   * ```
   */
  setExpression(space: 'native', weights: ArrayLike<number>, frame?: ExpressionFrame): void;
  /**
   * Advance the animation and pose the character. Call once per frame, before
   * `renderer.render(scene, camera)`.
   *
   * @param dt Seconds since the last frame.
   * @param camera The camera you render with (the character's colours depend on the view).
   * @returns Nothing.
   */
  update(dt: number, camera: Camera): void;
  /**
   * Multiply the character's colour (linear light): a tint to fit it into your scene's light.
   *
   * @param color Any three colour: `'#ffe6cc'`, `0xffe6cc`, a `Color`. White is none.
   * @returns Nothing.
   * @example
   * ```ts
   * character.setTint('#ffe6cc'); // a warm room
   * ```
   */
  setTint(color: ColorRepresentation): void;
  /**
   * Multiply the character's brightness, on top of the tint.
   *
   * @param exposure 1 is as captured; 1.2 is 20 % brighter.
   * @returns Nothing.
   * @example
   * ```ts
   * character.setExposure(0.9);
   * ```
   */
  setExposure(exposure: number): void;
  /**
   * Your own body pose on the bones: a pose your game solves itself (its physics, its fight maths), laid on
   * the skeleton after the clips and the head aim on every `update`, so your numbers are the last word on the
   * body while the face, the blinks and the eyes stay the character's own. `null` hands the body back to the
   * clips, the bones as they were when you took them. Read by reference every frame: keep the same `names`
   * array (bound to the bones once) and change the numbers in place; the hips are in metres as drawn.
   *
   * @param pose The pose, or null.
   * @returns Nothing.
   * @example
   * ```ts
   * const pose = { names: skeleton.names, rotations: myRotations, hips: { joint: 'hips', x: 0, y: 0.97, z: 0 } };
   * character.setBonePose(pose); // then each frame: write myRotations and pose.hips, call update
   * character.setBonePose(null); // the clips again
   * ```
   */
  setBonePose(pose: BonePose | null): void;
  /**
   * Whether the character casts a shadow into your scene's shadow maps, from its body mesh (a
   * character whose package has none casts nothing). The mesh is never drawn to the screen.
   */
  castShadow: boolean;
  /**
   * The character's measures as drawn, metres above its feet: the eyes, the head joint, the
   * head's top, the crown of its points (hair and all), the hips, the stature (floor to crown)
   * and its width. A framing or a camera is built from these, never from a number typed in.
   * Null for a package whose rig has no head.
   */
  readonly measures: CharacterMeasures | null;
  /**
   * How much larger (or smaller) it is drawn than it was exported, for the `height` option: 1
   * without it. The package's own measures are {@link measures} divided by it.
   */
  readonly scale: number;
  /**
   * Strand hair, when the package carries `hair/` (its guide strands as bone slots after the rig's
   * joints, simulated each frame): the slots, the sim's ms a frame, `reset()` after a teleport; null without it.
   */
  readonly hair: AosrigHairState | null;
  /**
   * The cloth, when the package carries `cloth/` (its garments simulated in the rig frame, its refit points on
   * them, the fill skinned, the replaced rows hidden): the pieces, the counts, its solver's milliseconds a frame,
   * `reset()`, `setParams()`; null for a character without it, loaded with `cloth: false`, or on WebGL2.
   */
  readonly cloth: AosrigClothState | null;
  /**
   * Remove the character from its parent and free its GPU memory. Idempotent.
   *
   * @returns Nothing.
   */
  dispose(): void;
}

/**
 * A share, kept in 0..1 (a non-number is 0).
 *
 * @param x The share asked for.
 * @returns It, clamped.
 */
const clampShare = (x: number): number => (x > 1 ? 1 : x > 0 ? x : 0);

/**
 * A look's shares, the Gameable studio's defaults (webapp viewer/attention.ts FOLLOW): the face
 * turns `head` of the way, the upper body `body` of it (inside the head's), the eyes all of what is
 * left.
 */
const LOOK = { head: 0.55, body: 0.1, eyes: 1 } as const;

/**
 * The aimed joints with the upper body's joint first, taking {@link LOOK}'s body share of the
 * look (so `body / head` of the aim); the neck and head share the rest as given.
 *
 * @param body The upper body's joint.
 * @param neck The neck and head joints and their fractions (summing to 1).
 * @returns The joints and fractions the animator takes.
 */
function withBody(body: string, neck: [string, number][]): [string, number][] {
  const b = LOOK.body / LOOK.head;
  return [[body, b], ...neck.map(([name, f]): [string, number] => [name, f * (1 - b)])];
}

/** Which joints the animator measures from and turns for head aim, per skeleton. */
const PROFILES = {
  // version 2: the aosrig-v2 (SOMA) skeleton the studio publishes
  v2: {
    bones: { root: 'Hips', head: 'Head' },
    headAim: withBody('Chest', [
      ['Neck1', 0.2],
      ['Neck2', 0.3],
      ['Head', 0.5],
    ]),
  },
  // version 1: aosrig_v0's glTF rig
  v1: {
    bones: { root: 'root', head: 'c_head' },
    headAim: withBody('c_spine3', [
      ['c_neck', 0.4],
      ['c_head', 0.6],
    ]),
  },
} as const;

/** The joints the animator measures from and turns for head aim. */
interface Profile {
  readonly bones: { readonly root: string; readonly head: string };
  readonly headAim: readonly (readonly [string, number])[];
}

/**
 * A creature's profile from its own skeleton: its root joint, its head (its root when it has
 * none) and the look shared over its first neck and its head (none without a head).
 *
 * @param skeleton The creature's skeleton.
 * @param bundle The package, for the creature's body by role.
 * @returns The profile.
 */
function creatureProfileOf(
  skeleton: NonNullable<AosrigSplatBundle['soma']>['skeleton'],
  bundle: AosrigSplatBundle,
): Profile {
  const root = skeleton.names[skeleton.hips];
  const headAt = skeleton.head ?? -1;
  if (headAt < 0) return { bones: { root, head: root }, headAim: [] };
  const head = skeleton.names[headAt];
  const neck = (bundle.creature?.necks[0] ?? []).filter((joint) => joint !== head);
  const aim: [string, number][] = neck.map((joint): [string, number] => [joint, 0.5 / neck.length]);
  aim.push([head, neck.length > 0 ? 0.5 : 1]);
  return { bones: { root, head }, headAim: aim };
}

/** Characters loaded and not yet disposed: the last one out lets the shared clip pack go. */
let liveCharacters = 0;

/**
 * Whether a clip loops, from `userData.aos.loop` (default true), as the studio writes it.
 *
 * @param clip The clip.
 * @returns True when it loops.
 */
function loops(clip: AnimationClip): boolean {
  const aos = (clip.userData as { aos?: { loop?: unknown } } | undefined)?.aos;
  return typeof aos?.loop === 'boolean' ? aos.loop : true;
}

/** Renderer names that mean the GPU is emulated on the CPU. */
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render driver/i;

/**
 * Whether the renderer runs in software: no GPU, the browser emulating one on the CPU
 * (SwiftShader, llvmpipe, Windows' basic render driver). A character draws there at well under a
 * frame a second, so {@link loadGameableCharacter} refuses it unless `allowSoftwareRenderer` is
 * set; an app can ask first and show its placeholder straight away.
 *
 * @param renderer The app's renderer, after `await renderer.init()`.
 * @returns True when it runs in software; false on a GPU or when the browser does not say.
 * @example
 * ```ts
 * await renderer.init();
 * if (isSoftwareRenderer(renderer)) showPlaceholder();
 * else scene.add((await loadGameableCharacter(renderer, url)).object3D);
 * ```
 */
export function isSoftwareRenderer(renderer: WebGPURenderer): boolean {
  const backend = (
    renderer as unknown as {
      backend?: {
        device?: { adapterInfo?: Partial<Record<string, unknown>> } | null;
        gl?: WebGL2RenderingContext | null;
      };
    }
  ).backend;
  // WebGPU: the device's adapter says so (Chrome 128+: `adapterInfo`, and `isFallbackAdapter`).
  const info = backend?.device?.adapterInfo;
  if (info) {
    if (info.isFallbackAdapter === true) return true;
    const text = ['vendor', 'architecture', 'device', 'description']
      .map((key) => (typeof info[key] === 'string' ? info[key] : ''))
      .join(' ');
    if (SOFTWARE_RENDERER.test(text)) return true;
  }
  // WebGL2: the context's renderer string (unmasked where the browser allows it).
  const gl = backend?.gl;
  if (gl) {
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const name: unknown = gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    if (typeof name === 'string' && SOFTWARE_RENDERER.test(name)) return true;
  }
  return false;
}

/**
 * Whether the page lets characters draw on a software renderer when the app does not say:
 * `globalThis.__gameableAllowSoftwareRenderer === true`. A headless capture browser with no GPU
 * (a sandbox taking a picture of a game nobody has open) sets it before the game loads, so the
 * characters are in its pictures without the game asking for `allowSoftwareRenderer` itself.
 *
 * @returns True when the page has opted in.
 * @example
 * ```ts
 * // in the capture browser, before the game's own scripts run
 * (globalThis as Record<string, unknown>).__gameableAllowSoftwareRenderer = true;
 * pageAllowsSoftwareRenderer(); // true
 * ```
 */
export function pageAllowsSoftwareRenderer(): boolean {
  return (
    (globalThis as { __gameableAllowSoftwareRenderer?: unknown })
      .__gameableAllowSoftwareRenderer === true
  );
}

/**
 * Whether the renderer draws on the WebGL2 fallback, or a clear error when it cannot take a
 * character: not initialised, or on WebGL2 with `allowWebGL: false`.
 *
 * @param renderer The app's renderer.
 * @param allowWebGL Accept the WebGL2 fallback instead of refusing it.
 * @returns True on the WebGL2 fallback.
 */
function checkRenderer(renderer: WebGPURenderer, allowWebGL: boolean): boolean {
  // three's renderer makes its backend in the constructor and sets `_initialized` in `init()`.
  const state = renderer as unknown as {
    _initialized?: boolean;
    backend?: { isWebGLBackend?: boolean };
  };
  if (state._initialized !== true) {
    throw new GameableCharacterError(
      'renderer-not-ready',
      'loadGameableCharacter: call `await renderer.init()` before loading a character.',
    );
  }
  const webgl = state.backend?.isWebGLBackend === true;
  if (webgl && !allowWebGL) {
    throw new GameableCharacterError(
      'webgpu-required',
      'loadGameableCharacter: the renderer is on the WebGL2 fallback (this browser has no ' +
        'WebGPU, or it is turned off) and `allowWebGL: false` refuses it. Use a browser with ' +
        'WebGPU (Chrome, Edge, Safari 26+), or leave `allowWebGL` on to draw on WebGL2 (slower).',
    );
  }
  return webgl;
}

/**
 * Free a material and the textures it holds.
 *
 * @param material A mesh's material, or several.
 * @returns Nothing.
 */
function disposeMaterial(material: Material | Material[] | undefined): void {
  for (const m of Array.isArray(material) ? material : material ? [material] : []) {
    for (const value of Object.values(m)) {
      if ((value as Partial<Texture> | null)?.isTexture === true) (value as Texture).dispose();
    }
    m.dispose();
  }
}

/**
 * Free a shadow caster: its geometry and its material.
 *
 * @param mesh The caster.
 * @returns Nothing.
 */
function disposeCaster(mesh: SkinnedMesh): void {
  mesh.removeFromParent();
  mesh.geometry.dispose();
  disposeMaterial(mesh.material);
}

/**
 * Version 2's body mesh: the package's `body.glb` at the bind, skinned on the skeleton's joints by name and bound to
 * the rig's bones with the skeleton's inverse binds, as the engine host binds it; under the rig, not drawn yet.
 *
 * @param body The skeleton, `body.glb`'s bytes and the rig's bones in the skeleton's order.
 * @param rig The rig.
 * @returns The meshes, already under the rig.
 */
async function bodyMeshes(
  body: { skeleton: SomaSkeleton; glb: Uint8Array | undefined; bones: Bone[] },
  rig: Object3D,
): Promise<SkinnedMesh[]> {
  const out: SkinnedMesh[] = [];
  const { skeleton, glb: bytes, bones } = body;
  if (!bytes) return out;
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const gltf = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    '',
  );
  const index = new Map(skeleton.names.map((name, i) => [name, i]));
  const sources: SkinnedMesh[] = [];
  gltf.scene.traverse((node) => {
    if ((node as Partial<SkinnedMesh>).isSkinnedMesh === true) sources.push(node as SkinnedMesh);
  });
  for (const source of sources) {
    const joints = source.skeleton.bones.map((bone) => {
      const i = index.get(bone.name);
      if (i === undefined)
        throw new Error(`body.glb skins a joint the skeleton lacks: ${bone.name}`);
      return i;
    });
    const mesh = new SkinnedMesh(source.geometry);
    mesh.bind(
      new Skeleton(
        joints.map((i) => bones[i]),
        joints.map((i) => skeleton.joints[i].inverseBind.clone()),
      ),
      source.bindMatrix,
    );
    rig.add(mesh);
    out.push(mesh);
  }
  // Only the skinned geometry is kept: everything else the file made is freed.
  gltf.scene.traverse((node) => {
    const mesh = node as Partial<SkinnedMesh>;
    if (mesh.isMesh !== true) return;
    if (!sources.includes(node as SkinnedMesh)) mesh.geometry?.dispose();
    disposeMaterial(mesh.material);
  });
  return out;
}

/**
 * The character's shadow casters: its body mesh, skinned to its own bones and never drawn to the
 * screen. Version 2: the package's `body.glb` (at the bind, skinned on the skeleton's joints by
 * name), bound to the rig's bones with the skeleton's inverse binds, as the engine host binds it.
 * Version 1: the rig glTF's own skinned meshes.
 *
 * @param body Version 2: the skeleton, `body.glb`'s bytes and the rig's bones in the skeleton's
 *   order. Undefined for version 1.
 * @param rig The rig.
 * @returns The meshes, already under the rig.
 */
async function shadowCasters(
  body: { skeleton: SomaSkeleton; glb: Uint8Array | undefined; bones: Bone[] } | undefined,
  rig: Object3D,
): Promise<SkinnedMesh[]> {
  const out: SkinnedMesh[] = [];
  const casting = (mesh: SkinnedMesh): void => {
    const material = new MeshBasicNodeMaterial();
    material.colorWrite = false;
    material.depthWrite = false;
    mesh.material = material;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    out.push(mesh);
  };
  if (body) {
    for (const mesh of await bodyMeshes(body, rig)) {
      mesh.name = 'GameableCharacterShadow';
      casting(mesh);
    }
    return out;
  }
  rig.traverse((node) => {
    if ((node as Partial<SkinnedMesh>).isSkinnedMesh === true) {
      disposeMaterial((node as SkinnedMesh).material);
      casting(node as SkinnedMesh);
    }
  });
  return out;
}

/**
 * The body rig and its clips: version 2's skeleton built from the package, or version 1's glTF.
 *
 * @param bundle The loaded package.
 * @returns The rig root, its clips and the joint profile.
 */
async function rigOf(bundle: AosrigSplatBundle): Promise<{
  rig: Object3D;
  animations: AnimationClip[];
  profile: Profile;
  /** Version 2: the rig's bones, in the skeleton's order. */
  bones?: Bone[];
}> {
  const soma = bundle.soma;
  if (soma) {
    const body = createSomaRig(soma.skeleton);
    return {
      rig: body.root,
      animations: soma.clips.map((clip) => somaAnimationClip(clip, soma.skeleton)),
      // a creature's own skeleton: its own root, head and neck
      profile:
        soma.skeleton.kind === 'creature' ? creatureProfileOf(soma.skeleton, bundle) : PROFILES.v2,
      bones: body.bones,
    };
  }
  const bytes = bundle.files.get('rig.glb');
  if (!bytes) throw new Error('the package has neither a version 2 skeleton nor rig.glb');
  // Only version 1's rig (and a shadow) needs a glTF parser: loaded on demand.
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const gltf = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    '',
  );
  // The glTF's meshes are the rig's, never drawn: the splats are the character.
  gltf.scene.traverse((node) => {
    if ((node as { isMesh?: boolean }).isMesh) node.visible = false;
  });
  return { rig: gltf.scene, animations: gltf.animations, profile: PROFILES.v1 };
}

/** Seconds a character's expressions take to come in once its face is in (it stands first, its face at rest). */
const FACE_FADE_S = 0.3;

/**
 * Load a character published from the Gameable studio into your own three.js app.
 *
 * `url` is the character's `character.json`; every file it names is fetched relative to it and
 * checked against its sha256 before use, so a URL on another origin is safe to load (the host
 * must send CORS headers; the studio does). Versions 1 and 2 of the package format load, plain
 * or packed.
 *
 * The renderer must be a `WebGPURenderer` (from `three/webgpu`) on real WebGPU, initialised.
 * The character uses the renderer's own device and needs no device limits above WebGPU's
 * defaults, so there is nothing to call before `renderer.init()`.
 *
 * @param renderer Your `WebGPURenderer`, after `await renderer.init()`.
 * @param url The character's `character.json`.
 * @param options The first clip, the mouth, tint, exposure and shadow, a custom `fetch`, progress,
 *   an abort signal, and `allowWebGL`.
 * @returns The character. Add `object3D` to your scene and call `update` every frame.
 * @throws {GameableCharacterError} `webgpu-required` on the WebGL2 fallback with `allowWebGL: false`,
 *   `renderer-not-ready` before `renderer.init()`, `load-failed` when the package cannot be read
 *   or has no clip named `options.clip`, `software-renderer` when the renderer runs in software.
 *
 * @example
 * ```ts
 * import { WebGPURenderer, Scene, PerspectiveCamera, Timer } from 'three/webgpu';
 * import { loadGameableCharacter } from 'gameable/three';
 *
 * const renderer = new WebGPURenderer({ antialias: true });
 * await renderer.init();
 * const scene = new Scene();
 * const camera = new PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 100);
 * camera.position.set(0, 1.5, 3.5);
 *
 * const character = await loadGameableCharacter(renderer, 'https://studio.example/.../character.json');
 * scene.add(character.object3D);
 * character.play('wave');
 *
 * const timer = new Timer();
 * renderer.setAnimationLoop((time) => {
 *   timer.update(time);
 *   character.update(timer.getDelta(), camera);
 *   renderer.render(scene, camera);
 * });
 * ```
 */
export async function loadGameableCharacter(
  renderer: WebGPURenderer,
  url: string,
  options: LoadGameableCharacterOptions = {},
): Promise<GameableCharacter> {
  const webgl = checkRenderer(renderer, options.allowWebGL !== false);
  const allowSoftware = options.allowSoftwareRenderer ?? pageAllowsSoftwareRenderer();
  if (!allowSoftware && isSoftwareRenderer(renderer)) {
    throw new GameableCharacterError(
      'software-renderer',
      'loadGameableCharacter: the renderer runs in software (no GPU: hardware acceleration is off, ' +
        'or the GPU is blocked), where a character draws at well under a frame a second. Show ' +
        'something else, or pass `allowSoftwareRenderer: true` to draw anyway.',
    );
  }

  let bundle: AosrigSplatBundle;
  let rig: Object3D, animations: AnimationClip[], profile: Profile;
  let rigBones: Bone[] | undefined;
  // The load and the build give the page back every few milliseconds: the app's scene keeps
  // drawing while the character is unpacked and put on the GPU.
  const pause = yieldingPause();
  try {
    bundle = await loadAosrigSplatBundle(url, options.signal, {
      pause,
      // The mouth's files: mouth_hidden.bin (how the face opens between the lips) always, and the
      // teeth's points (the inside) only when options.mouth draws them.
      mouth: true,
      teeth: options.mouth === true,
      ...(options.mouthMesh ? { mouthMesh: options.mouthMesh } : {}),
      hair: options.hair ?? true,
      cloth: !webgl && (options.cloth ?? true),
      corrective: true,
      sharedClips: true,
      ...(options.blinkRows ? { blinkRows: options.blinkRows } : {}),
      // He stands first (the rig loads in after): the face's expression table, its
      // UV binding and the shared clip pack come after (`bundle.later`). Not on WebGL2, nor in a shared cloud (its
      // face is built where it stands), nor lit (the face's build would read the body's surface again).
      standFirst: !webgl && !options.shared && options.lighting !== true,
      ...(options.clip !== undefined ? { standClip: options.clip } : {}),
      // the body's mesh only draws shadows: after he stands, unless he casts one from the start
      bodyLater: options.castShadow !== true,
      // His two programs built while his files still come: the head's from its header (in within a fifth of a
      // second), the deformation's from the points file's header (its first bytes). The mouth's size is known
      // before the build only without the closed mouth's points (1).
      ...(!webgl
        ? {
            onHeadLayout: (layout: GnmHeadLayout) => {
              prepareCharacterPrograms(renderer, { head: layout, joints: 0 });
            },
            onPointsHeader: (shCount: number, d: AosrigSplatDescriptor) => {
              const closedMouth =
                d.package?.files === undefined ||
                d.package.files.some((f) => f.path === 'mouth_hidden.bin');
              prepareCharacterPrograms(renderer, {
                joints: d.jointNames.length,
                shCount,
                mouthSize: closedMouth ? null : 1,
              });
            },
          }
        : {}),
      ...(options.fetch ? { fetch: options.fetch } : {}),
      ...(options.onProgress ? { onProgress: options.onProgress } : {}),
    });
    ({ rig, animations, profile, bones: rigBones } = await rigOf(bundle));
    if (options.clip !== undefined && !animations.some((clip) => clip.name === options.clip))
      throw new Error(
        `it has no clip "${options.clip}" (it has: ${animations.map((c) => c.name).join(', ')})`,
      );
  } catch (cause) {
    throw new GameableCharacterError(
      'load-failed',
      `loadGameableCharacter: ${url} could not be loaded: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    );
  }

  // What the shadow casters are made from, kept (not parsed) until castShadow first turns on.
  const shadowBody =
    bundle.soma && rigBones
      ? { skeleton: bundle.soma.skeleton, glb: bundle.files.get('body.glb'), bones: rigBones }
      : undefined;
  const object3D = new Group();
  object3D.name = 'GameableCharacter';
  object3D.add(rig);

  // In a cloud shared with other characters (the option `shared`): its slice of it, when there is room.
  const offered = options.shared && !webgl ? (sharedClouds.get(options.shared) ?? null) : null;
  const need =
    bundle.descriptor.splatCount +
    correctivePoints(bundle.corrective) +
    (bundle.cloth ? clothRowCount(bundle.cloth.manifest) : 0);
  const roomy = offered !== null && offered.largestFree >= need;
  const srgb = (bundle.descriptor.colorSpace ?? 'srgb') === 'srgb';
  const cloud = offered && roomy && srgb ? offered : null;
  const share = cloud !== null;
  if (offered && !cloud)
    console.warn(
      `loadGameableCharacter: ${url} draws in a cloud of its own: the shared cloud ${roomy ? 'is sRGB, its colours are not' : `has room for ${String(offered.largestFree)} points, it has ${String(need)}`}`,
    );
  // Its room taken now, in the same step as the check: a load beside it sees the room gone and draws in a
  // cloud of its own, rather than both counting on it and the second failing
  const slice = cloud ? sliceOf(cloud, cloud.allocate(need)) : null;
  let sink: CharacterSink | null = null;
  let teethSink: CharacterSink | null = null;
  let runtime: AosrigSplatRuntime | null = null;
  let animator: Animator | null = null;
  let life: LifeLayer | null = null;
  let expressionSpace: GameableCharacter['expressionSpace'];
  let measures: CharacterMeasures | null;
  /** The character's build on the renderer: the standing one, then (standing first) the face's behind it. */
  let build: (b: AosrigSplatBundle) => Promise<{
    runtime: AosrigSplatRuntime;
    sink: CharacterSink;
    teethSink: CharacterSink | null;
  }>;
  /** Standing first: the package's files the face's build takes, until it has. */
  let standFiles: Map<string, Uint8Array> | null = null;
  let scale = 1;
  try {
    // The file's colours (sRGB unless it says otherwise) on the studio's kernel: an sRGB
    // character blends on its sRGB values in the pass attachSrgbPass hooks into the scene. The
    // inside of the mouth: the teeth's points in a sink of their own, drawn with the mouth's mesh
    // into a small render of their own, then laid over the lips' opening. On WebGL2 three runs the
    // passes as transform feedback, and gameable/splat sorts on the CPU from a readback.
    // Lit: the body mesh under the rig for the build, so each point's surface direction is read from it (the rig
    // of a version 2 package is bones alone, and the build found no surface to read: every direction was guessed)
    const lit = options.lighting === true && !webgl;
    const surface = lit && shadowBody ? await bodyMeshes(shadowBody, rig) : [];
    build = (b: AosrigSplatBundle) =>
      buildAosrigCharacter({
        bundle: b,
        rig,
        renderer,
        webgl,
        mouth: options.mouth === true || options.mouthMesh !== undefined,
        ...(options.mouthMotion ? { mouthMotion: options.mouthMotion } : {}),
        ...(options.mouthMesh ? { mouthSettings: { mode: options.mouthMesh } } : {}),
        ...(lit ? { surfaceNormals: true } : {}),
        pause,
        makeSink: (request): Promise<CharacterSink> =>
          slice && request.kernel === 'studio'
            ? Promise.resolve(slice)
            : createAnimatedSplat(renderer, request),
        ...(cloud ? { frame: cloud.object3D } : {}),
        releaseBuffer: (attribute) => {
          releaseStorageAttribute(renderer, attribute);
        },
        // On WebGPU the head's inputs and the deformation's go to the card at the build, and their copies here go:
        // the card works from them every frame and nothing on this side reads them again. Kept, a page with two
        // fighters of a million points between them held about 650 MB of them after a garbage collection.
        ...(!webgl
          ? {
              acquireBuffer: (attribute: object) => acquireStorageGPUBuffer(renderer, attribute),
              releaseCopy: (attribute: object) => {
                releaseStorageCopies(renderer, [attribute]);
              },
            }
          : {}),
        onMouthError: (error) => {
          console.warn(`loadGameableCharacter: ${url} draws without its mouth interior:`, error);
        },
      });
    ({ runtime, sink, teethSink } = await build(bundle));
    // the points stand drawn as the face's UV binding, which comes after the stand, will draw them
    if (bundle.later?.uvAntialiased != null) runtime.setAntialiased(bundle.later.uvAntialiased);
    // the directions are read: the mesh goes (the shadows make their own when asked)
    for (const mesh of surface) disposeCaster(mesh);
    // (a shared cloud is in the scene once, where the app put it)
    if (!share) object3D.add(sink.object3D);
    // The character's own measures, off the rig at rest and its points while the bytes are here;
    // then, for a real height, the whole character scaled by the height over its stature, from
    // the floor between its feet (the rig's bones carry the points, the shadow and the look).
    {
      const ply = bundle.files.get('character.ply');
      const m = bundle.descriptor.plyToCharacter;
      // (its points read in slices: in one go about 25-30 ms of the page before he stood)
      const own = await characterMeasuresSliced(
        rig,
        SOMA_MEASURE_JOINTS,
        ply ? { ply, translate: [m[3], m[7], m[11]] } : undefined,
        pause,
      );
      if (options.height !== undefined) {
        if (own === null || !(own.stature > 0))
          console.warn(
            `loadGameableCharacter: ${url} has no stature to read (no head joint), so its height ${String(options.height)} m cannot be set; drawn as exported.`,
          );
        else {
          scale = options.height / own.stature;
          object3D.scale.setScalar(scale);
        }
      }
      measures =
        own === null
          ? null
          : {
              eyeY: own.eyeY * scale,
              headY: own.headY * scale,
              headTopY: own.headTopY * scale,
              crownY: own.crownY * scale,
              hipsY: own.hipsY * scale,
              hipsX: own.hipsX * scale,
              hipsZ: own.hipsZ * scale,
              feetY: own.feetY * scale,
              stature: own.stature * scale,
              width: own.width * scale,
            };
    }
    // The GPU has everything: drop the package's bytes (standing first, the face's build behind him takes them once
    // more, with the whole head).
    // (kept only where the face cannot be filled in place: there it is built again behind him)
    if ((bundle.later?.head || bundle.later?.uvAttachment) && !runtime.setExpressionTable)
      standFiles = new Map(bundle.files);
    else delete bundle.readAhead;
    bundle.files.clear();

    const mapper = runtime.mapper;
    expressionSpace = Object.freeze({
      kind: mapper.dim === ARKIT_NAMES.length ? 'arkit52' : mapper.dim === 68 ? 'gnm68' : 'gnm',
      dim: mapper.dim,
    });
    // Capture the holds and the gesture rig before the animator starts the first clip.
    if (options.life) {
      const joints = SOMA_LIFE_JOINTS;
      const bodyJoints = [
        joints.hips,
        joints.spineLow,
        joints.spineMid,
        joints.chest,
        ...joints.clavicles,
        ...joints.neck.map(([name]) => name),
        ...joints.legs.flatMap(({ thigh, shin, foot }) => [thigh, shin, foot]),
      ];
      const missing = bodyJoints.filter((name) => !rig.getObjectByName(name));
      if (missing.length > 0) {
        console.warn(
          `loadGameableCharacter: ${url} has no life layer (missing SOMA joints: ${missing.join(', ')})`,
        );
      } else {
        life = createLifeLayer({
          root: rig,
          joints,
          setting: readLifeSetting(options.life === true ? bundle.descriptor.life : options.life),
          holds: readHolds(bundle.descriptor.holds)?.joints,
          seed: 17,
        });
      }
    }
    animator = createAnimator({
      root: rig,
      expressionSpace: { ...expressionSpace, map: mapper.map },
      bones: profile.bones,
      headAim: { joints: profile.headAim, share: LOOK.head, eyeShare: LOOK.eyes },
      life,
    });
  } catch (cause) {
    runtime?.dispose();
    sink?.dispose();
    slice?.dispose();
    teethSink?.dispose();
    throw new GameableCharacterError(
      'load-failed',
      `loadGameableCharacter: ${url} loaded but could not be built: ${String(cause)}`,
      { cause },
    );
  }

  // The build on screen: the standing one, then (standing first) the face's, which takes its place.
  let live = { runtime, sink, teethSink };
  // The sRGB pass on the scene the character is in (attached on the first update there).
  let pass: SrgbPass | null = null;
  let passScene: Scene | null = null;

  const clips = new Map<string, { clip: AnimationClip; loop: boolean }>();
  // How each clip is registered with the animator now: its own setting until `play` overrides it.
  const looping = new Map<string, boolean>();
  for (const clip of animations) {
    const loop = loops(clip);
    animator.addClip(clip.name, clip, { loop });
    clips.set(clip.name, { clip, loop });
    looping.set(clip.name, loop);
  }
  const names = [...clips.keys()];

  const state = {
    clips: [] as CharacterClipRequest[],
    velocity: [0, 0, 0] as [number, number, number],
    grounded: true,
    lookAt: null as [number, number, number] | null,
    expression: undefined as Float32Array | undefined,
    expressionEyes: false,
  };
  // What the character looks at (lookAt), read into state.lookAt every frame.
  let lookTarget: Vector3 | Object3D | null = null;
  const lookPoint = new Vector3();
  const facing = new Vector3();
  const rigTurn = new Quaternion();
  // The aimed bones: the animator folds its head aim into bodyPose and leaves three's bones alone
  // (a rig backend reading jointOverrides would apply it twice), but here the bones ARE what the
  // character is skinned from, so the aim is put onto them after each update and taken off again
  // before the next (a clip without a track for a bone would otherwise keep last frame's aim).
  const aimBones = profile.headAim.flatMap(([joint]) => {
    const bone = rig.getObjectByName(joint);
    return bone ? [{ joint, bone, base: new Quaternion(), aimed: false }] : [];
  });
  const aimDelta = new Quaternion();
  // The app's own body pose (setBonePose): written after the clips and the aim, before the points are posed.
  let boneWanted: BonePose | null = null;
  const boneWriter = new BonePoseWriter(rig, (message) => {
    console.warn(`loadGameableCharacter: ${url} ${message}`);
  });
  // The colour scale: tint times exposure, in linear light, on the splat itself.
  const tint = new Color(options.tint ?? 0xffffff);
  let exposure = options.exposure ?? 1;
  const applyColor = (): void => {
    const r = tint.r * exposure,
      g = tint.g * exposure,
      b = tint.b * exposure;
    live.sink.setColorScale(r, g, b);
    // the inside of the mouth is lit as the rest of the character is
    live.teethSink?.setColorScale(r, g, b);
  };
  applyColor();
  // The shadow casters, made the first time castShadow turns on.
  let shadow = false;
  let casters: SkinnedMesh[] = [];
  let castersMade: Promise<void> | null = null;
  const setShadow = (on: boolean): void => {
    const turned = on !== shadow;
    shadow = on;
    for (const mesh of casters) mesh.visible = on;
    if (!on || !turned || castersMade) return;
    // (standing first, the body's mesh comes after the stand: asked for now)
    const body = shadowBody && !shadowBody.glb ? bundle.later?.body : null;
    castersMade = (
      body ? body().then((glb) => (shadowBody ? (shadowBody.glb = glb) : glb)) : Promise.resolve()
    )
      .then(() => shadowCasters(shadowBody, rig))
      .then((made) => {
        if (disposed) {
          for (const mesh of made) disposeCaster(mesh);
          return;
        }
        casters = made;
        for (const mesh of casters) mesh.visible = shadow;
      })
      .catch((error: unknown) => {
        console.warn(`loadGameableCharacter: ${url} casts no shadow:`, error);
        // (its mesh did not come: asked for again when shadows are turned on again)
        if (body) castersMade = null;
      })
      .finally(() => {
        if (shadowBody) shadowBody.glb = undefined;
      });
  };
  const restoreAim = (): void => {
    for (const aim of aimBones) {
      if (aim.aimed) aim.bone.quaternion.copy(aim.base);
      aim.aimed = false;
    }
  };
  const applyAim = (): void => {
    for (const aim of aimBones) {
      const q = animator.jointOverrides.get(aim.joint);
      if (q === undefined) continue;
      aim.base.copy(aim.bone.quaternion);
      aimDelta.set(q[0], q[1], q[2], q[3]);
      aim.bone.quaternion.premultiply(aimDelta);
      aim.aimed = true;
    }
  };
  // The clip fading in, the one fading out, and where a one-shot returns to (clipDrive.ts).
  // (kept: the shared pack's clips are added to it when they are in)
  const driveClips = new Map(
    [...clips].map(([name, c]) => [name, { duration: c.clip.duration, loop: c.loop }]),
  );
  const drive = createClipDrive(driveClips, (requests) => {
    state.clips.length = 0;
    state.clips.push(...requests);
    animator.setState(state);
  });

  const arkit = new Float32Array(ARKIT_NAMES.length);
  const native = new Float32Array(expressionSpace.dim);

  let disposed = false;
  /** Read through a call: a load's later steps await, and dispose() can run meanwhile. */
  const isDisposed = (): boolean => disposed;
  let blanked = false;

  // STANDING FIRST: the whole face rig is not loaded with the character; it loads in after. He stands on his points,
  // bindings, skeleton and own clips, his face at rest (the expression table zero); after his first frame the rest
  // comes: the whole head, its table written into his head's buffer on the card in slices, and the face's UV binding
  // put on (no second build: one copy of him on the card), and the shared pack's clips, read off the page's thread. His
  // expressions are held at rest until his face is in, then come in over FACE_FADE_S. (Where the face cannot be filled
  // in place it is built behind him and shown between two frames: `face`.)
  const later = bundle.later;
  let drawnOnce = false;
  let sayDrawn: () => void = () => undefined;
  const drawn = new Promise<void>((resolve) => {
    sayDrawn = resolve;
  });
  /** How much of the animator's expression the face shows: 0 until the face is in, then up to 1 over FACE_FADE_S. */
  let faceWeight = later?.head || later?.uvAttachment ? 0 : 1;
  let faceIn = faceWeight === 1;
  let sayFaceReady: () => void = () => undefined;
  const faceReady = new Promise<void>((resolve) => {
    sayFaceReady = resolve;
  });
  const sayFace = (): void => {
    faceIn = true;
    sayFaceReady();
  };
  let held: Float32Array | null = null;
  /** The expression this frame: the animator's, held at rest until the face is in and faded in after. */
  const expressionNow = (dt: number): Float32Array => {
    const e = animator.expression;
    if (faceIn && faceWeight < 1)
      faceWeight = Math.min(1, faceWeight + Math.max(0, dt) / FACE_FADE_S);
    if (faceWeight >= 1) return e;
    if (held?.length !== e.length) held = new Float32Array(e.length);
    for (let i = 0; i < e.length; i++) held[i] = e[i] * faceWeight;
    return held;
  };
  let face: {
    runtime: AosrigSplatRuntime;
    sink: CharacterSink;
    teethSink: CharacterSink | null;
    written: boolean;
  } | null = null;
  // Keep the public setter and the package's sliced installation from competing for the GPU setter.
  // A rejected host write leaves the package eligible. A successful one also survives a two-runtime face swap.
  let uvTail = later?.uvAttachment || standFiles ? Promise.resolve() : null;
  let uvWrites = 0;
  type HostUv = Parameters<GameableCharacter['setUvAttachment']>;
  let hostUv: HostUv | null = null;
  const enqueueUv = (write: () => Promise<void>): Promise<void> => {
    uvWrites++;
    const pending = (uvTail ?? Promise.resolve()).then(write).finally(() => {
      uvWrites--;
      if (uvWrites === 0 && faceIn) uvTail = null;
    });
    uvTail = pending.catch(() => {});
    return pending;
  };
  const uvRuntime = () => face?.runtime ?? live.runtime;
  const finishFace = (): void => {
    hostUv = null;
    if (uvWrites === 0) uvTail = null;
    sayFace();
  };
  const swapFace = (made: NonNullable<typeof face>): void => {
    const old = live;
    made.sink.object3D.visible = true;
    old.sink.object3D.removeFromParent();
    live = { runtime: made.runtime, sink: made.sink, teethSink: made.teethSink };
    face = null;
    applyColor();
    old.runtime.dispose();
    old.sink.dispose();
    old.teethSink?.dispose();
    finishFace();
  };
  let packPending = later?.sharedClips != null;
  /** Which `play` this is: one that waits for the pack plays only when no other came after it. */
  let plays = 0;
  const soma = bundle.soma;
  const clipsReady: Promise<void> =
    later?.sharedClips && soma
      ? drawn
          .then(() => (isDisposed() ? [] : (later.sharedClips?.(pause) ?? [])))
          .then((more) => {
            if (disposed) return;
            for (const c of more) {
              const clip = somaAnimationClip(c, soma.skeleton);
              const loop = loops(clip);
              animator.addClip(clip.name, clip, { loop });
              clips.set(clip.name, { clip, loop });
              looping.set(clip.name, loop);
              driveClips.set(clip.name, { duration: clip.duration, loop });
              names.push(clip.name);
            }
          })
          .catch((error: unknown) => {
            console.info(`loadGameableCharacter: ${url} plays its own clips only:`, error);
          })
          .finally(() => {
            packPending = false;
          })
      : Promise.resolve();
  if (later?.head || later?.uvAttachment) {
    void drawn
      .then(async () => {
        if (isDisposed()) return;
        const [head, uv] = await Promise.all([later.head?.(), later.uvAttachment?.()]);
        if (isDisposed()) return;
        const standing = live.runtime;
        if (standing.setExpressionTable) {
          if (head) await standing.setExpressionTable(head);
          if (uv) {
            await enqueueUv(async () => {
              if (isDisposed()) return;
              const info = bundle.descriptor.faceDecoder;
              if (hostUv && !info) return;
              await standing.setPackageUvAttachment?.(
                hostUv && info
                  ? {
                      faceDecoderRefused: {
                        info,
                        reason: "the package's UV attachment was replaced by setUvAttachment",
                      },
                    }
                  : uv,
              );
            });
            await uvTail;
          }
          if (!isDisposed()) finishFace();
          return;
        }
        await enqueueUv(async () => {
          if (isDisposed() || !standFiles) return;
          const files = new Map(standFiles);
          standFiles = null;
          if (head) files.set('head.aosrig', head);
          const whole: AosrigSplatBundle = { ...bundle, ...uv, files };
          delete whole.later;
          // The bindings read ahead are read again for strand hair, whose rows re-bind as they are packed.
          if (whole.hair) delete whole.readAhead;
          delete bundle.readAhead;
          const made = await build(whole);
          try {
            if (hostUv && !isDisposed()) await made.runtime.setUvAttachment(...hostUv);
            if (!isDisposed()) {
              made.sink.object3D.visible = false;
              object3D.add(made.sink.object3D);
              face = { ...made, written: false };
              return;
            }
          } finally {
            if (!face) {
              made.runtime.dispose();
              made.sink.dispose();
              made.teethSink?.dispose();
            }
          }
        });
      })
      .catch((error: unknown) => {
        console.warn(`loadGameableCharacter: ${url} keeps its face at rest:`, error);
        standFiles = null;
        delete bundle.readAhead;
        finishFace();
      });
  } else sayFace();

  const character: GameableCharacter = {
    object3D,
    expressionSpace,
    measures,
    scale,
    get hair() {
      return live.runtime.hair;
    },
    get cloth() {
      return live.runtime.cloth;
    },
    clips: names,
    life,
    faceReady,
    clipsReady,
    get clip() {
      return drive.current;
    },
    play(name, playOptions = {}) {
      if (disposed) return;
      // a clip asked for before the shared pack is in: played when it is in, unless another is played meanwhile
      const mine = ++plays;
      if (!clips.has(name) && packPending) {
        void clipsReady.then(() => {
          if (isDisposed() || mine !== plays) return;
          if (clips.has(name)) character.play(name, playOptions);
          else
            console.warn(
              `GameableCharacter.play: no clip "${name}"; this character has ${names.join(', ')}`,
            );
        });
        return;
      }
      const entry = clips.get(name);
      const loop = playOptions.loop ?? entry?.loop;
      // The animator loops a clip as it was registered: registered again when the caller asks
      // otherwise (the drive handles the return to the looping clip).
      if (entry && loop !== undefined && loop !== looping.get(name) && name !== drive.current) {
        animator.addClip(name, entry.clip, { loop });
        looping.set(name, loop);
      }
      drive.play(name, playOptions);
    },
    setTint(color) {
      tint.set(color);
      applyColor();
    },
    setExposure(value) {
      exposure = Number.isFinite(value) && value >= 0 ? value : 1;
      applyColor();
    },
    setEyeShear(frame) {
      if (!disposed) live.runtime.setEyeShear(frame);
    },
    setAntialiased(on) {
      if (!disposed) live.runtime.setAntialiased(on);
    },
    async setUvAttachment(bytes, options) {
      if (disposed) return;
      const write = async (): Promise<void> => {
        if (isDisposed()) return;
        const target = uvRuntime();
        await (options ? target.setUvAttachment(bytes, options) : target.setUvAttachment(bytes));
        if (isDisposed()) return;
        if (face) face.written = false;
        else if (standFiles)
          hostUv = [
            bytes?.slice(0) ?? null,
            options?.decoderRows ? { decoderRows: options.decoderRows.slice() } : undefined,
          ];
        else if (uvTail && !faceIn) hostUv = [null];
      };
      if (uvTail) await enqueueUv(write);
      else await write();
    },
    setFaceDecoderFrame(frame) {
      if (!disposed) uvRuntime().setFaceDecoderFrame(frame);
    },
    setFaceCage(moves) {
      if (!disposed) uvRuntime().setFaceCage(moves);
    },
    get faceDecoder() {
      return uvRuntime().faceDecoder();
    },
    get facePackageDecoder() {
      const target = uvRuntime();
      const fd = target.facePackageDecoder;
      if (!fd) return null;
      const applied =
        fd.applied && target.uvAttachmentFrom === 'package' && target.faceDecoder() !== null;
      return {
        info: fd.info,
        applied,
        reason: applied ? null : (fd.reason ?? "the decoder's rows are not on"),
      };
    },
    takeFaceDecoderBlock() {
      const target = uvRuntime();
      const fd = target.facePackageDecoder;
      if (
        disposed ||
        !fd?.block ||
        !fd.applied ||
        target.uvAttachmentFrom !== 'package' ||
        target.faceDecoder() === null
      )
        return null;
      const out = fd.block.slice().buffer;
      fd.block = null;
      return out;
    },
    get uvAttachmentFrom() {
      return uvRuntime().uvAttachmentFrom ?? null;
    },
    setJointAffines(names, affines) {
      if (!disposed) live.runtime.setJointAffines(names, affines);
    },
    setBonePose(pose) {
      if (disposed) return;
      boneWanted = pose;
    },
    get castShadow() {
      return shadow;
    },
    set castShadow(on) {
      if (!disposed) setShadow(on);
    },
    lookAt(target, lookOptions = {}) {
      if (disposed) return;
      lookTarget = target;
      animator.headAim.share = clampShare(lookOptions.head ?? LOOK.head);
      animator.headAim.eyeShare = clampShare(lookOptions.eyes ?? LOOK.eyes);
      if (target === null) {
        state.lookAt = null;
        animator.setState(state);
      }
    },
    setExpression(space, weights, frame?: ExpressionFrame) {
      // Checked at run time too: a JavaScript caller is not held to the type.
      if ((space as string) !== 'arkit52' && (space as string) !== 'native') {
        throw new Error(
          `GameableCharacter.setExpression: unknown space "${space as string}"; use 'arkit52' or 'native'`,
        );
      }
      if (disposed) return;
      if (space === 'native') {
        if (expressionSpace.kind === 'arkit52') {
          throw new Error(
            "GameableCharacter.setExpression: this character's expression space is arkit52",
          );
        }
        const frame = weights as ArrayLike<number>;
        if (frame.length !== native.length) {
          throw new Error(
            `GameableCharacter.setExpression: native weights length ${String(frame.length)} must equal the character's expression dimension ${String(native.length)}`,
          );
        }
        for (let i = 0; i < native.length; i++) {
          const value = frame[i];
          native[i] = Number.isFinite(value) ? value : 0;
        }
        state.expression = native;
      } else {
        writeArkitWeights(weights, arkit);
        state.expression = arkit;
      }
      state.expressionEyes = frame?.eyes === true;
      animator.setState(state);
    },
    update(dt, camera) {
      if (disposed) return;
      drive.update(dt);
      if (lookTarget) {
        if ((lookTarget as Partial<Vector3>).isVector3 === true)
          lookPoint.copy(lookTarget as Vector3);
        else (lookTarget as Object3D).getWorldPosition(lookPoint);
        state.lookAt = [lookPoint.x, lookPoint.y, lookPoint.z];
        animator.setState(state);
      }
      // The character's facing in the world (an app turns object3D, not the rig's root).
      rig.getWorldQuaternion(rigTurn);
      facing.set(0, 0, 1).applyQuaternion(rigTurn);
      restoreAim();
      const bodyYaw = Math.atan2(facing.x, facing.z);
      animator.update(dt, life ? { bodyYaw, camera } : { bodyYaw });
      applyAim();
      if (boneWanted !== null) boneWriter.write(boneWanted, scale);
      else if (boneWriter.driven) boneWriter.release();
      if (share) {
        // In a shared cloud the character's points are not under its object3D: hidden, its slice is
        // blanked (once), and written again on the first update it is shown; a hidden parent hides it too
        if (!shownInTree(object3D)) {
          if (!blanked) live.sink.hide?.();
          blanked = true;
        } else {
          blanked = false;
          live.runtime.render(expressionNow(dt), animator.gaze, camera, dt);
          live.sink.object3D.visible = true;
        }
      } else {
        live.runtime.render(expressionNow(dt), animator.gaze, camera, dt);
        live.sink.object3D.visible = true;
        // Standing first: the face's build, made behind him, is written one frame hidden, then takes his place between
        // two frames (the same points at the same pose, the face at rest the same), and the standing one goes.
        if (face) {
          face.runtime.render(expressionNow(0), animator.gaze, camera, dt);
          if (face.written && uvWrites === 0) swapFace(face);
          else face.written = true;
        }
        if (!drawnOnce) {
          drawnOnce = true;
          sayDrawn();
        }
      }
      // The scene it is in draws its splats in the sRGB pass (one pass per scene, shared), unless
      // the app attaches the pass itself.
      if (options.attachPass === false) return;
      let root: Object3D = object3D;
      while (root.parent) root = root.parent;
      const scene = (root as Partial<Scene>).isScene === true ? (root as Scene) : null;
      if (scene !== passScene) {
        pass?.dispose();
        pass = scene ? attachSrgbPass(renderer, scene) : null;
        passScene = scene;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      // what a host waits for settles, whatever had come
      sayDrawn();
      sayFace();
      liveCharacters -= 1;
      if (liveCharacters === 0) releaseSharedClips();
      object3D.removeFromParent();
      animator.dispose();
      live.runtime.dispose();
      live.sink.dispose();
      live.teethSink?.dispose();
      if (face) {
        face.runtime.dispose();
        face.sink.object3D.removeFromParent();
        face.sink.dispose();
        face.teethSink?.dispose();
        face = null;
      }
      standFiles = null;
      hostUv = null;
      pass?.dispose();
      pass = null;
      for (const mesh of casters) disposeCaster(mesh);
      casters = [];
    },
  };

  liveCharacters += 1;
  // What a crowd reads of it (crowd.ts): the runtime as it is now, the rig and the clips
  Object.defineProperty(character, CROWD_HOOK, {
    value: {
      get runtime() {
        return disposed ? null : live.runtime;
      },
      rig,
      animations,
      scale,
      // the crowd draws its copies into its own cloud: this character's goes (it is never updated again)
      releaseOwnCloud() {
        if (!share) live.sink.dispose();
      },
    },
    enumerable: false,
  });
  if (options.castShadow === true) setShadow(true);
  const first = options.clip ?? (clips.has('idle') ? 'idle' : names[0]);
  if (first) character.play(first);
  return character;
}

/**
 * A cloud of points that several characters draw into, so their points are sorted together.
 *
 * Splats sort only within one object (`docs/concepts/splats.md`, Draw order). Two characters each in a cloud of
 * their own are drawn one whole after the other, and wherever they overlap on screen the second covers the
 * first, whichever is nearer: a fighter's arm round the other's legs is drawn behind them, then, a moment
 * later, his whole body in front. Characters loaded with this as their `shared` option each write their points
 * into a slice of the one cloud, which sorts and draws them all at once, every point in its true order.
 *
 * @example
 * ```ts
 * const cloud = await createSharedCharacterSplat(renderer, { capacity: 800_000 });
 * scene.add(cloud.object3D);
 * const fighter = await loadGameableCharacter(renderer, url, { shared: cloud });
 * cloud.setExposure(1.2); // every character in it
 * ```
 */
export interface SharedCharacterSplat {
  /** Add it to the scene once, where the characters are. Each character stands where its own object3D is. */
  readonly object3D: Object3D;
  /** Points it holds. */
  readonly capacity: number;
  /** Points not given to a character yet. */
  readonly available: number;
  /** False on the WebGL2 fallback: there each character draws in a cloud of its own. */
  readonly sorted: boolean;
  /** A colour to multiply every character in the cloud by (see `GameableCharacter.setTint`). */
  setTint(color: ColorRepresentation): void;
  /** A multiplier on the brightness of every character in the cloud (see `GameableCharacter.setExposure`). */
  setExposure(value: number): void;
  /**
   * Light every character in the cloud with the scene's lights (directional, spot, point, hemisphere and
   * ambient, as three lights a mesh), mixed with the light each was captured in by `emissionWeight`; null draws
   * them as captured again, the default. Load the characters with `lighting: true` for their surface directions.
   * Call it when the list of lights changes, not every frame: the lights themselves stay live. Does nothing on the
   * WebGL2 fallback.
   *
   * @example
   * ```ts
   * import { AmbientLight, SpotLight } from 'three/webgpu';
   * const spot = new SpotLight(0xff9a5c, 46, 0, Math.PI / 5, 0.6, 2);
   * cloud.setLighting({
   *   radianceSH: Array.from({ length: 9 }, () => [0, 0, 0] as const),
   *   spotLights: [spot], ambientLights: [new AmbientLight(0x2a2230, 1)],
   *   emissionWeight: 0.25, diffuseWeight: 1, wrap: 0.3,
   * });
   * ```
   */
  setLighting(lighting: SplatEnvironmentLighting | null): void;
  /** Free the cloud (dispose its characters first). */
  dispose(): void;
}

/**
 * The options of {@link createSharedCharacterSplat}.
 *
 * @example
 * ```ts
 * // two fighters of about 150,000 points each, on a stage 8 m across
 * const options = { capacity: 400_000, bounds: { center: [0, 1, 0], radius: 8 } };
 * ```
 */
export interface CreateSharedCharacterSplatOptions {
  /**
   * Points it can hold, fixed for its life: the characters it will hold added up (a character's points are its
   * package's `splatCount` plus its pose corrections and cloth rows; a character it has no room for draws on its own).
   */
  readonly capacity: number;
  /**
   * Where its characters stay, in the frame of the object it is added to: a sphere (centre, radius in metres).
   * The sort spreads its 4096 depth steps across it, so a sphere much larger than the stage costs precision.
   * Default: 12 m round the origin.
   */
  readonly bounds?: { readonly center: [number, number, number]; readonly radius: number };
}

/** The clouds made here, by their handle. */
const sharedClouds = new WeakMap<SharedCharacterSplat, AnimatedSplat>();

/**
 * Make a cloud for several characters to draw into, sorted together (see {@link SharedCharacterSplat}).
 *
 * @param renderer Your `WebGPURenderer`, after `await renderer.init()`.
 * @param options Its capacity and where its characters stay.
 * @returns The cloud. Add `object3D` to your scene, then load each character with `{ shared: cloud }`.
 *
 * @example
 * ```ts
 * const cloud = await createSharedCharacterSplat(renderer, { capacity: 800_000 });
 * scene.add(cloud.object3D);
 * const a = await loadGameableCharacter(renderer, urlA, { shared: cloud });
 * const b = await loadGameableCharacter(renderer, urlB, { shared: cloud });
 * scene.add(a.object3D, b.object3D);
 * ```
 */
export async function createSharedCharacterSplat(
  renderer: WebGPURenderer,
  options: CreateSharedCharacterSplatOptions,
): Promise<SharedCharacterSplat> {
  const webgl = checkRenderer(renderer, true);
  if (webgl) {
    return {
      object3D: new Group(),
      capacity: 0,
      available: 0,
      sorted: false,
      setTint() {},
      setExposure() {},
      setLighting() {},
      dispose() {},
    };
  }
  const bounds = options.bounds ?? { center: [0, 0, 0] as [number, number, number], radius: 12 };
  const splat = await createAnimatedSplat(renderer, {
    capacity: options.capacity,
    boundingSphere: { center: bounds.center, radius: bounds.radius },
    colorSpace: 'srgb',
    kernel: 'studio',
  });
  splat.object3D.name = 'GameableSharedCharacters';
  // Hidden until a character in it has drawn (and with it attached the sRGB pass to the scene)
  splat.object3D.visible = false;
  const tint = new Color(0xffffff);
  let exposure = 1;
  const applyColor = (): void => {
    splat.setColorScale(tint.r * exposure, tint.g * exposure, tint.b * exposure);
  };
  const handle: SharedCharacterSplat = {
    object3D: splat.object3D,
    capacity: splat.capacity,
    get available() {
      return splat.available;
    },
    sorted: true,
    setTint(color) {
      tint.set(color);
      applyColor();
    },
    setExposure(value) {
      exposure = Number.isFinite(value) && value >= 0 ? value : 1;
      applyColor();
    },
    setLighting(lighting) {
      splat.splat.setEnvironmentLighting(lighting);
    },
    dispose() {
      sharedClouds.delete(handle);
      splat.object3D.removeFromParent();
      splat.dispose();
    },
  };
  sharedClouds.set(handle, splat);
  return handle;
}

export {
  createCrowd,
  type CreateCrowdOptions,
  type Crowd,
  type CrowdCharacter,
  type CrowdCover,
  type CrowdFocus,
  type CrowdMember,
  type CrowdStats,
} from './crowd.js';
