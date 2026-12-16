import { gameUrl } from '@gameable/assets';
import type { AssetFetchInit } from '@gameable/core';
import type { ArkitToGnmOptions } from '../expression/arkitToGnmDefault.js';

import type { GnmHeadLayout } from '../rig/gnm/gnmNode.js';
import { parseAosRig } from '../rig/gnm/gnmPack.js';
import { sha256Hex, sha256Of, type HashedFile, warmHashWorker } from './fileHash.js';
import {
  lipShadeTables,
  lipShadeTablesSliced,
  parseLipShade,
  parseLipShadeSliced,
  type LipShade,
} from './lipShade.js';
import { parseTeethInfo, restVertices, type AosrigTeethFiles, type TeethInfo } from './mouth.js';
import { parseMouthMeshInfo, type AosrigMouthMeshFiles } from './mouthGlb.js';
import { parseMouthHidden } from './mouthHidden.js';
import {
  isPackedBindings,
  isPackedSplats,
  unpackBindings,
  unpackBindingsAsync,
  unpackSplats,
  unpackSplatsAsync,
} from './packed.js';
import {
  CORRECTIVE_FILES,
  parseCorrectiveIndex,
  parseFade,
  parseSide,
  type CorrectiveInfo,
} from './corrective.js';
import { parseClipFileOffThread } from './clipFileWorker.js';
import { uvAttachmentAntialiased } from './uvAttachment.js';
import {
  levelLine,
  levelOfPackage,
  levelVerdict,
  siblingLevelUrl,
  type CharacterLevel,
} from './level.js';
import {
  parseCreatureSkeleton,
  parseSomaClips,
  parseSomaClipsSliced,
  parseSomaSkeleton,
  type SomaClip,
  type SomaSkeleton,
} from './soma.js';
import {
  CREATURE_SKIN_PLAYED,
  creatureBindings,
  parseCreatureSkin,
  playedSkin,
  readCreatureBody,
  type CreatureBody,
} from './creature.js';

/**
 * How a character's points are drawn: three's own (`'engine'`: 2 sigma, the small-point fade of the dilation's
 * opacity compensation), the studio page's (`'studio'`: a small point keeps its whole opacity, 2.83 sigma with the
 * tail pulled to zero, points under 2 pixels across not drawn), the small-point rule alone (`'full-opacity'`), or
 * `'size-aware'` (the engine's soft point while a point is small on screen, the studio's once it is large, blended
 * across a band of sizes). The fork's `'trained'` (the training renderer's 3-sigma box) is the align lab's
 * measuring switch only: it was rejected for characters, so no package, manifest or host may ask for it.
 */
export type CharacterPointShape = 'engine' | 'studio' | 'full-opacity' | 'size-aware';

/** Where a character's colours add up: in the file's own space, as the studio adds them (`'stored'`), or in linear light. */
export type CharacterBlend = 'stored' | 'linear';

/** A character's look, as its package, a game's manifest or a host asks for it; every field optional. */
export interface CharacterLook {
  pointShape?: CharacterPointShape;
  blend?: CharacterBlend;
}

/** The point shapes a look may name. */
export const CHARACTER_POINT_SHAPES: readonly CharacterPointShape[] = [
  'engine',
  'studio',
  'full-opacity',
  'size-aware',
];

/** The blends a look may name. */
export const CHARACTER_BLENDS: readonly CharacterBlend[] = ['stored', 'linear'];

/**
 * The look a character from a package gets when nothing asks for one by name: the colours added up as stored on
 * the engine's splat layer and the size-aware point (the engine's soft point while a point is small on screen,
 * the studio's once large): the default, chosen by eye against the other looks (the colour fix with the size-aware
 * point is the clear winner on Ari; a test character shows almost no difference). A game, a manifest entry or a
 * package asks for another by name.
 *
 * @example
 * ```ts
 * import { DEFAULT_CHARACTER_LOOK } from 'gameable/character';
 * console.log(DEFAULT_CHARACTER_LOOK.pointShape, DEFAULT_CHARACTER_LOOK.blend); // 'size-aware' 'stored'
 * ```
 */
export const DEFAULT_CHARACTER_LOOK: Readonly<Required<CharacterLook>> = Object.freeze({
  pointShape: 'size-aware',
  blend: 'stored',
});

/**
 * Validate a look as JSON gives it: an object whose `pointShape` and `blend`, when present, are known names.
 *
 * @param value The raw value.
 * @param where Named in the error.
 * @returns The look, its two fields when present.
 * @example
 * ```ts
 * import { parseCharacterLook } from 'gameable/character';
 * parseCharacterLook({ pointShape: 'studio' }, 'character.json'); // { pointShape: 'studio' }
 * ```
 */
export function parseCharacterLook(value: unknown, where: string): CharacterLook {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`${where}: look must be an object`);
  const raw = value as Record<string, unknown>;
  const look: CharacterLook = {};
  if (raw.pointShape !== undefined) {
    if (!(CHARACTER_POINT_SHAPES as readonly unknown[]).includes(raw.pointShape))
      throw new Error(
        `${where}: look.pointShape must be one of ${CHARACTER_POINT_SHAPES.join(', ')}`,
      );
    look.pointShape = raw.pointShape as CharacterPointShape;
  }
  if (raw.blend !== undefined) {
    if (!(CHARACTER_BLENDS as readonly unknown[]).includes(raw.blend))
      throw new Error(`${where}: look.blend must be one of ${CHARACTER_BLENDS.join(', ')}`);
    look.blend = raw.blend as CharacterBlend;
  }
  return look;
}

/**
 * The creator's decoder-free, rig-bound Gaussian character format.
 *
 * Version 2 (rig `aosrig-v2`) is the body every new package has: SOMA's skeleton in
 * `skeleton.json` and the character's clips in `clips.json` (see soma.ts). Version 1 (rig
 * `aosrig_v0`, a `rig.glb` holding the MHR skeleton and its clips) is still read.
 *
 * A creature (`kind: 'creature'`, version 2, rig `creature-v1`, see creature.ts) carries its own
 * skeleton (any joints, any names), its skin (`skin.bin`) and its own moves, and no head:
 * `headVertexCount` 0 and no `head.aosrig`, `bindings.bin`, face, mouth or corrections.
 */
export interface AosrigSplatDescriptor {
  format: 'aosrig-splat';
  version: 1 | 2;
  rig: 'aosrig_v0' | 'aosrig-v2' | 'creature-v1';
  /**
   * What the package is: `'person'` or absent for a person (the standard skeleton and its head),
   * `'creature'` for a creature's own skeleton without a head (see creature.ts).
   */
  kind?: 'person' | 'creature';
  /**
   * A creature's body as its rig says it (legs, necks, tails, wings, a jaw, the head, or a typed
   * `parts` list): read loosely by `readCreatureBody`, never a reason the creature does not load.
   */
  creature?: unknown;
  renderer: 'webgpu';
  units: 'm';
  splatCount: number;
  headVertexCount: number;
  jointNames: string[];
  /** Version 2: `clips.json`'s clip names, in its order. */
  clips?: string[];
  /**
   * Version 2: the shared clip pack the package plays besides its own clips (a `soma-clips`
   * file every character of the batch names, beside the packages: `src` is relative to
   * `character.json`). Hash-checked, fetched once per page; a name in `clips.json` wins.
   */
  sharedClips?: {
    src: string;
    sha256: string;
    bytes?: number;
    format: 'soma-clips';
    clips?: string[];
  };
  files: Record<
    string,
    {
      src?: string;
      sha256: string;
      bytes?: number;
      parts?: { src: string; sha256: string; bytes: number }[];
    }
  >;
  /**
   * The studio's listing of every file a player may fetch beside `character.json` (the shared
   * clip pack's `../` path included), with its size: what load progress counts against.
   */
  package?: { files?: { path: string; bytes: number; sha256?: string }[]; bytes?: number };
  /** Row-major affine; the PLY's axes are kept and only the origin is translated. */
  plyToCharacter: number[];
  bounds: { center: [number, number, number]; radius: number };
  /**
   * What the PLY's colours (f_dc and the harmonics) mean. Absent or `'srgb'`: display-ready
   * sRGB, as a character trained against photographs stores them, which the renderer draws in
   * its sRGB pass so the screen shows the file's colours. `'linear'`: already linear light.
   */
  colorSpace?: 'srgb' | 'linear';
  /**
   * How the package asks to be drawn, when it says (the studio's exporter may write it): the point shape
   * (`'engine'`, three's own; `'studio'`, the studio page's; `'size-aware'`; `'full-opacity'`) and where the points'
   * colours add up (`'stored'`, in the file's own space as the studio adds them, or `'linear'`, in linear light).
   * Absent: `DEFAULT_CHARACTER_LOOK`, the colours as stored with the size-aware point (the default, chosen by eye
   * against the other looks). The game's manifest entry (`rig.look`) and the bridge's `extras` override it.
   */
  look?: CharacterLook;
  /**
   * The pose corrections' index, when the package carries `corrective/` and says so (the
   * studio's exporter writes it; an older package's folder is still found beside
   * `character.json`). `sha256` is the index file's.
   */
  corrective?: { index: string; sha256?: string; names?: string[] };
  /**
   * The face's ARKit table (`arkit_to_gnm.bin`), when the package carries it: what the studio's
   * own face does with 52 ARKit weights. See {@link ArkitFaceTableInfo}.
   */
  face?: { arkit?: ArkitFaceTableInfo };
  /**
   * The face's trained UV binding (`uvbind.bin`: GUV2, or its compact GUVZ), when the package carries it: a
   * video-trained character's lip line, the inside of its lips and its binding's antialiasing. The runtime applies it
   * as it builds the character (`createAosrigSplat`, on the TSL deformation); a package without it, or a path that
   * cannot draw it, draws the face from `bindings.bin` alone, as before.
   */
  uvAttachment?: { src: string; sha256: string; bytes?: number; rows?: number; format?: string };
  /**
   * DEC1, a texel character's expression decoder, in the package (the companion's engine_dec1.py, opt-in): its block
   * is in the UV attachment's own file (`src`, the same as `uvAttachment.src`) at byte offset `at`, with `rows` decoder
   * rows, so the decoder's rows are applied on the first UV attach (`setUvAttachment`'s `decoderRows`). The host runs
   * the decoder (its block: `GameableCharacter.takeFaceDecoderBlock`) and reads the physical route's files the package
   * names (`cage` GPC1, `remap`, `basis` GNP1, each {src, sha256}). Absent: the face as before.
   */
  faceDecoder?: FaceDecoderInfo;
  /**
   * The character's Life setting, as the studio keeps it (how alive it is between the
   * lines: level, "Looks at you", blinks). Read by `gameable/animation`'s
   * `readLifeSetting`; absent, the defaults.
   */
  life?: unknown;
  /**
   * Parts that stay as captured under every clip (`{ arms, at: 'rest', joints }`, both
   * collar bones and everything below for a character whose arms are held). Read by
   * `gameable/animation`'s `readHolds`; absent, nothing is held.
   */
  holds?: unknown;
  /**
   * What the creator meant by the package's animations (`{ intent: 'included' | 'style' |
   * 'none', clips?, style?, life? }`). Read by `gameable/animation`'s
   * `readAnimationIntent`; absent, the package says nothing.
   */
  animation?: unknown;
  /**
   * The package's own motion set (`{ src, format: 'soma-motion', takes? }`: whole takes of a
   * performer on this skeleton, text or the compact binary, beside `character.json`). The
   * character bridge moves the character by it, laid over the engine's shared set; absent,
   * the character moves by the shared set alone.
   */
  motion?: unknown;
  /**
   * The character's own pose adjustment (`{ version: 1, space: 'parent', adjust: { joint:
   * [x, y, z, w] }, move? }`): a person's straightening of the character that holds under
   * every animation. The package's skeleton at rest and its own clips carry it already; the
   * character bridge lays it on the takes of a shared motion set, which do not. Absent, the
   * takes are drawn as stored.
   */
  poseAdjust?: unknown;
}

/**
 * `character.json`'s `face.arkit`: the face's ARKit table, fitted by gnm-arkit against the rig
 * the head was made from.
 *
 * The file is float32 little-endian: `A` (`channels.length` x `coeffs`), then the correctives
 * `C` (`pairs.length` x `coeffs`). For ARKit weights `c` (in `channels`' order) the head's
 * expression coefficients are `c A + sum_k clamp(c[i_k], 0, 1) clamp(c[j_k], 0, 1) C[k]`, the
 * linear part not clamped. `gaze` turns the eyeballs: per `eyeLook*` channel, radians per unit
 * weight (the weight clamped to [0, 1]); pitch + turns the eye up, yaw + toward the character's
 * left.
 */
export interface ArkitFaceTableInfo {
  src: string;
  sha256: string;
  bytes: number;
  version: 1;
  /** Expression coefficients per row: the head's (383). */
  coeffs: number;
  /** The ARKit channel of each row of `A`, as Apple spells them (`eyeBlinkLeft`). */
  channels: string[];
  /** Each corrective's two channels, as indices into `channels`. */
  pairs: [number, number][];
  gaze: Record<string, { eye: 'left' | 'right'; axis: 'pitch' | 'yaw'; radians: number }>;
  /** The blink channels (`eyeBlinkLeft`, `eyeBlinkRight`). */
  blinks?: string[];
}

