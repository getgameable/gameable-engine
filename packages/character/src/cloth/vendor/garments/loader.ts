/**
 * Reads assets/index.json and the exported garment JSONs (docs/asset-contract.md).
 *
 * Everything here is defensive: the exporters in tools/ run alongside this app, so the
 * manifest may be missing, half-written, or describe files that are not there yet. A
 * missing asset is never an error — the app falls back to the placeholder body and the
 * procedural garments and says so in the banner.
 */

import type { ClothGeometry } from '../sim/types';
import { buildClothGeometry, triangulateQuads } from './mesh';
import { materialText } from './material';

/** One garment of index.json. A registered one (tools/register_garment.py) also names its gaussians. */
export interface GarmentEntry {
  name: string;
  file: string;
  /** `garments/<name>.gaussians.bin`: the registered splat anchored to this garment (GGAN0001). */
  gaussians?: string;
  /** Made by registration on a character's splat: already in the body's frame, never Y-shifted. */
  registered?: boolean;
  /**
   * false: the garment is already fitted to THIS body (it was registered on it), so the relative fit
   * must not rescale it. Absent or true: the app's Auto fit applies as for any authored garment.
   */
  autoFit?: boolean;
  /** The character this garment was registered on (index.local.json): it is offered only on that body. */
  character?: string;
  /** The registration template ('tshirt', 'shorts', ...): which layer it is in an outfit. */
  template?: string;
  /** `gaussians`: built from the character's own clothing gaussians (tools/build_garment.py), no template;
   * `parametric`: tools/garment_param.py; `pattern`: a GarmentCode sewing pattern draped on the body
   * (tools/garment_pattern.py). All three are at rest on their character as written. */
  builtFrom?: string;
  kind?: string;
  /** `<name>.sh.bin` (GGSH0001): the gaussians' SH bands, drawn view-dependently by capturedSplats.ts. */
  sh?: string;
  /** Stage 2 (tools/garment_fit.py): the pattern fitted to the splat and draped with the magnet; carries a `shape` map. */
  fitted?: boolean;
  /** The SIMPLICITY RULE (tools/garment_pattern.py): one piece of geometry per garment that moves on its own; the details
   * sewn to it (collar, waistband, placket, cuffs, pockets) are folded into its outline, their look carried by the gaussians. */
  sewn?: boolean;
  pieces?: string[];
  foldedIn?: { detail: string; reason: string }[];
  /** The UV-baked clothing gaussians (tools/garment_bake.py): one flat gaussian per covered texel of the garment's UV
   * atlas ON the cloth, colour baked from renders of the capture; GGAN0001 + a DC-only GGSH0001. The page's
   * "Clothing gaussians" switch draws them instead of the captured ones. */
  baked?: { gaussians: string; sh: string; count?: number; texelMm?: number };
  /** The UV-REFIT set (tools/garment_refit.py): the baked texel gaussians optimised against renders of the original at
   * rest (colour with degree-3 harmonics, opacity 0.9-1, in-plane shape, a height within +-3 mm; the thin axis stays the
   * cloth normal); GGAN0001 + a 48-coefficient GGSH0001. "Clothing gaussians: UV refit". */
  refit?: { gaussians: string; sh: string; count?: number; texelMm?: number };
  /** RULE 3, layers stack inside-out (tools/garment_layers.py, written by garment_uv_pipeline.py install): 0 = the garment
   * nearest the body; each garment is kept outside the one directly under it. Absent: a lower garment 0, the rest 1. */
  layer?: number;
}

/** A studio character exported by tools/export_character.py (listed in the uncommitted index.local.json). */
export interface CharacterEntry {
  name: string;
  id?: string;
  /** Its own fitted body mesh with its clips baked (characters/<id>/body.glb). */
  body: string;
  bodyMeta?: string;
  /** The rest of its splat (GBND0001), skinned on the CPU with the body's bones. */
  bodySplat?: string;
  bodySplatCount?: number;
  /** With `bodySh` (GGSH0001) the body splat is drawn at full fidelity on the GPU (capturedSplats.ts). */
  bodySh?: string;
  /** The body splat cleaned with the installed garments (tools/body_clean.py): `splat` / `sh` hold every body gaussian
   * in order, the ones hidden under the clothes and the garment details at opacity 0 (hidden, not deleted; `count` drawn,
   * `hidden`); the details ride their garment as `details` (GGAN0001 + GGSH0001 per garment, drawn in every clothing
   * mode); a collar out of the face pack (NECK) rides the body's bones as `boneSplat` / `boneSh` (GBND0001 + GGSH0001),
   * drawn with its garment. "Clean body splat" switches between it and bodySplat. */
  bodyClean?: { splat: string; sh: string; count?: number; hidden?: number;
    details?: { garment: string; gaussians?: string; sh?: string; count?: number; boneSplat?: string; boneSh?: string; boneCount?: number }[] };
  /** The whole capture as it was (GBND0001 + GGSH0001), for the "Show original splat" A/B. */
  original?: string;
  originalSh?: string;
  originalCount?: number;
  /** The body infill (tools/body_infill.py): one flat gaussian per body texel the capture did not see (under the clothes),
   * GBND0001 + a DC-only GGSH0001 riding the bones like the body splat, 1.5 mm inside the captured body surface. */
  bodyInfill?: string;
  bodyInfillSh?: string;
  bodyInfillCount?: number;
}

