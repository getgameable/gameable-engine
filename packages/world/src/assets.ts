/**
 * A world package's files as engine assets.
 *
 * Game code never sees a path: every file a game might name (a thing's mesh,
 * its sounds, the place's points) gets an asset id made from the world's id,
 * the thing's id and the file's part, joined with dots, for example
 * `forgotten-attic.steamer-trunk.mesh`. The loader adds these to the engine's
 * asset registry when it loads the world, so `assetId('forgotten-attic.steamer-trunk.impact-1')`
 * resolves in game code like any id of the manifest. Pure: tested in node.
 */
import type { WorldRecord } from './format.js';
import { piecesOf } from './pieces.js';

/** One file of a world package as a manifest entry. */
export interface WorldAsset {
  /** The asset id game code names it by. */
  readonly id: string;
  /** What the engine loads it as. */
  readonly type: 'splat' | 'gltf' | 'audio';
  /** The file's path inside the world's folder. */
  readonly src: string;
  /** `world`, and `world.<world id>`. */
  readonly tags: readonly string[];
  /** Exact digest of the full imported SOG archive. */
  readonly sha256?: string;
  /**
   * The place's light probe grid, a path inside the world's folder: on the place's points only,
   * for the splat module to read beside them (an `assets.json` splat entry's `lightProbes`).
   */
  readonly lightProbes?: string;
}

/** The engine's own rule for an asset id. */
const ASSET_ID = /^[a-z0-9][a-z0-9._-]*$/;
const MAX_ID = 64;
/** Where the numbers that shorten a place's long asset id start: past any thing's. */
const PLACE_SHORT = 900_000;

/**
 * The asset id of one file of a world: the world's id, whose it is and which
 * part, joined with dots.
 *
 * The engine's ids are lower-case letters, digits, dots, dashes and
 * underscores, 64 at most, so a slash never appears; an id that would run
 * over is shortened to the world's id, `t<index>` and the part.
 *
 * @param world The world's id.
 * @param owner A thing's id, `place`, `backdrop`, `places.<place id>`, or `sounds`.
 * @param part Which file: `mesh`, `mesh-lite`, `splat`, `splat-lite`, `hull`, `collision`, `impact-1`, `room-1` ...
 * @param index The thing's place in the list, used only to shorten a long id.
 * @returns The id.
 *
 * @example
 * ```ts
 * import { worldAssetId } from 'gameable/world';
 *
 * console.log(worldAssetId('forgotten-attic', 'steamer-trunk', 'mesh')); // 'forgotten-attic.steamer-trunk.mesh'
 * ```
 */
export function worldAssetId(world: string, owner: string, part: string, index = 0): string {
  const id = `${world}.${owner}.${part}`;
  if (id.length <= MAX_ID && ASSET_ID.test(id)) return id;
  return `${world.slice(0, 40)}.t${String(index)}.${part}`;
}

/**
 * Every file of a world a game might name, as manifest entries.
 *
 * The place's panorama, its pictures and a height map are not here: nothing in
 * game code names them, and the loader fetches them itself.
 *
 * @param record The world's record.
 * @returns The entries, each `src` a path inside the world's folder.
 *
 * @example
 * ```ts
 * import { readWorld, worldAssets } from 'gameable/world';
 *
 * const entries = worldAssets(readWorld(json));
 * console.log(entries.map((entry) => entry.id)); // ['forgotten-attic.place.splat', ...]
 * ```
 */
export function worldAssets(record: WorldRecord): WorldAsset[] {
  const out: WorldAsset[] = [];
  const tags = ['world', `world.${record.id}`];
  const add = (
    owner: string,
    part: string,
    type: WorldAsset['type'],
    src: string | null,
    index = 0,
    lightProbes: string | null = null,
    sha256?: string,
  ): void => {
    if (src !== null)
      out.push({
        id: worldAssetId(record.id, owner, part, index),
        type,
        src,
        tags,
        ...(sha256 === undefined ? {} : { sha256 }),
        ...(lightProbes === null ? {} : { lightProbes }),
      });
  };
  const { place } = record;
  // The full file and the lighter copy are the same place: one grid serves both.
  const probes = place.forms.splat?.lightProbes ?? null;
  add(
    'place',
    'splat',
    'splat',
    place.forms.splat?.file ?? null,
    0,
    probes,
    place.forms.splat?.sha256,
  );
  add('place', 'splat-lite', 'splat', place.forms.splat?.lite ?? null, 0, probes);
  add('place', 'mesh', 'gltf', place.forms.mesh?.file ?? null);
  add('place', 'mesh-lite', 'gltf', place.forms.mesh?.lite ?? null);
  if (place.collision.shape === 'mesh') add('place', 'collision', 'gltf', place.collision.file);
  // A world made of several places: its backdrop, and each place as `places.<place id>`.
  add('backdrop', 'splat', 'splat', record.backdrop?.forms.splat.file ?? null);
  add('backdrop', 'splat-lite', 'splat', record.backdrop?.forms.splat.lite ?? null);
  record.places.forEach((layer, index) => {
    // A long id is shortened by a number no thing has.
    const short = PLACE_SHORT + index;
    add(`places.${layer.id}`, 'splat', 'splat', layer.forms.splat.file, short);
    add(`places.${layer.id}`, 'splat-lite', 'splat', layer.forms.splat.lite, short);
  });
  record.things.forEach((thing, index) => {
    add(thing.id, 'mesh', 'gltf', thing.forms.mesh?.file ?? null, index);
    add(thing.id, 'mesh-lite', 'gltf', thing.forms.mesh?.lite ?? null, index);
    add(thing.id, 'splat', 'splat', thing.forms.splat?.file ?? null, index);
    add(thing.id, 'splat-lite', 'splat', thing.forms.splat?.lite ?? null, index);
    add(thing.id, 'hull', 'gltf', thing.body.hull, index);
    add(thing.id, 'hulls', 'gltf', thing.body.hulls, index);
    // The root part's own shape: a vehicle's body is that, clear of the ground its wheels roll on.
    const root = thing.parts.find((part) => part.parent === null);
    add(thing.id, 'root-hull', 'gltf', root?.hull ?? null, index);
    thing.impact.forEach((sound, i) => {
      add(thing.id, `impact-${String(i + 1)}`, 'audio', sound, index);
    });
  });
  // Each piece of a thing in pieces: its own shape and its own sounds, named `<thing>.<piece>`.
  for (const piece of piecesOf(record)) {
    const part = record.things[piece.thing].parts[piece.part];
    add(piece.id, 'hull', 'gltf', part.hull, piece.index);
    add(piece.id, 'hulls', 'gltf', part.hulls, piece.index);
    part.impact.forEach((sound, i) => {
      add(piece.id, `impact-${String(i + 1)}`, 'audio', sound, piece.index);
    });
  }
  record.room.forEach((sound, i) => {
    add('sounds', `room-${String(i + 1)}`, 'audio', sound);
  });
  return out;
}