/** The files each version hash-checks before anything is parsed. */
const FILES: Readonly<Record<1 | 2, readonly string[]>> = {
  1: ['character.ply', 'rig.glb', 'head.aosrig', 'bindings.bin'],
  2: ['character.ply', 'skeleton.json', 'clips.json', 'head.aosrig', 'bindings.bin'],
};

/**
 * Files a version may name too, hash-checked like the others when it does: version 2's
 * `body.glb`, the body's mesh at the bind skinned on `skeleton.json`'s joints, which is never
 * drawn (the shadows draw it into their depth maps, and read the light off its surface).
 */
const OPTIONAL_FILES: Readonly<Record<1 | 2, readonly string[]>> = { 1: [], 2: ['body.glb'] };

/**
 * The files a lighter and a fuller copy of one character have in common: the head and the
 * skeleton (version 1's `rig.glb`; version 2's `skeleton.json`, `clips.json` and `body.glb`).
 */
const SHARED_FILES: Readonly<Record<1 | 2, readonly string[]>> = {
  1: ['head.aosrig', 'rig.glb'],
  2: ['head.aosrig', 'skeleton.json', 'clips.json', 'body.glb'],
};

/** A creature's files: its points, skeleton, moves and skin; no head. */
const CREATURE_FILES: readonly string[] = [
  'character.ply',
  'skeleton.json',
  'clips.json',
  'skin.bin',
];
/** A creature's optional file: its rigged mesh on the same joints, never drawn (the shadows). */
const CREATURE_OPTIONAL_FILES: readonly string[] = ['body.glb'];
/** The files a lighter and a fuller copy of one creature have in common. */
const CREATURE_SHARED_FILES: readonly string[] = ['skeleton.json', 'clips.json', 'body.glb'];

/**
 * The files a descriptor must name, by its kind and version.
 *
 * @param d A descriptor's kind and version.
 * @param d.kind Its kind.
 * @param d.version Its version.
 * @returns The required files.
 */
function requiredFiles(d: { kind?: unknown; version: 1 | 2 }): readonly string[] {
  return d.kind === 'creature' ? CREATURE_FILES : FILES[d.version];
}

/**
 * The files a descriptor may name besides, by its kind and version.
 *
 * @param d A descriptor's kind and version.
 * @param d.kind Its kind.
 * @param d.version Its version.
 * @returns The optional files.
 */
function optionalFiles(d: { kind?: unknown; version: 1 | 2 }): readonly string[] {
  return d.kind === 'creature' ? CREATURE_OPTIONAL_FILES : OPTIONAL_FILES[d.version];
}

/**
 * The files a descriptor names that the loader fetches and hash-checks.
 *
 * @param d A validated descriptor.
 * @returns Its version's files, and the optional ones it names.
 */
function checkedFiles(d: AosrigSplatDescriptor): string[] {
  return [...requiredFiles(d), ...optionalFiles(d).filter((n) => n in d.files)];
}

/**
 * The joint the head hangs from: the one the mouth follows.
 *
 * @param d A validated descriptor.
 * @returns `Head` for version 2, `c_head` for version 1.
 */
export function headJointOf(d: Pick<AosrigSplatDescriptor, 'version'>): string {
  return d.version === 2 ? 'Head' : 'c_head';
}
/**
 * The shared clip pack's path: relative to `character.json` (it may climb out of the package's
 * folder, where a batch keeps it beside its packages) or from the site's root; never another site.
 */
const SHARED_PATH = /^(?:\/|(?:\.\.\/)*)(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_-]+\.json$/;
/** A binary part beside the descriptor or in its parent's shared folder. */
const PART_PATH = /^(?:\.\.\/_shared\/)?[A-Za-z0-9_-]+\.bin$/;
/** A path beside `character.json`: folders and a file name, never absolute, never climbing. */
const RELATIVE_PATH = /^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.[a-z0-9]+$/;
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const positive = (x: unknown): x is number => finite(x) && Number.isSafeInteger(x) && x > 0;

/** Narrow JSON objects without assuming the schema being validated. */
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('aosrig-splat: expected object');
  return value as Record<string, unknown>;
}

/**
 * Validate an untrusted descriptor before fetching any of its files.
 *
 * @param value Parsed JSON.
 * @returns Validated descriptor.
 */
export function parseDescriptor(value: unknown): AosrigSplatDescriptor {
  const d = record(value);
  const version = d.version === 1 || d.version === 2 ? d.version : 0;
  const creature = d.kind === 'creature';
  if (d.kind !== undefined && d.kind !== 'person' && !creature)
    throw new Error(
      `aosrig-splat: character.json's kind ${JSON.stringify(d.kind)} is not one the character road plays (a person's package says "person" or names no kind; a creature's says "creature")`,
    );
  if (creature) checkCreatureDescriptor(d);
  else if (
    d.format !== 'aosrig-splat' ||
    version === 0 ||
    d.rig !== (version === 2 ? 'aosrig-v2' : 'aosrig_v0') ||
    d.renderer !== 'webgpu' ||
    d.units !== 'm' ||
    !positive(d.splatCount) ||
    !positive(d.headVertexCount) ||
    !Array.isArray(d.jointNames) ||
    d.jointNames.length < 1 ||
    d.jointNames.length > 128 ||
    d.jointNames.some((n: unknown) => typeof n !== 'string' || !n) ||
    new Set(d.jointNames).size !== d.jointNames.length ||
    !d.jointNames.includes(headJointOf({ version })) ||
    (version === 2 && !d.jointNames.includes('Hips')) ||
    (d.colorSpace !== undefined && d.colorSpace !== 'srgb' && d.colorSpace !== 'linear')
  ) {
    throw new Error('aosrig-splat: invalid or unsupported character descriptor');
  }
  if (
    version === 2 &&
    (!Array.isArray(d.clips) ||
      d.clips.some((n: unknown) => typeof n !== 'string' || !n) ||
      new Set(d.clips).size !== d.clips.length)
  )
    throw new Error("aosrig-splat: character.json's clip names are missing or repeated");
  const m = d.plyToCharacter;
  if (
    !Array.isArray(m) ||
    m.length !== 12 ||
    !m.every(finite) ||
    [0, 1, 2, 4, 5, 6, 8, 9, 10].some((i, k) => m[i] !== [1, 0, 0, 0, 1, 0, 0, 0, 1][k])
  ) {
    throw new Error('aosrig-splat: the PLY transform must be a translation');
  }
  const bounds = record(d.bounds);
  if (
    !Array.isArray(bounds.center) ||
    bounds.center.length !== 3 ||
    !bounds.center.every(finite) ||
    !finite(bounds.radius) ||
    bounds.radius <= 0
  )
    throw new Error('aosrig-splat: invalid bounds');
  if (d.corrective !== undefined) {
    const c = record(d.corrective);
    if (
      typeof c.index !== 'string' ||
      !RELATIVE_PATH.test(c.index) ||
      (c.sha256 !== undefined &&
        (typeof c.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(c.sha256))) ||
      (c.names !== undefined &&
        (!Array.isArray(c.names) || c.names.some((n: unknown) => typeof n !== 'string')))
    )
      throw new Error('aosrig-splat: invalid corrective entry in the descriptor');
  }
  if (version === 2 && d.corrective !== undefined)
    throw new Error('aosrig-splat: version 2 carries no pose corrections');
  if (d.look !== undefined) parseCharacterLook(d.look, 'aosrig-splat: character.json');
  // The listing says which optional files are there and carries their SHA-256s, so a malformed
  // one is refused rather than dropped (dropping it would skip every optional file's hash check).
  // A size only drives load progress: an entry without one counts 0, with a warning.
  if (d.package !== undefined) {
    const pkg: unknown = d.package;
    const files =
      pkg !== null && typeof pkg === 'object' ? (pkg as Record<string, unknown>).files : undefined;
    if (files !== undefined) {
      if (
        !Array.isArray(files) ||
        files.some((f: unknown) => {
          const e = f as { path?: unknown; sha256?: unknown } | null;
          return (
            typeof e?.path !== 'string' ||
            (e.sha256 !== undefined &&
              (typeof e.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(e.sha256)))
          );
        })
      )
        throw new Error('aosrig-splat: invalid package listing in the descriptor');
      for (const f of files as { path: string; bytes?: unknown }[])
        if (!finite(f.bytes) || f.bytes < 0) {
          console.warn(
            `aosrig-splat: the package listing gives ${f.path} no size; progress counts it 0`,
          );
          f.bytes = 0;
        }
    }
  }
  if (d.face !== undefined) {
    const face = record(d.face);
    if (face.arkit !== undefined) parseFaceTableInfo(face.arkit);
  }
  if (d.faceDecoder !== undefined) {
    const fd = d.faceDecoder as Record<string, unknown> | null;
    const file = (f: unknown) => {
      const r = f as Record<string, unknown> | null;
      return (
        !!r &&
        typeof r === 'object' &&
        typeof r.src === 'string' &&
        RELATIVE_PATH.test(r.src) &&
        typeof r.sha256 === 'string' &&
        /^[a-f0-9]{64}$/.test(r.sha256)
      );
    };
    if (
      !fd ||
      typeof fd !== 'object' ||
      typeof fd.src !== 'string' ||
      !Number.isSafeInteger(fd.at) ||
      (fd.at as number) < 0 ||
      !Number.isSafeInteger(fd.rows) ||
      (fd.rows as number) <= 0 ||
      !file(fd.cage) ||
      !file(fd.remap) ||
      !file(fd.basis)
    ) {
      console.warn(
        "aosrig-splat: character.json's faceDecoder is not one this reader takes; the face goes without its decoder",
      );
      delete d.faceDecoder;
    }
  }
  if (d.uvAttachment !== undefined) {
    const uv = d.uvAttachment as Record<string, unknown> | null;
    if (
      !uv ||
      typeof uv !== 'object' ||
      typeof uv.src !== 'string' ||
      !RELATIVE_PATH.test(uv.src) ||
      typeof uv.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(uv.sha256)
    ) {
      console.warn(
        "aosrig-splat: character.json's uvAttachment is not a file this reader takes; the face rides bindings.bin",
      );
      delete d.uvAttachment;
    }
  }
  if (d.sharedClips !== undefined) {
    const c = record(d.sharedClips);
    if (
      version !== 2 ||
      typeof c.src !== 'string' ||
      !SHARED_PATH.test(c.src) ||
      typeof c.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(c.sha256) ||
      c.format !== 'soma-clips' ||
      (c.bytes !== undefined && !positive(c.bytes)) ||
      (c.clips !== undefined &&
        (!Array.isArray(c.clips) || c.clips.some((n: unknown) => typeof n !== 'string')))
    )
      throw new Error('aosrig-splat: invalid shared clip pack in the descriptor');
  }
  const files = record(d.files);
  // The files this reader fetches; any other entry is left as it is, as before parts.
  const kinded = { kind: d.kind, version: version as 1 | 2 };
  for (const name of [
    ...requiredFiles(kinded),
    ...optionalFiles(kinded).filter((n) => n in files),
  ]) {
    if (files[name] === undefined) throw new Error(`aosrig-splat: character.json names no ${name}`);
    const f = record(files[name]);
    const invalid = (): never => {
      throw new Error(`aosrig-splat: invalid file ${name}`);
    };
    if (typeof f.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(f.sha256)) invalid();
    if ('parts' in f) {
      if ('src' in f || !Array.isArray(f.parts) || f.parts.length < 2) invalid();
      let bytes = 0;
      for (const value of f.parts as unknown[]) {
        const part = record(value);
        if (
          typeof part.src !== 'string' ||
          !PART_PATH.test(part.src) ||
          typeof part.sha256 !== 'string' ||
          !/^[a-f0-9]{64}$/.test(part.sha256) ||
          !positive(part.bytes)
        )
          invalid();
        bytes += part.bytes as number;
      }
      if (!Number.isSafeInteger(bytes) || (f.bytes !== undefined && f.bytes !== bytes)) invalid();
    } else if (typeof f.src !== 'string' || !/^[a-zA-Z0-9_-]+\.[a-z0-9]+$/.test(f.src)) {
      invalid();
    }
  }
  return value as AosrigSplatDescriptor;
}

/**
 * A creature's descriptor's own first check (`kind: 'creature'`): version 2, rig `creature-v1`,
 * its points, no head (`headVertexCount` 0), its joints (1 to 128, any names, each once), and none
 * of a person's head files. Every other field is checked as a person's is.
 *
 * @param d The descriptor as JSON gives it.
 * @throws {Error} When it is not a creature descriptor this reader plays, in words.
 */
function checkCreatureDescriptor(d: Record<string, unknown>): void {
  const names = d.jointNames;
  const says = (why: string): never => {
    throw new Error(`aosrig-splat: a creature's character.json ${why}`);
  };
  if (d.format !== 'aosrig-splat') says('is not an aosrig-splat descriptor');
  if (d.version !== 2) says('must be version 2');
  if (d.rig !== 'creature-v1') says('must name the rig creature-v1');
  if (d.renderer !== 'webgpu' || d.units !== 'm') says('must say renderer webgpu and units m');
  if (!positive(d.splatCount)) says('has no points');
  if (d.headVertexCount !== 0) says('has no head: headVertexCount must be 0');
  if (
    !Array.isArray(names) ||
    names.length < 1 ||
    names.some((n: unknown) => typeof n !== 'string' || !n) ||
    new Set(names).size !== names.length
  )
    says('must name its joints, each once');
  if ((names as unknown[]).length > 128)
    says(`has ${String((names as unknown[]).length)} joints; a character carries at most 128`);
  if (d.colorSpace !== undefined && d.colorSpace !== 'srgb' && d.colorSpace !== 'linear')
    says('has a colour space that is neither srgb nor linear');
  const files = record(d.files);
  for (const name of ['head.aosrig', 'bindings.bin', 'rig.glb'])
    if (files[name] !== undefined) says(`names ${name}, which a creature does not carry`);
}