export interface AssetIndex {
  body?: string;
  bodyMeta?: string;
  colliders?: string;
  garments?: GarmentEntry[];
  characters?: CharacterEntry[];
}

/** The body meta the exporter writes next to the GLB; only the clip flags are used. */
export interface BodyMeta {
  clips?: Record<string, { loop?: boolean; speed?: number }>;
}

export const ASSET_ROOT = 'assets/';

/**
 * The OBJ garments stood on a body whose feet were at y = 0.1159 m and were exported
 * unshifted, so they hang that much too high on ours. One constant, exposed as a
 * slider in the panel because the right value depends on the garment.
 */
export const DEFAULT_GARMENT_Y_SHIFT = -0.116;

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/**
 * index.json (committed) merged with index.local.json when it exists: studio characters (a person's likeness) and
 * the garments registered on them are never committed, so their entries live in the local file only. Garments are
 * merged by `file` and characters by `name` (the local entry wins); any other key of the local file overrides.
 */
export async function loadAssetIndex(): Promise<AssetIndex> {
  const base = (await fetchJson<AssetIndex>(`${ASSET_ROOT}index.json`)) ?? {};
  const local = await fetchJson<AssetIndex>(`${ASSET_ROOT}index.local.json`);
  return local ? mergeIndex(base, local) : base;
}

export function mergeIndex(base: AssetIndex, local: AssetIndex): AssetIndex {
  const out: AssetIndex = { ...base, ...local };
  const garments = new Map<string, GarmentEntry>();
  for (const g of [...(base.garments ?? []), ...(local.garments ?? [])]) garments.set(g.file, g);
  out.garments = [...garments.values()];
  const chars = new Map<string, CharacterEntry>();
  for (const c of [...(base.characters ?? []), ...(local.characters ?? [])]) chars.set(c.name, c);
  out.characters = [...chars.values()];
  return out;
}

export async function loadBodyMeta(file: string): Promise<BodyMeta | null> {
  return fetchJson<BodyMeta>(`${ASSET_ROOT}${file}`);
}

/** Numbers as either a flat array or an array of tuples (both shapes have appeared). */
function flatten(src: unknown, stride: number): Float64Array | null {
  if (!Array.isArray(src) || src.length === 0) return null;
  if (typeof src[0] === 'number') {
    const a = src as number[];
    return a.length % stride === 0 ? Float64Array.from(a) : null;
  }
  if (Array.isArray(src[0])) {
    const rows = src as number[][];
    const out = new Float64Array(rows.length * stride);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row.length < stride) return null;
      for (let k = 0; k < stride; k++) out[i * stride + k] = row[k];
    }
    return out;
  }
  return null;
}

/** `[i, j, value, ...]` -> index pairs plus their rest values. */
function splitTriples(src: unknown): { pairs: Uint32Array; rest: Float32Array } | null {
  const flat = flatten(src, 3);
  if (!flat) return null;
  const n = flat.length / 3;
  const pairs = new Uint32Array(n * 2);
  const rest = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pairs[i * 2] = flat[i * 3];
    pairs[i * 2 + 1] = flat[i * 3 + 1];
    rest[i] = flat[i * 3 + 2];
  }
  return { pairs, rest };
}

export interface LoadedGarment {
  name: string;
  geometry: ClothGeometry;
  /** Pins declared by the exporter (usually empty; the app pins by proximity instead). */
  pins: number[];
  /** A built garment's vertices with no gaussian near them (the shorts' hidden half, armpits). */
  guessed: Uint32Array;
  /** A built garment's boundary loops: the openings. */
  loops: { name?: string; count: number; lengthM: number; yMin: number; yMax: number; vertices: number[] }[];
  /** A fitted garment's shape-memory map (stage 2): per vertex the max distance (m) from its skinned rest position and the spring weight 0..1. */
  /** `bind` 'smooth': each particle's target follows a blend of its nearby skin vertices' bones (Garment.setShapeMemory). */
  shape: { maxDist: Float32Array; spring: Float32Array; region: string[]; bind?: string } | null;
  /** The generator's garment type (`garmentType`, else `kind`: 'jumpsuit', 'pants', ...), '' when the file has none. */
  garmentType: string;
  /** What the file says the garment is made of / looks like (garments/material.ts materialText): its type, pieces, folded-in details. */
  materialText: string;
  /** The file's own `material` field (a class name when the build declares one), else undefined. */
  material?: string;
  /** THE TUCK (garment_param.py): the top is tucked into the lower garment under it; its hem band is held (garments/skinHold.ts). */
  tucked: boolean;
  /** A COVERED INNER LAYER STAYS SKINNED (garment_snap.py held_under_one_piece): the vertices a one-piece over this
   * garment covers (its bib, back panel, straps), held to the skin (main.ts holdMapOf); empty when the file has none. */
  held: number[];
  /** A SKIN-TIGHT garment (tools/library_fit.py: the outfit's tight fit, on the body everywhere): skinned, not simulated
   * (Garment.bindSkinned). */
  skinned: boolean;
}