/**
 * Validate `face.arkit`.
 *
 * @param value The descriptor's `face.arkit`.
 * @returns It, typed.
 * @throws {Error} When it is not a table this reader can play.
 */
function parseFaceTableInfo(value: unknown): ArkitFaceTableInfo {
  const t = record(value);
  const channels = t.channels;
  const pairs = t.pairs;
  const ok =
    typeof t.src === 'string' &&
    RELATIVE_PATH.test(t.src) &&
    typeof t.sha256 === 'string' &&
    /^[a-f0-9]{64}$/.test(t.sha256) &&
    t.version === 1 &&
    positive(t.coeffs) &&
    Array.isArray(channels) &&
    channels.length > 0 &&
    channels.every((n: unknown) => typeof n === 'string' && n.length > 0) &&
    Array.isArray(pairs) &&
    pairs.every(
      (p: unknown) =>
        Array.isArray(p) &&
        p.length === 2 &&
        p.every(
          (i: unknown) =>
            Number.isSafeInteger(i) && (i as number) >= 0 && (i as number) < channels.length,
        ),
    ) &&
    positive(t.bytes) &&
    t.bytes === 4 * t.coeffs * (channels.length + pairs.length);
  if (!ok)
    throw new Error("aosrig-splat: character.json's face.arkit is not a table this reader plays");
  const gaze = record(t.gaze ?? {});
  for (const [name, g] of Object.entries(gaze)) {
    const e = record(g);
    if (
      !channels.includes(name) ||
      (e.eye !== 'left' && e.eye !== 'right') ||
      (e.axis !== 'pitch' && e.axis !== 'yaw') ||
      !finite(e.radians)
    )
      throw new Error(
        `aosrig-splat: face.arkit's gaze entry ${name} is not an eye, an axis and radians`,
      );
  }
  return value as ArkitFaceTableInfo;
}

/**
 * The bytes a load will fetch, from the sizes `character.json` lists: `package.files` (the
 * studio's listing, the shared clip pack included), else each file's own `bytes`.
 *
 * @param d The descriptor.
 * @param want What the load fetches.
 * @param want.mouth The mouth's files.
 * @param want.teeth The teeth's points, with the mouth's files.
 * @param want.corrective Version 1's pose corrections.
 * @param want.sharedClips Version 2's shared clip pack.
 * @param want.reuse Files already at hand, by SHA-256.
 * @returns The sum, 0 when nothing is sized.
 */
function expectedBytes(
  d: AosrigSplatDescriptor,
  want: {
    mouth: boolean;
    teeth: boolean;
    corrective: boolean;
    sharedClips: boolean;
    uvAttachment?: boolean;
    reuse?: ReadonlyMap<string, Uint8Array>;
  },
): number {
  const listed = new Map<string, number>();
  for (const f of d.package?.files ?? [])
    if (Number.isFinite(f.bytes) && f.bytes >= 0) listed.set(f.path, f.bytes);
  const size = (path: string, own?: number): number => listed.get(path) ?? own ?? 0;
  let sum = 0;
  for (const name of checkedFiles(d)) {
    const entry = d.files[name];
    if (want.reuse?.has(entry.sha256)) continue;
    if (entry.parts) {
      for (const part of entry.parts)
        if (!want.reuse?.has(part.sha256)) sum += size(part.src, part.bytes);
    } else if (entry.src !== undefined) sum += size(entry.src, entry.bytes);
  }
  if (d.face?.arkit) sum += size(d.face.arkit.src, d.face.arkit.bytes);
  if (want.uvAttachment && d.uvAttachment) sum += size(d.uvAttachment.src, d.uvAttachment.bytes);
  if (d.version === 2 && want.sharedClips && d.sharedClips)
    sum += size(d.sharedClips.src, d.sharedClips.bytes);
  if (want.mouth) {
    sum += size('mouth_hidden.bin');
    if (want.teeth) for (const n of ['teeth.json', 'teeth.ply', 'teeth.bin']) sum += size(n);
  }
  if (d.version === 1 && want.corrective)
    for (const [path, bytes] of listed) if (path.startsWith('corrective/')) sum += bytes;
  return sum;
}

/** Parsed, integrity-checked assets. Version 1's `rig.glb` is consumed by GLTFLoader. */
export interface AosrigSplatBundle {
  descriptor: AosrigSplatDescriptor;
  files: Map<string, Uint8Array>;
  /**
   * What was loaded: the package folder's name, its level name (`_ogs512`, `_ogs256`, `_ogs128`; null
   * for a build) and its points, as said in the loader's first line.
   */
  level: CharacterLevel;
  /**
   * Version 2's body: the skeleton, and its clips (the package's own, then those of any
   * shared clip files the host asked for, a name the package already has left out).
   */
  soma?: { skeleton: SomaSkeleton; clips: SomaClip[] };
  /**
   * A creature's body by role (`readCreatureBody` of its block): its legs, necks, head, jaw,
   * tails and wings, for the host's look, ragdoll and shadows. Absent for a person.
   */
  creature?: CreatureBody;
  /**
   * The teeth's own points, when the package carries them beside its five files
   * (`teeth.json` naming `teeth.ply` and `teeth.bin`; not in `character.json`, so not
   * hash-checked, and validated when the mouth is built). Absent for a package without them.
   */
  teeth?: AosrigTeethFiles;
  /**
   * The pose corrections (`corrective/index.json` and each correction's five files), when the
   * package carries them; validated here as far as their sizes and hashes go, and dropped
   * with a warning rather than failing the character. Absent for a package without them.
   */
  corrective?: AosrigCorrectiveFiles[];
  /**
   * `mouth_hidden.bin`, the closed mouth's inside points the lips' opening takes away, when
   * the package carries it beside its files (see mouthHidden.ts). Absent otherwise.
   */
  mouthHidden?: Uint8Array;
  /**
   * The package's frozen mouth (`mouth.json` naming `mouth.glb` and `mouth_texture.png`,
   * the picture fetched for the textured mode only), when asked for and there; the teeth's
   * points are then not fetched. Absent otherwise.
   */
  mouthMesh?: AosrigMouthMeshFiles;
  /** With `keepShared`: file parts, head and skeleton files, by SHA-256, for another copy's `reuse`. */
  shared?: Map<string, Uint8Array>;
  /**
   * The face's ARKit table (`face.arkit` and its file, hash-checked), when the package carries
   * it. A table that does not come or does not match its hash is said, and the face falls back
   * to the hand-made stopgap (`arkitToGnmDefault.ts`).
   */
  faceArkit?: { info: ArkitFaceTableInfo; bytes: Uint8Array };
  /** The host's blink rows for the fallback face mapper. */
  blinkRows?: ArkitToGnmOptions['blinkRows'];
  /**
   * The face's trained UV binding (`uvAttachment` and its file, hash-checked), when the package carries it and the
   * host asked (`uvAttachment`, default true). One that does not come or does not match its hash is said, and the
   * face rides `bindings.bin` alone.
   */
  uvAttachment?: Uint8Array;
  /**
   * DEC1's rows and block, read from the UV attachment's file at `faceDecoder.at` (its magic and row count checked),
   * when the package carries both. Absent otherwise (a block that does not read is said, never fatal).
   */
  faceDecoder?: { info: FaceDecoderInfo; rows: Uint32Array; block: Uint8Array };
  /**
   * The package's `faceDecoder` when its block did not read (`reason`): the UV attachment then goes on without the
   * decoder's rows, and the runtime says why (`facePackageDecoder.reason`).
   */
  faceDecoderRefused?: { info: FaceDecoderInfo; reason: string };
  /**
   * Strand hair (`hair/hair.json` and `hair/hair.bind.bin`, the hair builder's output on the package's rows),
   * when the package lists them and the host asked (`hair`, default true); hash-checked. Absent otherwise.
   */
  hair?: { json: Uint8Array; bind: Uint8Array };
  /**
   * The cloth (`cloth/cloth.json` and the files it names: its garment meshes and refit points, the engine rows
   * for them, its under-clothes body, the fill, the hidden rows), when the package lists them and the host asked
   * (`cloth`, default true); hash-checked. Absent otherwise.
   */
  cloth?: { manifest: Uint8Array; files: Map<string, Uint8Array> };
  /** With `standFirst`: what comes after the character stands. Absent for a load that took everything at once. */
  later?: AosrigSplatLater;
  /**
   * With `standFirst`: the bindings read while the points still came (their records checked, the lip shade read and
   * made into tables), for the build to take instead of reading them again. Absent otherwise.
   */
  readAhead?: AosrigSplatReadAhead;
}

/** The bindings as the build reads them, read ahead (`AosrigSplatBundle.readAhead`). */
export interface AosrigSplatReadAhead {
  /** The checked records (`parseBindings`, the lip shade not checked again). */
  records: Float32Array;
  /** The lip shade, or null for a file that ends with its records. */
  shade: LipShade | null;
  /** Its tables as the deformation reads them (`lipShadeTables(shade, 'bits')`), or null. */
  shadeTables: ReturnType<typeof lipShadeTables> | null;
}

/** The package's UV binding and the result of reading its optional DEC1 block. */
export type AosrigPackageUv = Pick<
  AosrigSplatBundle,
  'uvAttachment' | 'faceDecoder' | 'faceDecoderRefused'
>;

/**
 * What a character that stands first (`standFirst`) takes after it stands: the face's expression table (the whole
 * `head.aosrig`), the face's UV binding and the shared clip pack. Each is null when it came with the stand (a host that
 * answered a byte range with the whole file, a package without it, a head whose table the mouth is built from).
 */
export interface AosrigSplatLater {
  /**
   * The whole `head.aosrig`, hash-checked. Until it is in, the bundle's `head.aosrig` is its standing part: every blob
   * of it but the expression table (`basis`), which is zero, the face at rest exactly as the whole one draws it with no
   * expression.
   */
  head: (() => Promise<Uint8Array>) | null;
  /** The face's hash-checked UV binding and its optional DEC1 block (or refusal). */
  uvAttachment: (() => Promise<AosrigPackageUv>) | null;
  /**
   * The UV binding's antialiasing, read from its first bytes, so the points stand drawn as the binding will draw them;
   * null when the binding came with the stand or there is none.
   */
  uvAntialiased: boolean | null;
  /** The shared clip pack's clips on the skeleton, read off the page's thread and a clip at a time (`pause`). */
  sharedClips: ((pause: () => Promise<void>) => Promise<SomaClip[]>) | null;
  /** `body.glb`, hash-checked, with `bodyLater`: the shadows' and the light's mesh. */
  body: (() => Promise<Uint8Array>) | null;
}

/** One correction's files, as the package carries them. */
export interface AosrigCorrectiveFiles {
  info: CorrectiveInfo;
  fade: Uint8Array;
  side: Uint8Array;
  points: Uint8Array;
  bindings: Uint8Array;
  pointsSide: Uint8Array;
}

/**
 * Fetch the optional pose corrections: `corrective/index.json` where the descriptor names it
 * (then it must be there and match its hash), or beside `character.json` for a package
 * that carries the folder without saying so; then each correction's five files, hash-checked
 * when the index carries hashes, and their sizes checked against the counts.
 *
 * @param base The URL of `character.json`, absolute.
 * @param descriptor The package's descriptor.
 * @param fetchBytes Fetches one URL's bytes, or throws.
 * @returns The corrections, or undefined (a package without them, or one whose folder is
 *   refused, which is said in the console).
 */
async function loadCorrective(
  base: string,
  descriptor: AosrigSplatDescriptor,
  fetchBytes: (src: string) => Promise<Uint8Array>,
): Promise<AosrigCorrectiveFiles[] | undefined> {
  const named = descriptor.corrective;
  const indexUrl = new URL(named?.index ?? 'corrective/index.json', base).href;
  let bytes: Uint8Array;
  try {
    bytes = await fetchBytes(indexUrl);
  } catch (error) {
    if (named)
      console.info(
        'aosrig-splat: character.json names pose corrections that are not there:',
        error,
      );
    return undefined;
  }
  const text = new TextDecoder().decode(bytes);
  // a dev server answers a page for a file it does not have: no folder, nothing to say
  if (!named && !/^\s*\{/.test(text)) return undefined;
  try {
    if (named?.sha256 !== undefined && (await sha256Hex(bytes)) !== named.sha256)
      throw new Error('the index does not match its hash in character.json');
    const infos = parseCorrectiveIndex(JSON.parse(text) as unknown, descriptor);
    const folder = new URL('.', indexUrl).href;
    return await Promise.all(
      infos.map(async (info) => {
        const [fade, side, points, bindings, pointsSide] = await Promise.all(
          CORRECTIVE_FILES.map(async (name) => {
            const file = await fetchBytes(new URL(info.files[name], folder).href);
            const want = info.sha256[name];
            if (want === undefined) return file;
            const hashed = await sha256Of(file);
            if (hashed.hex !== want)
              throw new Error(`${info.name}/${name} does not match its hash`);
            return hashed.bytes;
          }),
        );
        parseFade(fade, info.splatCount);
        parseSide(side, info.splatCount);
        parseSide(pointsSide, info.points);
        if (info.points > 0) {
          parseGaussianPly(points, info.points);
          parseBindings(bindings, { ...descriptor, splatCount: info.points });
        }
        return { info, fade, side, points, bindings, pointsSide };
      }),
    );
  } catch (error) {
    console.info('aosrig-splat: the pose corrections are not used:', error);
    return undefined;
  }
}

/**
 * Fetch the optional `mouth_hidden.bin` beside `character.json`: a file that is not there
 * (or a page in its place) means none; a file that is there but is not the list is said.
 *
 * @param base The URL of `character.json`, absolute.
 * @param descriptor The package's descriptor.
 * @param fetchBytes Fetches one URL's bytes, or throws.
 * @returns The file, or undefined.
 */
async function loadMouthHidden(
  base: string,
  descriptor: AosrigSplatDescriptor,
  fetchBytes: (src: string) => Promise<Uint8Array>,
): Promise<Uint8Array | undefined> {
  let bytes: Uint8Array;
  try {
    bytes = await fetchBytes(new URL('mouth_hidden.bin', base).href);
  } catch {
    return undefined;
  }
  if (bytes.length < 8 || new TextDecoder().decode(bytes.subarray(0, 8)) !== 'AOSMHD01')
    return undefined;
  try {
    parseMouthHidden(bytes, descriptor.splatCount, descriptor.headVertexCount);
    return bytes;
  } catch (error) {
    console.info("aosrig-splat: the closed mouth's inside points are not used:", error);
    return undefined;
  }
}

/**
 * Fetch the optional teeth files beside `character.json`.
 *
 * A package without them answers 404 (or, on a dev server with a page fallback, something
 * that is not JSON); either way the character loads exactly as before.
 *
 * @param base The URL of `character.json`, absolute.
 * @param fetchBytes Fetches one URL's bytes, or throws.
 * @returns The three files, or undefined.
 */
async function loadTeeth(
  base: string,
  fetchBytes: (src: string) => Promise<Uint8Array>,
): Promise<AosrigTeethFiles | undefined> {
  let info: TeethInfo;
  try {
    const json = new TextDecoder().decode(await fetchBytes(new URL('teeth.json', base).href));
    info = parseTeethInfo(JSON.parse(json) as unknown);
  } catch {
    return undefined;
  }
  try {
    const [ply, binding] = await Promise.all([
      fetchBytes(new URL(info.ply, base).href),
      fetchBytes(new URL(info.binding, base).href),
    ]);
    return { info, ply, binding };
  } catch (error) {
    console.info('aosrig-splat: teeth.json is here but its files are not:', error);
    return undefined;
  }
}

/**
 * Fetch the optional frozen mouth beside `character.json` (see mouthGlb.ts): `mouth.json`,
 * the meshes it names and, for the textured mode, the picture. Absent files mean none.
 *
 * @param base The URL of `character.json`, absolute.
 * @param picture Whether to fetch the picture too.
 * @param fetchBytes Fetches one URL's bytes, or throws.
 * @returns The files, or undefined.
 */
async function loadMouthMesh(
  base: string,
  picture: boolean,
  fetchBytes: (src: string) => Promise<Uint8Array>,
): Promise<AosrigMouthMeshFiles | undefined> {
  let info: AosrigMouthMeshFiles['info'];
  try {
    const json = new TextDecoder().decode(await fetchBytes(new URL('mouth.json', base).href));
    info = parseMouthMeshInfo(JSON.parse(json) as unknown);
  } catch {
    return undefined;
  }
  try {
    const [glb, texture] = await Promise.all([
      fetchBytes(new URL(info.glb, base).href),
      picture ? fetchBytes(new URL(info.texture, base).href) : Promise.resolve(undefined),
    ]);
    return texture ? { info, glb, texture } : { info, glb };
  } catch (error) {
    console.info('aosrig-splat: mouth.json is here but its files are not:', error);
    return undefined;
  }
}

/** Which of a package's optional files to fetch, and how. */
export interface AosrigSplatLoadOptions {
  /** Dense blink rows in the head's expression coefficient order, used when no fitted table is usable. */
  blinkRows?: ArkitToGnmOptions['blinkRows'];
  /**
   * What the page calls this character (its manifest id), for the loader's lines: the level it loads, said
   * first, and a refusal in words. Default: the package folder's name.
   */
  name?: string;
  /**
   * Told as the files arrive: the bytes so far, and the bytes the loader expects in all (the
   * sizes `character.json` lists for the files it fetches, the shared clip pack included). Both
   * count the files as they are, not as they travel: a server that compresses them sends fewer
   * bytes. The last call has `loaded === total`. A package that lists no sizes reports a total of
   * 0 until that last call.
   */
  onProgress?: (loadedBytes: number, totalBytes: number) => void;
  /**
   * The points first: when given, the package's points (`character.ply`, unpacked when they come packed) are fetched
   * alone before any other file starts, and handed here the moment they are in, so a host can draw the character
   * still while the rest comes (the studio's order, webapp/src/studio/characterParts.ts: nothing waits for the head
   * or the clips before the first picture). The bundle the load resolves with is the same either way.
   */
  onPoints?: (ply: Uint8Array, descriptor: AosrigSplatDescriptor) => void;
  /**
   * The first part of the points, with `onPoints`: a packed points file of its own that draws the character by itself
   * (the studio's published copy names one, `first.psp`: every point without its highlights, a third of the bytes).
   * Fetched, hash-checked and handed to `onFirstPoints` before the whole points, so a host draws the character still
   * from it while they come. `src` is relative to `character.json`. One that does not come or does not match is said
   * and skipped: never the reason a character does not load.
   */
  firstPoints?: { src: string; sha256: string; count: number } | null;
  /** Handed the first part's points (unpacked), with `firstPoints`. */
  onFirstPoints?: (ply: Uint8Array, descriptor: AosrigSplatDescriptor) => void;
  /** The mouth's inside: `teeth.json` and the files it names, and `mouth_hidden.bin`. Default true. */
  mouth?: boolean;
  /**
   * With `mouth`, the teeth's points (`teeth.json` and the files it names). Default true; false
   * keeps `mouth_hidden.bin` (the closed mouth's inside points) for a host that draws no teeth.
   */
  teeth?: boolean;
  /** Version 1's pose corrections (`corrective/`); version 2 carries none. Default true. */
  corrective?: boolean;
  /**
   * The package's frozen mouth (`mouth.glb`) instead of the teeth's points: 'plain' fetches
   * `mouth.json` and `mouth.glb`, 'textured' the picture too. Default 'off' (nothing of it
   * fetched). Tala Me This draws Tala with it.
   */
  mouthMesh?: 'off' | 'plain' | 'textured';
  /** The strand hair's files (`hair/`), when the package carries them. Default true. */
  hair?: boolean;
  /** The cloth's files (`cloth/`), when the package carries them. Default true. */
  cloth?: boolean;
  /** The face's trained UV binding (`uvAttachment`), when the package carries it. Default true. */
  uvAttachment?: boolean;
  /**
   * Version 2 only: more clip files of the package's `clips.json` format (`soma-clips`) to
   * play on this character, absolute URLs or relative to `character.json`. A clip plays on
   * every character of the same skeleton, so a game's shared clips live in one file.
   */
  clipFiles?: readonly string[];
  /**
   * Version 2 only: a clip of a `clipFiles` file takes the place of the package's own clip
   * of the same name, and of the shared pack's (the core's standard locomotion set over a
   * package's copies of the pack's walk and run). Default false: the package's own clips
   * win, then the pack's, then the files', in that order.
   */
  clipFilesWin?: boolean;
  /**
   * Version 2 only: fetch the shared clip pack the package names (`sharedClips`). Default
   * true; a game that brings its own clip file (`clipFiles`) may skip the whole pack.
   */
  sharedClips?: boolean;
  /**
   * Version 2 only: the character stands first, and the face's rig loads in after it. The face's expression table
   * (41 MB of the 42 MB `head.aosrig`), the face's UV binding and the shared clip pack are not waited for: the bundle
   * carries `later` for them. Of `head.aosrig` only the rest is asked for now, by two byte ranges (every blob but the
   * table, 1.2 MB), and of the UV binding its first bytes (how its points are drawn). A host that does not answer a
   * range exactly gives the whole file, as without this; so does a character whose mouth is built from the table (the
   * closed mouth's points, or the mouth's inside when the host asks for it). Default false.
   */
  standFirst?: boolean;
  /**
   * With `standFirst`: the clip the character stands with, when the host names one. One that is not among the
   * package's own clips is in the shared pack, which then comes before the stand.
   */
  standClip?: string;
  /**
   * With `standFirst`: `body.glb` (the mesh the shadows draw and the light is read off, never drawn itself) after the
   * stand too, for a host that casts no shadow and asks for no light at load (`later.body`).
   */
  bodyLater?: boolean;
  /**
   * Told the head's layout (`aosrigHeadLayout`) the moment its header is in, before the rest of the files: a host
   * starts building the head's program then (`prepareCharacterPrograms`).
   */
  onHeadLayout?: (layout: GnmHeadLayout) => void;
  /**
   * Told the points' harmonics per gaussian the moment the points file's first bytes are in (its header), while the
   * rest of it still streams: a host starts building the deformation's program then.
   */
  onPointsHeader?: (shCount: number, descriptor: AosrigSplatDescriptor) => void;
  /**
   * Awaited between blocks of turning packed files back into plain ones, so frames keep drawing while a
   * character loads behind one already on screen. Omit to do it in one go.
   */
  pause?: () => Promise<void>;
  /**
   * Files and parts already downloaded and checked, by SHA-256 (another character sharing
   * a head part, or a fuller copy sharing its head and skeleton): used instead of fetching again.
   */
  reuse?: ReadonlyMap<string, Uint8Array>;
  /**
   * Keep file parts and the head and skeleton files in the bundle's `shared`, by SHA-256,
   * for another character or a fuller copy's `reuse`.
   */
  keepShared?: boolean;
  /**
   * The `fetch` every file goes through (the descriptor, the package's files, the shared
   * clips), for a package on a private store: `createAamResolver(client).fetch` adds the
   * asset manager's key. Defaults to the global `fetch`.
   */
  fetch?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

/** One shared clip pack for the page: its bytes until read, then its clips per skeleton. */
interface SharedPack {
  bytes: Promise<Uint8Array> | null;
  read: Map<string, Promise<{ clips: SomaClip[]; refused: { name: string; reason: string }[] }>>;
}

/**
 * The page's shared clip packs, by URL and hash: every character of a scene that names the
 * same pack fetches, checks and reads it once (the clips' numbers are then shared). Held until
 * {@link releaseSharedClips}.
 */
const sharedPacks = new Map<string, SharedPack>();

/**
 * Forget the page's shared clip packs (their bytes and the clips read from them), so their memory
 * goes once the characters that play them are gone. A host calls it when its last character is
 * disposed; a character loaded afterwards fetches the pack again.
 *
 * @returns Nothing.
 * @example
 * ```ts
 * character.dispose();
 * releaseSharedClips(); // the last one: the shared pack can go
 * ```
 */
export function releaseSharedClips(): void {
  sharedPacks.clear();
}

/**
 * The shared pack's entry, its download started unless it has been read for these joints.
 *
 * @param url The pack's URL, absolute.
 * @param sha256 Its hash from `character.json`.
 * @param joints The skeleton's joint names, which the reading depends on.
 * @param fetchHashed Fetches one URL's bytes with their hash, hashed, or throws.
 * @returns The page's entry for the pack.
 */
function sharedPack(
  url: string,
  sha256: string,
  joints: readonly string[],
  fetchHashed: (src: string, sha256: string) => Promise<HashedFile>,
): SharedPack {
  const key = `${url}#${sha256}`;
  let pack = sharedPacks.get(key);
  if (!pack) {
    pack = { bytes: null, read: new Map() };
    sharedPacks.set(key, pack);
  }
  if (!pack.read.has(joints.join(','))) {
    pack.bytes ??= (async () => {
      const hashed = await fetchHashed(url, sha256);
      if (hashed.hex !== sha256)
        throw new Error('aosrig-splat: hash mismatch for the shared clip pack');
      return hashed.bytes;
    })();
    pack.bytes.catch(() => sharedPacks.delete(key));
  }
  return pack;
}

/**
 * The shared pack's clips read against a skeleton, once per page for the joints it has.
 *
 * @param pack The page's entry (`sharedPack`).
 * @param skeleton The character's skeleton.
 * @returns The clips, and the ones left out with why.
 */
function readSharedPack(
  pack: SharedPack,
  skeleton: SomaSkeleton,
): Promise<{ clips: SomaClip[]; refused: { name: string; reason: string }[] }> {
  const joints = skeleton.names.join(',');
  let read = pack.read.get(joints);
  if (!read) {
    const bytes = pack.bytes;
    if (!bytes) throw new Error('aosrig-splat: the shared clip pack was not fetched');
    read = bytes.then((b) =>
      parseSomaClips(JSON.parse(new TextDecoder().decode(b)) as unknown, skeleton),
    );
    pack.read.set(joints, read);
    // Read: the bytes go (a character with other joints would fetch them again).
    void read.then(
      () => {
        pack.bytes = null;
      },
      () => pack.read.delete(joints),
    );
  }
  return read;
}

/**
 * {@link readSharedPack} for a character already standing: the pack parsed off the page's thread (its 16.9 MB of
 * JSON held the page 119 ms) and read a clip at a time, the page given back between clips (`pause`). Once per page for
 * the joints it has, as `readSharedPack`, which shares its reading.
 *
 * @param pack The page's entry (`sharedPack`).
 * @param skeleton The character's skeleton.
 * @param pause Awaited between clips.
 * @returns The clips, and the ones left out with why.
 */
function readSharedPackLater(
  pack: SharedPack,
  skeleton: SomaSkeleton,
  pause: () => Promise<void>,
): Promise<{ clips: SomaClip[]; refused: { name: string; reason: string }[] }> {
  const joints = skeleton.names.join(',');
  let read = pack.read.get(joints);
  if (!read) {
    const bytes = pack.bytes;
    if (!bytes) throw new Error('aosrig-splat: the shared clip pack was not fetched');
    read = bytes.then(async (b) =>
      parseSomaClipsSliced(await parseClipFileOffThread(b), skeleton, pause),
    );
    pack.read.set(joints, read);
    void read.then(
      () => {
        pack.bytes = null;
      },
      () => pack.read.delete(joints),
    );
  }
  return read;
}

/** How much of a file is handed to a first look (`onPointsHeader`): every header the loader reads fits. */
const PEEK_BYTES = 64 * 1024;

/**
 * A `.aosrig` file's layout from its first bytes (its header): what the head's program is made for.
 *
 * @param front The file's first bytes, the whole header among them.
 * @returns The layout, or null for bytes that do not hold a whole header.
 */
export function aosrigHeadLayout(front: Uint8Array): GnmHeadLayout | null {
  if (front.length < 16 || new TextDecoder().decode(front.subarray(0, 8)) !== 'AOSRIG01')
    return null;
  const headerLen = new DataView(front.buffer, front.byteOffset, front.byteLength).getUint32(
    8,
    true,
  );
  if (16 + headerLen > front.length) return null;
  try {
    const h = JSON.parse(new TextDecoder().decode(front.subarray(16, 16 + headerLen))) as {
      vertexCount?: unknown;
      coeffCount?: unknown;
      joints?: unknown;
      buffers?: { name?: unknown }[];
    };
    if (
      typeof h.vertexCount !== 'number' ||
      typeof h.coeffCount !== 'number' ||
      !Array.isArray(h.joints)
    )
      return null;
    return {
      V: h.vertexCount,
      E: h.coeffCount,
      J: h.joints.length,
      useStitch: Array.isArray(h.buffers) && h.buffers.some((b) => b.name === 'stitchLocal'),
    };
  } catch {
    return null;
  }
}

/**
 * A points file's harmonics per gaussian from its first bytes: the packed file's header says it (`shCount`), a plain
 * PLY's header lists its `f_rest_` properties.
 *
 * @param first The file's first bytes.
 * @returns The harmonics per gaussian, or null for bytes that do not hold a whole header.
 */
export function pointsShCount(first: Uint8Array): number | null {
  if (isPackedSplats(first)) {
    if (first.length < 12) return null;
    const headerLen = new DataView(first.buffer, first.byteOffset, first.byteLength).getUint32(
      8,
      true,
    );
    if (12 + headerLen > first.length) return null;
    try {
      const h = JSON.parse(new TextDecoder().decode(first.subarray(12, 12 + headerLen))) as {
        shCount?: unknown;
      };
      return typeof h.shCount === 'number' ? h.shCount : null;
    } catch {
      return null;
    }
  }
  const text = new TextDecoder().decode(first);
  const end = text.indexOf('end_header');
  if (!text.startsWith('ply') || end < 0) return null;
  return (text.slice(0, end).match(/^property \w+ f_rest_\d+\s*$/gm) ?? []).length;
}

/**
 * Where a `.aosrig` file's expression table lies, from its first bytes: the header (16 bytes, then its JSON) names
 * every blob's place. A character that stands first takes every other blob now (`standFirst`) and the table after.
 *
 * @param front The file's first bytes, the whole header among them.
 * @returns The file's length, the table's bytes (`tableFrom` to `tableTo`, exclusive) and whether the head has a mouth,
 *   or null for bytes that do not hold a whole header, or a table that is not one run of bytes on its own.
 */
export function aosrigStandPlan(
  front: Uint8Array,
): { total: number; tableFrom: number; tableTo: number; mouth: boolean } | null {
  if (front.length < 16 || new TextDecoder().decode(front.subarray(0, 8)) !== 'AOSRIG01')
    return null;
  const view = new DataView(front.buffer, front.byteOffset, front.byteLength);
  const headerLen = view.getUint32(8, true);
  const total = view.getUint32(12, true);
  if (16 + headerLen > front.length) return null;
  let header: {
    buffers?: { name?: unknown; offset?: unknown; byteLength?: unknown }[];
    mouth?: unknown;
  };
  try {
    header = JSON.parse(
      new TextDecoder().decode(front.subarray(16, 16 + headerLen)),
    ) as typeof header;
  } catch {
    return null;
  }
  const blobs = Array.isArray(header.buffers) ? header.buffers : [];
  const table = blobs.find((b) => b.name === 'basis');
  if (!table || typeof table.offset !== 'number' || typeof table.byteLength !== 'number')
    return null;
  const tableFrom = table.offset;
  const tableTo = table.offset + table.byteLength;
  if (tableFrom < 16 + headerLen || tableTo > total) return null;
  // no other blob may share its bytes: they would be left out with it
  for (const b of blobs) {
    if (b === table || typeof b.offset !== 'number' || typeof b.byteLength !== 'number') continue;
    if (b.offset < tableTo && b.offset + b.byteLength > tableFrom) return null;
  }
  return { total, tableFrom, tableTo, mouth: header.mouth !== undefined };
}

/**
 * Version 2's clips out of the checked files (`skeleton.json` and `clips.json` are then
 * dropped from `files`: the rig is built from what is parsed here): the package's own, then
 * its shared pack's, then the host's clip files. A clip that breaks a rule, or one whose
 * name the character already has, is left out and said in the console.
 *
 * @param descriptor The validated descriptor.
 * @param files The checked files.
 * @param skeleton The skeleton, read from `skeleton.json`.
 * @param pack The package's shared pack, read, when there is one.
 * @param shared The host's clip files' bytes, by the URL the host gave.
 * @param filesWin Whether host clip files replace earlier clips with the same name.
 * @returns The skeleton and every clip it plays.
 */
function readSoma(
  descriptor: AosrigSplatDescriptor,
  files: Map<string, Uint8Array>,
  skeleton: SomaSkeleton,
  pack: { clips: SomaClip[]; refused: { name: string; reason: string }[] } | null,
  shared: readonly { src: string; bytes: Uint8Array }[],
  filesWin = false,
): { skeleton: SomaSkeleton; clips: SomaClip[] } {
  const text = (bytes: Uint8Array | undefined): unknown =>
    JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  const own = parseSomaClips(text(files.get('clips.json')), skeleton);
  const listed = descriptor.clips ?? [];
  if (own.clips.some((c) => !listed.includes(c.name)))
    throw new Error("aosrig-splat: clips.json's clips are not character.json's");
  files.delete('skeleton.json');
  files.delete('clips.json');
  const clips = own.clips.slice();
  const said = own.refused.map((r) => `${r.name} ${r.reason}`);
  const have = new Set(clips.map((c) => c.name));
  if (pack) {
    said.push(...pack.refused.map((r) => `${r.name} (the shared pack) ${r.reason}`));
    for (const clip of pack.clips) {
      if (have.has(clip.name)) continue;
      have.add(clip.name);
      clips.push(clip);
    }
  }
  for (const { src, bytes } of shared) {
    let file;
    try {
      file = parseSomaClips(text(bytes), skeleton);
    } catch (error) {
      said.push(`${src}: ${String(error)}`);
      continue;
    }
    said.push(...file.refused.map((r) => `${r.name} (${src}) ${r.reason}`));
    for (const clip of file.clips) {
      if (have.has(clip.name)) {
        if (!filesWin) continue;
        // The file's clip in the place of the earlier one of that name.
        const at = clips.findIndex((c) => c.name === clip.name);
        if (at >= 0) clips[at] = clip;
        continue;
      }
      have.add(clip.name);
      clips.push(clip);
    }
  }
  if (said.length > 0) console.info(`aosrig-splat: clips left out: ${said.join('; ')}`);
  return { skeleton, clips };
}

/**
 * Load an extracted character archive, validating all content hashes.
 *
 * @param url URL of character.json.
 * @param signal Optional cancellation signal.
 * @param options Which optional files to fetch, progress, a custom `fetch` (see {@link AosrigSplatLoadOptions}).
 * @returns Verified descriptor and files.
 * @example
 * ```ts
 * const bundle = await loadAosrigSplatBundle('characters/hero/character.json');
 * console.log(bundle.descriptor.splatCount);
 * ```
 */
export async function loadAosrigSplatBundle(
  url: string,
  signal?: AbortSignal,
  options: AosrigSplatLoadOptions = {},
): Promise<AosrigSplatBundle> {
  warmHashWorker();
  url = gameUrl(url);
  const fetchResponse = async (
    src: string,
    abort: AbortSignal | null | undefined = signal,
    sha256?: string,
    reload = false,
  ): Promise<Response> => {
    // Called, not taken as a value: a browser's fetch refuses to run detached from window. The file's hash goes with
    // it for core's asset cache (the loading order's fetch), which answers a file it holds by its hash from the
    // browser; a plain fetch ignores it. `reload` asks the network again, past any copy.
    const init: AssetFetchInit = {
      ...(abort ? { signal: abort } : {}),
      ...(sha256 !== undefined ? { sha256 } : {}),
      ...(reload ? { cache: 'reload' as const } : {}),
    };
    const response = await (options.fetch ? options.fetch(src, init) : fetch(src, init));
    if (!response.ok) throw new Error(`aosrig-splat: ${src}: HTTP ${String(response.status)}`);
    return response;
  };
  // (said until the load is done: what comes after the character stands, `later`, is not the load's progress)
  let progressDone = false;
  const onProgress = options.onProgress
    ? (loadedBytes: number, totalBytes: number): void => {
        if (!progressDone) options.onProgress?.(loadedBytes, totalBytes);
      }
    : undefined;
  let loaded = 0;
  let total = 0;
  // A file's bytes, counted as they stream in when the host wants progress.
  const readBody = async (
    response: Response,
    peek?: (first: Uint8Array) => void,
  ): Promise<Uint8Array> => {
    // (`peek`: told the file's first bytes, 64 KB or the whole file, while the rest still streams)
    let peeked = !peek;
    const look = (parts: readonly Uint8Array[], size: number, done: boolean): void => {
      if (peeked || (!done && size < PEEK_BYTES)) return;
      peeked = true;
      const first = new Uint8Array(Math.min(size, PEEK_BYTES));
      let at = 0;
      for (const part of parts) {
        if (at >= first.length) break;
        first.set(part.subarray(0, first.length - at), at);
        at += Math.min(part.length, first.length - at);
      }
      try {
        peek?.(first);
      } catch (error) {
        console.info('aosrig-splat: a first look at a file failed:', error);
      }
    };
    if ((!onProgress && !peek) || !response.body) {
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (onProgress) {
        loaded += bytes.length;
        onProgress(loaded, total);
      }
      look([bytes], bytes.length, true);
      return bytes;
    }
    const reader = response.body.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      size += value.length;
      loaded += value.length;
      onProgress?.(loaded, total);
      look(parts, size, false);
    }
    look(parts, size, true);
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const part of parts) {
      bytes.set(part, at);
      at += part.length;
    }
    return bytes;
  };
  const fetchBytes = async (src: string): Promise<Uint8Array> => readBody(await fetchResponse(src));
  /**
   * A file with its hash from `character.json`, hashed. A copy that does not match (a cache's, made from a broken
   * download) is asked for once more from the network, which replaces it; the caller checks the second answer.
   *
   * @param src The file.
   * @param sha256 Its hash.
   * @param abort This load's abort, or null for a file the page shares.
   * @returns The file hashed.
   */
  const fetchHashed = async (
    src: string,
    sha256: string,
    abort: AbortSignal | null | undefined = signal,
    peek?: (first: Uint8Array) => void,
  ): Promise<HashedFile> => {
    const hashed = await sha256Of(await readBody(await fetchResponse(src, abort, sha256), peek));
    if (hashed.hex === sha256) return hashed;
    return sha256Of(await readBody(await fetchResponse(src, abort, sha256, true)));
  };
  // The page's shared clip pack serves every character that names it: this load's abort is not its.
  const fetchShared = (src: string, sha256: string): Promise<HashedFile> =>
    fetchHashed(src, sha256, null);
  /**
   * Bytes `from` to `to` (inclusive) of a file, by a byte range, or null when the host does not answer with exactly
   * them (a host that ignores ranges answers the whole file: it is not read). A browser asks a range uncompressed, so a
   * host that keeps compressed copies answers it from the plain file; one that answers a range of its compressed copy
   * cannot be read, and is null too.
   */
  const fetchRange = async (
    src: string,
    from: number,
    to: number,
    shorter = false,
  ): Promise<Uint8Array | null> => {
    try {
      const init = {
        ...(signal ? { signal } : {}),
        headers: { Range: `bytes=${String(from)}-${String(to)}` },
      };
      const response = await (options.fetch ? options.fetch(src, init) : fetch(src, init));
      if (response.status !== 206) {
        void response.body?.cancel();
        return null;
      }
      const bytes = await readBody(response);
      // (`shorter`: a range that runs past the file's end is answered to its end)
      return bytes.length === to - from + 1 ||
        (shorter && bytes.length > 0 && bytes.length < to - from + 1)
        ? bytes
        : null;
    } catch (error) {
      if (signal?.aborted) throw error;
      return null;
    }
  };
  const first = await fetchResponse(url);
  const descriptor = parseDescriptor(
    JSON.parse(new TextDecoder().decode(await first.arrayBuffer())) as unknown,
  );
  const files = new Map<string, Uint8Array>();
  // Every other file is beside character.json where it ended up: a stable address that redirects
  // to the current version's character.json resolves them in that version's folder. A response a
  // host's fetch made itself may carry no URL; the address asked for stands in.
  const requested = new URL(url, typeof location === 'undefined' ? undefined : location.href).href;
  const base = first.url ? new URL(first.url, requested).href : requested;
  const sharedParts = options.keepShared ? new Map<string, Uint8Array>() : undefined;
  /**
   * Read a descriptor file, assembling and checking its parts before its whole hash.
   *
   * @param name The logical file name.
   * @returns The whole file's bytes, as for a single source.
   */
  const loadFile = async (
    name: string,
    peek?: (first: Uint8Array) => void,
  ): Promise<Uint8Array> => {
    const entry = descriptor.files[name];
    const known = options.reuse?.get(entry.sha256);
    if (known) {
      if (sharedParts && entry.parts)
        for (const part of entry.parts) {
          const bytes = options.reuse?.get(part.sha256);
          if (bytes) sharedParts.set(part.sha256, bytes);
        }
      return known;
    }
    let hashed: HashedFile;
    if (entry.parts) {
      const parts: Uint8Array[] = [];
      let size = 0;
      for (const part of entry.parts) {
        let bytes = options.reuse?.get(part.sha256) ?? sharedParts?.get(part.sha256);
        if (!bytes) {
          const hashed = await fetchHashed(new URL(part.src, base).href, part.sha256);
          if (hashed.hex !== part.sha256)
            throw new Error(`aosrig-splat: hash mismatch for ${name} part ${part.src}`);
          bytes = hashed.bytes;
        }
        if (bytes.length !== part.bytes)
          throw new Error(`aosrig-splat: byte length mismatch for ${name} part ${part.src}`);
        sharedParts?.set(part.sha256, bytes);
        parts.push(bytes);
        size += bytes.length;
      }
      const whole = new Uint8Array(size);
      let offset = 0;
      for (const part of parts) {
        whole.set(part, offset);
        offset += part.length;
      }
      hashed = await sha256Of(whole);
    } else if (entry.src !== undefined) {
      hashed = await fetchHashed(new URL(entry.src, base).href, entry.sha256, signal, peek);
    } else {
      throw new Error(`aosrig-splat: missing source for ${name}`);
    }
    if (hashed.hex !== entry.sha256) throw new Error(`aosrig-splat: hash mismatch for ${name}`);
    return hashed.bytes;
  };
  // What this package is, said first. A phone or a headset refuses a build (no level name on its folder) or a
  // package over its cap before any more bytes come; a computer loads it and says the same line as a warning.
  // No option turns this off: a game that wants a build on a phone has no road to it.
  const level = levelOfPackage(base, descriptor.splatCount);
  const who = options.name ?? level.package;
  console.info(`aosrig-splat: ${levelLine(who, level)}`);
  const verdict = levelVerdict(who, level);
  if (verdict) {
    if (!verdict.refuse) console.warn(`aosrig-splat: ${verdict.line}`);
    else {
      // The 256 level beside it, for the line, when the ladder is there: one small file, asked only on a refusal,
      // so a computer's warning sends nothing more and no 404 reaches its console.
      const instead = siblingLevelUrl(base, level);
      let insteadPoints: number | null = null;
      if (instead !== null) {
        try {
          const sibling = parseDescriptor(
            JSON.parse(
              new TextDecoder().decode(await (await fetchResponse(instead)).arrayBuffer()),
            ) as unknown,
          );
          insteadPoints = sibling.splatCount;
        } catch {
          /* no ladder beside it: the line says which level to make, without its points */
        }
      }
      const said = levelVerdict(who, level, undefined, insteadPoints) ?? verdict;
      throw new Error(`aosrig-splat: ${said.line}`);
    }
  }
  // Standing first (`standFirst`): the face's table, its UV binding and the shared pack after the stand. A head made of
  // parts, or one another copy already holds (`reuse`), comes whole as before.
  const headEntry = descriptor.files['head.aosrig'] as
    AosrigSplatDescriptor['files'][string] | undefined;
  const standFirst =
    options.standFirst === true &&
    descriptor.version === 2 &&
    headEntry !== undefined &&
    headEntry.src !== undefined &&
    headEntry.parts === undefined &&
    !options.reuse?.has(headEntry.sha256);
  // Studio arms a packaged DEC1 decoder before its first frame, so its UV rows and block must be ready at load.
  const deferUv = standFirst && descriptor.faceDecoder === undefined;
  const bodyAfter = standFirst && options.bodyLater === true && 'body.glb' in descriptor.files;
  const headBytes = standFirst
    ? (descriptor.package?.files?.find((f) => f.path === headEntry.src)?.bytes ??
      headEntry.bytes ??
      0)
    : 0;
  if (onProgress) {
    total = expectedBytes(descriptor, {
      mouth: options.mouth ?? true,
      teeth: options.teeth ?? true,
      corrective: options.corrective ?? true,
      sharedClips: !standFirst && (options.sharedClips ?? true),
      uvAttachment: !deferUv && (options.uvAttachment ?? true),
      reuse: options.reuse,
    });
    const bodyEntry = descriptor.files['body.glb'] as
      AosrigSplatDescriptor['files'][string] | undefined;
    if (bodyAfter && bodyEntry?.src !== undefined)
      total -=
        descriptor.package?.files?.find((f) => f.path === bodyEntry.src)?.bytes ??
        bodyEntry.bytes ??
        0;
    // (its standing part is counted as its ranges come)
    total -= headBytes;
    onProgress(0, total);
  }
  // The points first and alone, when the host draws them still before the rest (`onPoints`): every other file starts
  // only after them, so on a phone's line they are not sharing it with the head's 40 MB.
  const onPoints = options.onPoints;
  const pointsEntry = descriptor.files['character.ply'];
  if (onPoints) {
    let bytes = options.reuse?.get(pointsEntry.sha256);
    // The first part first (`firstPoints`): a still picture from every point without its highlights while the whole
    // points come.
    const firstPart = options.firstPoints;
    if (!bytes && firstPart && options.onFirstPoints) {
      try {
        const hashed = await fetchHashed(new URL(firstPart.src, base).href, firstPart.sha256);
        if (hashed.hex !== firstPart.sha256) throw new Error('hash mismatch');
        const ply = isPackedSplats(hashed.bytes)
          ? options.pause
            ? await unpackSplatsAsync(hashed.bytes, firstPart.count, options.pause)
            : unpackSplats(hashed.bytes, firstPart.count)
          : hashed.bytes;
        options.onFirstPoints(ply, descriptor);
      } catch (error) {
        console.info('aosrig-splat: the first part of the points was not drawn:', error);
      }
    }
    bytes = await loadFile('character.ply');
    if (isPackedSplats(bytes))
      bytes = options.pause
        ? await unpackSplatsAsync(bytes, descriptor.splatCount, options.pause)
        : unpackSplats(bytes, descriptor.splatCount);
    files.set('character.ply', bytes);
    try {
      onPoints(bytes, descriptor);
    } catch (error) {
      console.info('aosrig-splat: the still points were not drawn:', error);
    }
  }
  const creature = descriptor.kind === 'creature';
  // A creature has no mouth, no face table, no corrections and no shared person's clips.
  const wantMouth = !creature && (options.mouth ?? true);
  // Version 2 carries no pose corrections (they were made on the version 1 body).
  const wantCorrective = (options.corrective ?? true) && descriptor.version === 1;
  // The package's frozen mouth, when the host asks for it; the teeth's points are then not fetched.
  const wantMesh = options.mouthMesh ?? 'off';
  // The optional files are found by asking for them, and a file that is not there is a 404 the
  // browser logs in red in every app. A package that lists its files (`package.files`, as
  // current studio exports do) says which are there: only those are asked for.
  const listing = descriptor.package?.files;
  const carries = (path: string): boolean =>
    listing === undefined || listing.some((f) => f.path === path);
  // The optional files are checked against the SHA-256 the listing gives them (character.json's
  // own `files` covers only the required ones): a file that does not match is refused, and the
  // character loads without that part. A package whose listing gives no hash is taken as it is.
  const listedHashes = new Map<string, string>();
  for (const f of listing ?? [])
    if (f.sha256 !== undefined) listedHashes.set(new URL(f.path, base).href, f.sha256);
  const fetchOptional = async (src: string): Promise<Uint8Array> => {
    const want = listedHashes.get(new URL(src, base).href);
    if (want === undefined) return fetchBytes(src);
    const hashed = await fetchHashed(src, want);
    if (hashed.hex !== want) {
      console.warn(`aosrig-splat: ${src} does not match its hash in character.json; not used`);
      throw new Error(`aosrig-splat: hash mismatch for ${src}`);
    }
    return hashed.bytes;
  };
  const mouthMesh =
    wantMesh !== 'off' && carries('mouth.json')
      ? loadMouthMesh(base, wantMesh === 'textured', fetchOptional)
      : Promise.resolve(undefined);
  const teeth =
    wantMouth && wantMesh === 'off' && (options.teeth ?? true) && carries('teeth.json')
      ? loadTeeth(base, fetchOptional)
      : Promise.resolve(undefined);
  const corrective =
    wantCorrective && (descriptor.corrective !== undefined || carries('corrective/index.json'))
      ? loadCorrective(base, descriptor, fetchOptional)
      : Promise.resolve(undefined);
  const mouthHidden =
    wantMouth && carries('mouth_hidden.bin')
      ? loadMouthHidden(base, descriptor, fetchOptional)
      : Promise.resolve(undefined);
  // The face's files: optional, hash-checked, and never the reason a character does not load.
  const optional = <T extends { src: string; sha256: string }>(
    info: T | undefined,
    what: string,
  ): Promise<{ info: T; bytes: Uint8Array } | undefined> =>
    info
      ? fetchHashed(new URL(info.src, base).href, info.sha256)
          .then((hashed) => {
            if (hashed.hex !== info.sha256) throw new Error(`hash mismatch for ${info.src}`);
            return { info, bytes: hashed.bytes };
          })
          .catch((error: unknown) => {
            console.warn(`aosrig-splat: ${what}:`, error);
            return undefined;
          })
      : Promise.resolve(undefined);
  const faceArkit = optional(
    creature ? undefined : descriptor.face?.arkit,
    'the face table is not used; the face plays the stopgap table',
  );
  const wantUv = (options.uvAttachment ?? true) && descriptor.uvAttachment !== undefined;
  const uvLater = (): Promise<
    { info: { src: string; sha256: string }; bytes: Uint8Array } | undefined
  > =>
    optional(descriptor.uvAttachment, 'the UV attachment is not used; the face rides bindings.bin');
  // Standing first: of the UV binding only its first bytes now (how its points are drawn); the rest after the stand.
  // A host that does not answer the range gives it whole now, as before.
  const uvStand: Promise<boolean | null> =
    deferUv && wantUv && descriptor.uvAttachment
      ? fetchRange(new URL(descriptor.uvAttachment.src, base).href, 0, 31).then((head) => {
          if (head && onProgress) total += head.length;
          return head ? uvAttachmentAntialiased(head) : null;
        })
      : Promise.resolve(null);
  const uvAttachment = wantUv
    ? uvStand.then((flag) => (flag === null ? uvLater() : undefined))
    : Promise.resolve(undefined);
  // Strand hair, when the package's listing names its two files (the packer's; never guessed
  // for a package without a listing) and the host wants it (hair/hairRuntime.ts).
  const listed = (path: string): boolean => listing?.some((f) => f.path === path) ?? false;
  const hair =
    (options.hair ?? true) && listed('hair/hair.json') && listed('hair/hair.bind.bin')
      ? Promise.all([
          fetchOptional(new URL('hair/hair.json', base).href),
          fetchOptional(new URL('hair/hair.bind.bin', base).href),
        ])
          .then(([json, bind]) => ({ json, bind }))
          .catch((error: unknown) => {
            console.warn('aosrig-splat: the strand hair is not used:', error);
            return undefined;
          })
      : Promise.resolve(undefined);
  // The cloth, when the listing names its manifest (cloth/cloth.json) and the host wants it: the manifest's own
  // files follow, every one listed and hashed (cloth/clothRuntime.ts).
  const cloth =
    (options.cloth ?? true) && listed('cloth/cloth.json')
      ? fetchOptional(new URL('cloth/cloth.json', base).href)
          .then(async (manifest) => {
            const names = clothFileNames(manifest).filter((n) => listed(`cloth/${n}`));
            const bytes = await Promise.all(
              names.map((n) => fetchOptional(new URL(`cloth/${n}`, base).href)),
            );
            const files = new Map<string, Uint8Array>();
            names.forEach((n, i) => {
              files.set(n, bytes[i]);
            });
            return { manifest, files };
          })
          .catch((error: unknown) => {
            console.warn('aosrig-splat: the cloth is not used:', error);
            return undefined;
          })
      : Promise.resolve(undefined);
  const version = descriptor.version;
  // The package's shared clip pack, started beside its files (once per page for every
  // character that names it).
  const named =
    version === 2 && !creature && (options.sharedClips ?? true)
      ? descriptor.sharedClips
      : undefined;
  // The shared clip files, fetched beside the package's own (their bytes are not hashed).
  // A creature plays its own moves only: a person's clip moves it the wrong way.
  const clipFiles = version === 2 && !creature ? (options.clipFiles ?? []) : [];
  if (creature && (options.clipFiles?.length ?? 0) > 0)
    console.info(
      "aosrig-splat: a creature plays its own moves; the host's clip files are not played on it",
    );
  const animation = descriptor.animation;
  const includesAnimation =
    typeof animation === 'object' &&
    animation !== null &&
    (animation as { intent?: unknown }).intent === 'included';
  const hostClipsWin = options.clipFilesWin === true && !includesAnimation;
  // A deferred pack can only add names. Read it now if its clips take precedence over host files.
  const packLater =
    standFirst &&
    named !== undefined &&
    (clipFiles.length === 0 || hostClipsWin) &&
    (options.standClip === undefined || (descriptor.clips ?? []).includes(options.standClip));
  const pack =
    named && !packLater
      ? sharedPack(new URL(named.src, base).href, named.sha256, descriptor.jointNames, fetchShared)
      : null;
  // A shared file that does not come is said, never the reason the character does not load.
  const sharedClips = Promise.all(
    clipFiles.map(async (src) => {
      try {
        return { src, bytes: await fetchBytes(new URL(src, base).href) };
      } catch (error) {
        console.info(`aosrig-splat: the clip file ${src} did not load:`, error);
        return null;
      }
    }),
  );
  // Standing first, of head.aosrig every blob but the expression table, by two byte ranges; null when the host does
  // not answer them exactly (the whole file is then read, as before).
  // (an object, not a let: it is set inside standingHead, read after it)
  const head = { stands: false };
  let headLayoutSaid = false;
  const standingHead = async (): Promise<Uint8Array | null> => {
    if (!standFirst || headEntry.src === undefined) return null;
    const src = new URL(headEntry.src, base).href;
    const firstAsk = 256 * 1024;
    if (onProgress) total += firstAsk;
    const front = await fetchRange(src, 0, firstAsk - 1, true);
    const plan = front ? aosrigStandPlan(front) : null;
    // the head's layout from its header, now: the host builds its program while the rest comes
    const layout = front ? aosrigHeadLayout(front) : null;
    if (layout) {
      headLayoutSaid = true;
      options.onHeadLayout?.(layout);
    }
    // (a head no bigger than the first ask is read whole, hash-checked, as without this)
    if (
      !front ||
      !plan ||
      plan.total <= front.length ||
      (headEntry.bytes !== undefined && plan.total !== headEntry.bytes)
    )
      return null;
    // A mouth is built from the table: the lips' edges are read off it (`buildLipEdges`), for the closed mouth's points
    // (`mouth_hidden.bin`) and for the mouth's inside. A character with either comes with its whole head; the UV
    // binding, the shared clips and the body's mesh still come after it stands.
    if (plan.mouth && ((await mouthHidden) ?? (await teeth) ?? (await mouthMesh)) !== undefined)
      return null;
    const whole = new Uint8Array(plan.total);
    whole.set(front.subarray(0, Math.min(front.length, plan.tableFrom)));
    // the rest of what comes before the table, when the first ask did not reach it
    if (plan.tableFrom > front.length) {
      if (onProgress) total += plan.tableFrom - front.length;
      const more = await fetchRange(src, front.length, plan.tableFrom - 1);
      if (!more) return null;
      whole.set(more, front.length);
    }
    // what comes after it
    if (plan.tableTo < plan.total) {
      if (onProgress) total += plan.total - plan.tableTo;
      const back = await fetchRange(src, plan.tableTo, plan.total - 1);
      if (!back) return null;
      whole.set(back, plan.tableTo);
    }
    head.stands = true;
    return whole;
  };
  // Standing first, the bindings are read while the points still come: unpacked against the head's rest surface,
  // their records checked, the lip shade read (read after the points, 0.38 s of a 1.1 M-point character's build waited
  // for them to be in before any of it started).
  // (a reading that fails is the build's to refuse, as before: it reads them again and says why)
  // (an object, not a let: it is set inside readBindingsAhead, read after the files)
  const ahead: { reading: Promise<AosrigSplatReadAhead | null> | null } = { reading: null };
  const readBindingsAhead = (): void => {
    if (!standFirst || ahead.reading) return;
    const packed = files.get('bindings.bin');
    const headBytes = files.get('head.aosrig');
    if (!packed || !headBytes) return;
    const pause = options.pause ?? (() => Promise.resolve());
    ahead.reading = (async (): Promise<AosrigSplatReadAhead | null> => {
      try {
        let plain = packed;
        if (isPackedBindings(packed)) {
          const rest = restVertices(parseAosRig(headBytes));
          plain = options.pause
            ? await unpackBindingsAsync(packed, descriptor, rest, options.pause)
            : unpackBindings(packed, descriptor, rest);
          files.set('bindings.bin', plain);
        }
        const records = await parseBindingsSliced(plain, descriptor, false, pause);
        const shade = await parseLipShadeSliced(
          plain,
          bindingRecordsEnd(descriptor),
          descriptor,
          pause,
        );
        const shadeTables = shade ? await lipShadeTablesSliced(shade, 'bits', pause) : null;
        return { records, shade, shadeTables };
      } catch {
        return null;
      }
    })();
  };
  await Promise.all(
    checkedFiles(descriptor).map(async (name) => {
      // the points, already in when they came first (`onPoints`); the body's mesh, after the stand (`bodyLater`)
      if (files.has(name) || (name === 'body.glb' && bodyAfter)) return;
      const pointsPeek =
        name === 'character.ply' && options.onPointsHeader
          ? (first: Uint8Array): void => {
              const k = pointsShCount(first);
              if (k !== null) options.onPointsHeader?.(k, descriptor);
            }
          : undefined;
      const standing = name === 'head.aosrig' ? await standingHead() : null;
      // (whole after all: its bytes are not in the total yet)
      if (name === 'head.aosrig' && standFirst && !standing && onProgress) total += headBytes;
      const bytes = standing ?? (await loadFile(name, pointsPeek));
      if (name === 'head.aosrig' && !headLayoutSaid) {
        const layout = aosrigHeadLayout(bytes);
        if (layout) options.onHeadLayout?.(layout);
      }
      files.set(name, bytes);
      if (name === 'bindings.bin' || name === 'head.aosrig') readBindingsAhead();
    }),
  );
  // (the bindings' reading, mostly done while the points came, finished before the points are unpacked)
  const read = ahead.reading ? await ahead.reading : null;
  await unpackFiles(files, descriptor, options.pause);
  const extra = await teeth;
  const corrections = await corrective;
  const hidden = await mouthHidden;
  const frozen = await mouthMesh;
  const bundle: AosrigSplatBundle = { descriptor, files, level };
  if (read) bundle.readAhead = read;
  const later: AosrigSplatLater = {
    head: null,
    uvAttachment: null,
    uvAntialiased: null,
    sharedClips: null,
    body: null,
  };
  // Kept before version 2's skeleton and clips are read and dropped from `files`.
  if (options.keepShared) {
    bundle.shared = new Map(sharedParts);
    for (const name of creature ? CREATURE_SHARED_FILES : SHARED_FILES[version]) {
      const bytes = files.get(name);
      // (a standing head is not the file its hash names)
      if (bytes && !(name === 'head.aosrig' && head.stands))
        bundle.shared.set(descriptor.files[name].sha256, bytes);
    }
  }
  if (creature) {
    // The skin as the deformation plays it: four joints a point, as a person's bindings.
    const skin = parseCreatureSkin(
      files.get('skin.bin') ?? new Uint8Array(0),
      descriptor.splatCount,
      descriptor.jointNames.length,
    );
    const played = playedSkin(skin);
    if (played.reduced > 0)
      console.info(
        `aosrig-splat: ${String(played.reduced)} of the creature's points name more than ${String(CREATURE_SKIN_PLAYED)} joints; each keeps its ${String(CREATURE_SKIN_PLAYED)} largest weights, scaled back to 1 (the most one lost: ${played.mostLost.toFixed(3)})`,
      );
    files.delete('skin.bin');
    files.set('bindings.bin', creatureBindings(played, descriptor.jointNames.length));
    const raw = JSON.parse(new TextDecoder().decode(files.get('skeleton.json'))) as unknown;
    // The body as character.json says it, else as the rig's skeleton file carries it.
    const block =
      descriptor.creature ??
      (raw !== null && typeof raw === 'object'
        ? (raw as Record<string, unknown>).creature
        : undefined);
    const body = readCreatureBody(block, descriptor.jointNames);
    const skeleton = parseCreatureSkeleton(raw, descriptor.jointNames, body);
    // The head as the skeleton names it when the block does not.
    const head =
      skeleton.head !== undefined && skeleton.head >= 0 ? skeleton.names[skeleton.head] : null;
    bundle.creature = { ...body, head: body.head ?? head };
    bundle.soma = readSoma(descriptor, files, skeleton, null, []);
  } else if (version === 2) {
    const skeleton = parseSomaSkeleton(
      JSON.parse(new TextDecoder().decode(files.get('skeleton.json'))) as unknown,
      descriptor.jointNames,
    );
    // A pack that does not come (or does not match its hash) is said: the character plays its
    // own clips, which carry the house names.
    let packClips: { clips: SomaClip[]; refused: { name: string; reason: string }[] } | null = null;
    if (pack && named) {
      try {
        packClips = await readSharedPack(pack, skeleton);
      } catch (error) {
        console.info(`aosrig-splat: the shared clip pack ${named.src} is not used:`, error);
      }
    }
    bundle.soma = readSoma(
      descriptor,
      files,
      skeleton,
      packClips,
      (await sharedClips).filter((f) => f !== null),
      hostClipsWin,
    );
    if (packLater) {
      const src = new URL(named.src, base).href;
      const has = new Set(bundle.soma.clips.map((c) => c.name));
      later.sharedClips = async (pause) => {
        try {
          const read = await readSharedPackLater(
            sharedPack(src, named.sha256, descriptor.jointNames, fetchShared),
            skeleton,
            pause,
          );
          for (const r of read.refused)
            console.info(`aosrig-splat: the shared pack's ${r.name} is left out: ${r.reason}`);
          // the package's own clips (and the host's files') keep their names
          return read.clips.filter((c) => !has.has(c.name));
        } catch (error) {
          console.info(`aosrig-splat: the shared clip pack ${named.src} is not used:`, error);
          return [];
        }
      };
    }
  }
  if (head.stands) later.head = () => loadFile('head.aosrig');
  if (bodyAfter) later.body = () => loadFile('body.glb');
  if (wantUv && (await uvStand) !== null) {
    later.uvAntialiased = await uvStand;
    later.uvAttachment = () => uvLater().then((uv) => packageUv(descriptor, uv?.bytes));
  }
  if (later.head || later.uvAttachment || later.sharedClips || later.body) bundle.later = later;
  if (extra) bundle.teeth = extra;
  if (corrections) bundle.corrective = corrections;
  if (hidden) bundle.mouthHidden = hidden;
  if (frozen) bundle.mouthMesh = frozen;
  const face = await faceArkit;
  if (face) bundle.faceArkit = face;
  if (options.blinkRows) bundle.blinkRows = options.blinkRows;
  if (!later.uvAttachment)
    Object.assign(bundle, packageUv(descriptor, (await uvAttachment)?.bytes));
  const hairFiles = await hair;
  if (hairFiles) bundle.hair = hairFiles;
  const clothFiles = await cloth;
  if (clothFiles) bundle.cloth = clothFiles;
  if (onProgress) {
    // A file the listing did not size, or a pack another character already fetched, leaves the
    // two apart: the last call says done.
    total = Math.max(total, loaded);
    onProgress(total, total);
  }
  progressDone = true;
  return bundle;
}