/**
 * Parse one garment file. The exporter already measured `restEdges` and `bendPairs` on
 * the welded rest shape, so we use them as given and only rebuild the lists when a file
 * predates that part of the contract.
 */
export async function loadGarment(name: string, file: string, yShift: number): Promise<LoadedGarment> {
  const res = await fetch(`${ASSET_ROOT}${file}`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  const j = (await res.json()) as Record<string, unknown>;

  const verts = flatten(j.vertices ?? j.positions, 3);
  if (!verts) throw new Error(`${file}: no usable 'vertices'`);
  const positions = Float32Array.from(verts);
  const vertexCount = positions.length / 3;
  if (yShift !== 0) for (let i = 1; i < positions.length; i += 3) positions[i] += yShift;

  const tri = flatten(j.triangles ?? j.faces, 3);
  const quadSrc = flatten(j.quads, 4);
  const quads = quadSrc ? Uint32Array.from(quadSrc) : undefined;
  let indices: Uint32Array;
  if (tri) indices = Uint32Array.from(tri);
  else if (quads) indices = triangulateQuads(quads);
  else throw new Error(`${file}: no 'triangles' or 'quads'`);

  // `uvVertex` is the per-vertex majority vote the exporter writes for indexed
  // geometry; `uv` is per triangle corner and only used if the former is absent.
  const uvs = new Float32Array(vertexCount * 2);
  const uvVertex = flatten(j.uvVertex, 2);
  const uvCorner = flatten(j.uv ?? j.uvs, 2);
  if (uvVertex && uvVertex.length >= vertexCount * 2) {
    for (let i = 0; i < vertexCount * 2; i++) uvs[i] = uvVertex[i];
  } else if (uvCorner && uvCorner.length >= indices.length * 2) {
    for (let c = 0; c < indices.length; c++) {
      const v = indices[c];
      uvs[v * 2] = uvCorner[c * 2];
      uvs[v * 2 + 1] = uvCorner[c * 2 + 1];
    }
  } else {
    // No UVs: a planar projection so the gaussian pattern still reads.
    for (let i = 0; i < vertexCount; i++) {
      uvs[i * 2] = positions[i * 3] * 2 + 0.5;
      uvs[i * 2 + 1] = positions[i * 3 + 1] * 2;
    }
  }

  const edges = splitTriples(j.restEdges);
  const bends = splitTriples(j.bendPairs);
  let geometry: ClothGeometry;
  if (edges && bends) {
    geometry = {
      positions, indices, uvs,
      edges: edges.pairs, edgeRest: edges.rest,
      bendPairs: bends.pairs, bendRest: bends.rest,
    };
  } else {
    geometry = buildClothGeometry(positions, indices, uvs);
  }

  const pins = Array.isArray(j.pins) ? (j.pins as number[]).filter((v) => Number.isInteger(v)) : [];
  const guessed = Uint32Array.from(Array.isArray(j.guessed) ? (j.guessed as number[]) : []);
  const loops = Array.isArray(j.boundaryLoops) ? (j.boundaryLoops as LoadedGarment['loops']) : [];
  let shape: LoadedGarment['shape'] = null;
  const sh = j.shape as { maxDist?: number[]; spring?: number[]; region?: string[]; bind?: string } | undefined;
  if (sh && Array.isArray(sh.maxDist) && Array.isArray(sh.spring) && sh.maxDist.length === vertexCount && sh.spring.length === vertexCount) {
    shape = { maxDist: Float32Array.from(sh.maxDist), spring: Float32Array.from(sh.spring), region: Array.isArray(sh.region) ? sh.region : [],
      ...(typeof sh.bind === 'string' ? { bind: sh.bind } : {}) };
  }
  const garmentType = typeof j.garmentType === 'string' ? j.garmentType : typeof j.kind === 'string' ? j.kind : '';
  const held = Array.isArray(j.held) ? (j.held as number[]).filter((v) => Number.isInteger(v) && v >= 0 && v < vertexCount) : [];
  return { name, geometry, pins, guessed, loops, shape, garmentType, materialText: materialText(j), ...(typeof j.material === 'string' ? { material: j.material } : {}), tucked: !!j.tucked, held, skinned: j.skinned === true };
}