/**
 * A package's packed splats and bindings (packed.ts), once their hashes are checked, turned back into the
 * plain files everything else reads; a package without them is left exactly as it is.
 *
 * @param files The package's four files, by name; replaced in place.
 * @param descriptor The package's descriptor.
 * @param pause Awaited between blocks of the work, so frames keep drawing; omit to do it in one go.
 * @returns Resolves once the files are replaced.
 */
export async function unpackFiles(
  files: Map<string, Uint8Array>,
  descriptor: AosrigSplatDescriptor,
  pause?: () => Promise<void>,
): Promise<void> {
  const splats = files.get('character.ply');
  if (splats && isPackedSplats(splats))
    files.set(
      'character.ply',
      pause
        ? await unpackSplatsAsync(splats, descriptor.splatCount, pause)
        : unpackSplats(splats, descriptor.splatCount),
    );
  const bindings = files.get('bindings.bin');
  const head = files.get('head.aosrig');
  if (bindings && head && isPackedBindings(bindings)) {
    const rest = restVertices(parseAosRig(head));
    files.set(
      'bindings.bin',
      pause
        ? await unpackBindingsAsync(bindings, descriptor, rest, pause)
        : unpackBindings(bindings, descriptor, rest),
    );
  }
}

/** Bytes a binding record takes. */
const BINDING_RECORD = 112;

/**
 * Where a binding file's records end: the lip shade's blocks (`lipShade.ts`), when the file carries them,
 * start there.
 *
 * @param d The descriptor.
 * @returns The byte offset.
 */
export function bindingRecordsEnd(d: Pick<AosrigSplatDescriptor, 'splatCount'>): number {
  return 32 + d.splatCount * BINDING_RECORD;
}

/**
 * The lip shade's blocks after a binding file's records (`parseLipShade`): a video-trained character's lip seam and
 * contact shadow, or null for a file that ends with its records.
 *
 * @param bytes The binding file, as `parseBindings` took it.
 * @param d The descriptor.
 * @returns The blocks, or null.
 */
export function parseBindingShade(bytes: Uint8Array, d: AosrigSplatDescriptor): LipShade | null {
  return parseLipShade(bytes, bindingRecordsEnd(d), d);
}

/**
 * {@link parseBindingShade}, the page given back between blocks of its rows (`pause`).
 *
 * @param bytes The binding file.
 * @param d The descriptor.
 * @param pause Awaited between blocks.
 * @returns The lip shade, or null for a file that ends with its records.
 */
export function parseBindingShadeSliced(
  bytes: Uint8Array,
  d: AosrigSplatDescriptor,
  pause: () => Promise<void>,
): Promise<LipShade | null> {
  return parseLipShadeSliced(bytes, bindingRecordsEnd(d), d, pause);
}

/**
 * Fixed 112-byte little-endian binding records (docs/concepts/characters.md), followed, for a video-trained
 * character, by the lip shade's blocks (`lipShade.ts`), which are checked here and read by `parseBindingShade`.
 */
export function parseBindings(
  bytes: Uint8Array,
  d: AosrigSplatDescriptor,
  checkShade = true,
): Float32Array {
  const steps = bindingSteps(bytes, d, checkShade);
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}

/**
 * {@link parseBindings}, the page given back between blocks of its records (`pause`): a big character's bindings
 * held the page about 60 ms in one block (Tyrone, 1.1 M points).
 *
 * @param bytes The file.
 * @param d The descriptor.
 * @param checkShade Whether the lip shade's blocks after the records are checked.
 * @param pause Awaited between blocks.
 * @returns The records, as `parseBindings` gives them.
 */
export async function parseBindingsSliced(
  bytes: Uint8Array,
  d: AosrigSplatDescriptor,
  checkShade: boolean,
  pause: () => Promise<void>,
): Promise<Float32Array> {
  const steps = bindingSteps(bytes, d, checkShade);
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
    await pause();
  }
}

function* bindingSteps(
  bytes: Uint8Array,
  d: AosrigSplatDescriptor,
  checkShade: boolean,
): Generator<void, Float32Array> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bindingRecordsEnd(d);
  if (
    bytes.length < 32 ||
    new TextDecoder().decode(bytes.subarray(0, 8)) !== 'AOSBND01' ||
    v.getUint32(8, true) !== 1 ||
    v.getUint32(12, true) !== d.splatCount ||
    v.getUint32(16, true) !== BINDING_RECORD ||
    v.getUint32(20, true) !== d.headVertexCount ||
    v.getUint32(24, true) !== d.jointNames.length ||
    v.getUint32(28, true) !== 0 ||
    bytes.length < end
  )
    throw new Error('aosrig-splat: invalid bindings header or size');
  // What follows the records is the lip shade's blocks or nothing: anything else is refused here.
  if (checkShade) parseLipShade(bytes, end, d);
  // Copy makes alignment and ownership independent of a ZIP/fetch view's offset.
  const data = bytes.slice(32, end);
  const f = new Float32Array(data.buffer),
    u = new Uint32Array(data.buffer);
  for (let i = 0; i < d.splatCount; i++) {
    if (i % 16384 === 0) yield;
    const b = i * 28;
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      if (u[b + k] >= d.jointNames.length || !finite(f[b + 4 + k]) || f[b + 4 + k] < 0)
        throw new Error('aosrig-splat: invalid skin weight or joint');
      sum += f[b + 4 + k];
    }
    if (Math.abs(sum - 1) > 1e-4 || !finite(f[b + 11]) || f[b + 11] < 0 || f[b + 11] > 1)
      throw new Error('aosrig-splat: invalid binding weights');
    for (let k = 12; k < 28; k++)
      if (!finite(f[b + k])) throw new Error('aosrig-splat: nonfinite triangle frame');
    if (f[b + 11] > 0) {
      for (let k = 8; k < 11; k++)
        if (u[b + k] >= d.headVertexCount) throw new Error('aosrig-splat: invalid face vertex');
      const det =
        f[b + 12] * (f[b + 17] * f[b + 22] - f[b + 18] * f[b + 21]) -
        f[b + 13] * (f[b + 16] * f[b + 22] - f[b + 18] * f[b + 20]) +
        f[b + 14] * (f[b + 16] * f[b + 21] - f[b + 17] * f[b + 20]);
      if (Math.abs(det) < 1e-12) throw new Error('aosrig-splat: singular rest frame');
    }
  }
  return f;
}

/** INRIA float PLY view. Retains source order and SH coefficients. */
export interface GaussianPly {
  count: number;
  stride: number;
  properties: Map<string, number>;
  data: DataView;
  shCount: number;
}

/** Parse the binary float PLY emitted by the creator, rejecting unsupported layouts. */
export function parseGaussianPly(bytes: Uint8Array, expected: number): GaussianPly {
  let end = -1;
  // Headers are small; never decode hundreds of MB of binary payload as text.
  const header = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 65536)));
  const match = /end_header\r?\n/.exec(header);
  if (match) end = match.index + match[0].length;
  if (end < 0) throw new Error('aosrig-splat: missing PLY header');
  const lines = header.slice(0, end).trim().split(/\r?\n/);
  if (lines[0] !== 'ply' || !lines.includes('format binary_little_endian 1.0'))
    throw new Error('aosrig-splat: requires binary little-endian PLY');
  const properties = new Map<string, number>();
  let count = 0;
  let elements = 0;
  for (const line of lines) {
    if (line.startsWith('element ')) {
      elements++;
      const m = /^element vertex (\d+)$/.exec(line);
      if (!m) throw new Error('aosrig-splat: unexpected PLY element');
      count = Number(m[1]);
    }
    if (line.startsWith('property ')) {
      const m = /^property float (\w+)$/.exec(line);
      if (!m || properties.has(m[1])) throw new Error('aosrig-splat: unsupported PLY property');
      properties.set(m[1], properties.size);
    }
  }
  if (elements !== 1 || count !== expected || bytes.length !== end + count * properties.size * 4)
    throw new Error('aosrig-splat: PLY size/count mismatch');
  for (const name of [
    'x',
    'y',
    'z',
    'opacity',
    'scale_0',
    'scale_1',
    'scale_2',
    'rot_0',
    'rot_1',
    'rot_2',
    'rot_3',
    'f_dc_0',
    'f_dc_1',
    'f_dc_2',
  ])
    if (!properties.has(name)) throw new Error(`aosrig-splat: missing PLY ${name}`);
  const shCount = [...properties.keys()].filter((n) => n.startsWith('f_rest_')).length;
  if (![0, 9, 24, 45].includes(shCount)) throw new Error('aosrig-splat: unsupported SH degree');
  for (let k = 0; k < shCount; k++)
    if (!properties.has(`f_rest_${String(k)}`))
      throw new Error('aosrig-splat: noncontiguous SH coefficients');
  return {
    count,
    stride: properties.size * 4,
    properties,
    data: new DataView(bytes.buffer, bytes.byteOffset + end, bytes.length - end),
    shCount,
  };
}

function packageUv(
  descriptor: AosrigSplatDescriptor,
  bytes: Uint8Array | undefined,
): AosrigPackageUv {
  const binding = bytes ? { uvAttachment: bytes } : {};
  const info = descriptor.faceDecoder;
  if (!info) return binding;
  if (!bytes)
    return { faceDecoderRefused: { info, reason: 'UV attachment bytes are unavailable' } };
  const decoder = readFaceDecoder(bytes, info, descriptor.uvAttachment?.src, descriptor.splatCount);
  if (typeof decoder === 'string') {
    console.warn(`aosrig-splat: the package's decoder is not used: ${decoder}`);
    return { ...binding, faceDecoderRefused: { info, reason: decoder } };
  }
  return { ...binding, faceDecoder: decoder };
}

/** DEC1 in the package (character.json `faceDecoder`; the companion's engine_dec1.py). */
export interface FaceDecoderInfo {
  schema?: string;
  key?: string;
  /** the UV attachment's file, which holds the block */
  src: string;
  /** the block's byte offset in that file, and its decoder rows */
  at: number;
  rows: number;
  /** the decoder's fingerprint (the build's) */
  decoder?: string;
  cage: { src: string; sha256: string; bytes?: number };
  remap: { src: string; sha256: string; bytes?: number };
  basis: { src: string; sha256: string; bytes?: number };
  layout?: string;
  [extra: string]: unknown;
}

/**
 * DEC1's rows and block from the UV attachment's bytes (the studio's texelDecoder.ts layout: b"DEC1", u32 n, ..., 44
 * bytes of header, then u32 rows[n]).
 *
 * @param bytes The UV attachment's file as the package carries it.
 * @param info character.json's `faceDecoder`.
 * @param uvSrc The UV attachment's own file name (the block must be in it).
 * @param splats The binding's rows (the package's `splatCount`): each decoder row must be one of them, and named once.
 * @returns The rows and the block (from its magic to the end of the file), or why not.
 */
export function readFaceDecoder(
  bytes: Uint8Array,
  info: FaceDecoderInfo,
  uvSrc: string | undefined,
  splats?: number,
): { info: FaceDecoderInfo; rows: Uint32Array; block: Uint8Array } | string {
  if (info.src !== uvSrc) return `its block is in ${info.src}, not in the UV attachment's file`;
  const at = info.at,
    n = info.rows;
  if (at + 44 + n * 4 > bytes.byteLength) return 'its block is past the end of the file';
  const magic = String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  const view = new DataView(bytes.buffer, bytes.byteOffset + at, 44);
  if (magic !== 'DEC1' || view.getUint32(4, true) !== n)
    return `no DEC1 block of ${String(n)} rows at ${String(at)}`;
  const rows = new Uint32Array(n);
  const src = new DataView(bytes.buffer, bytes.byteOffset + at + 44, n * 4);
  for (let k = 0; k < n; k++) rows[k] = src.getUint32(k * 4, true);
  const problem = splats === undefined ? null : faceDecoderRowsProblem(rows, splats);
  if (problem) return problem;
  return { info, rows, block: bytes.subarray(at) };
}

/**
 * Why DEC1's rows cannot go on a binding of `count` rows, or null when they can: every row is one of the binding's, and
 * none is named twice (a second would silently take the first one's place).
 *
 * @param rows The decoder's rows (splat rows, its own order).
 * @param count The binding's rows.
 * @returns The first problem, or null.
 */
export function faceDecoderRowsProblem(rows: Uint32Array, count: number): string | null {
  const seen = new Uint8Array(count);
  for (let k = 0; k < rows.length; k++) {
    const r = rows[k];
    if (r >= count)
      return `decoder row ${String(k)} (${String(r)}) is beyond the binding's ${String(count)} rows`;
    if (seen[r]) return `decoder row ${String(k)} names row ${String(r)} again`;
    seen[r] = 1;
  }
  return null;
}

/** DEC1's rows do not fit the binding (out of range, or one named twice): the attachment can go on without them. */
export class FaceDecoderRowsError extends Error {
  override name = 'FaceDecoderRowsError';
}

/**
 * The files a cloth manifest (`cloth/cloth.json`, the packer's engine_cloth.py) names: the body, every piece's
 * garment, anchors, rows and binding, the fill's two, the hidden rows. A manifest that does not parse names none.
 *
 * @param manifest The manifest's bytes.
 * @returns The file names, relative to `cloth/`.
 */
export function clothFileNames(manifest: Uint8Array): string[] {
  let doc: Record<string, unknown>;
  try {
    doc = JSON.parse(new TextDecoder().decode(manifest)) as Record<string, unknown>;
  } catch {
    return [];
  }
  const names: string[] = [];
  const add = (v: unknown): void => {
    if (typeof v === 'string' && v.length > 0 && !v.includes('/')) names.push(v);
  };
  add(doc.body);
  const pieces = Array.isArray(doc.pieces) ? (doc.pieces as Record<string, unknown>[]) : [];
  for (const p of pieces) {
    add(p.garment);
    add(p.anchors);
    add(p.ply);
    add(p.bind);
  }
  const fill = doc.fill as Record<string, unknown> | null | undefined;
  if (fill && typeof fill === 'object') {
    add(fill.ply);
    add(fill.bind);
  }
  const hidden = doc.hidden as Record<string, unknown> | undefined;
  if (hidden && typeof hidden === 'object') add(hidden.file);
  return names;
}
