/**
 * A streaming place's index: `lod-meta.json` (SuperSplat's streaming bundle, written by
 * `splat-transform`) read into flat arrays.
 *
 * The bundle is an octree whose leaves each hold one contiguous slice of one SOG file per level of
 * detail (level 0 the finest). Files are chunks of about half a million gaussians; a coarser level's
 * files cover more ground, and files of different levels do not nest. A leaf shows exactly one of
 * its slices at a time.
 */

/** One leaf's slice at one level, as `lod-meta.json` writes it. */
interface LodSliceJson {
  readonly file: number;
  readonly offset?: number;
  readonly count?: number;
}

/** An octree node of `lod-meta.json`: inner nodes have children, leaves have lods. */
interface LodNodeJson {
  readonly bound?: { readonly min: readonly number[]; readonly max: readonly number[] };
  readonly children?: readonly LodNodeJson[];
  readonly lods?: Readonly<Record<string, LodSliceJson>>;
}

/** `lod-meta.json`. */
export interface LodMetaJson {
  /** Format version (1). */
  readonly version?: number;
  /** Gaussians across every level. */
  readonly count?: number;
  /** Gaussians per level. */
  readonly counts?: readonly number[];
  /** Levels of detail. */
  readonly lodLevels: number;
  /** Each file's `meta.json`, relative to the bundle. */
  readonly filenames: readonly string[];
  /** The octree. */
  readonly tree: LodNodeJson;
}

/** A streaming place's index. */
export interface PlaceIndex {
  /** Levels of detail; 0 is the finest. */
  readonly levels: number;
  /** Each file: its `meta.json` URL (resolved), its level, and the gaussians the leaves take from it. */
  readonly files: readonly {
    readonly metaUrl: string;
    readonly name: string;
    readonly level: number;
    readonly count: number;
  }[];
  /** Leaves in the octree. */
  readonly leafCount: number;
  /** Per leaf: min x, y, z, max x, y, z (the place's own space). */
  readonly bounds: Float32Array;
  /** Per leaf and level (`leaf * levels + level`): file index, or -1 when the leaf has none there. */
  readonly sliceFile: Int32Array;
  /** Per leaf and level: first gaussian in the file. */
  readonly sliceOffset: Int32Array;
  /** Per leaf and level: gaussians (0 when none). */
  readonly sliceCount: Int32Array;
  /** Gaussians per level, summed over the leaves. */
  readonly levelCounts: readonly number[];
  /** The leaves' union box. */
  readonly box: { readonly min: readonly number[]; readonly max: readonly number[] };
}

/**
 * Read `lod-meta.json` into a {@link PlaceIndex}.
 *
 * @param json The parsed file.
 * @param baseUrl Where it came from: file names resolve against it.
 * @returns The index.
 * @throws {Error} When the file is not a streaming bundle's index.
 */
export function readPlaceIndex(json: LodMetaJson, baseUrl: string): PlaceIndex {
  const levels = json.lodLevels;
  const filenames: readonly string[] = json.filenames;
  if (!Number.isInteger(levels) || levels < 1 || !(filenames instanceof Array)) {
    throw new Error('@gameable/splat: lod-meta.json has no lodLevels or no filenames');
  }
  const leaves: LodNodeJson[] = [];
  const stack: LodNodeJson[] = [json.tree];
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    if (node.lods !== undefined) leaves.push(node);
    else if (node.children !== undefined) {
      for (let i = node.children.length - 1; i >= 0; i -= 1) stack.push(node.children[i]);
    }
  }
  const leafCount = leaves.length;
  const bounds = new Float32Array(leafCount * 6);
  const sliceFile = new Int32Array(leafCount * levels).fill(-1);
  const sliceOffset = new Int32Array(leafCount * levels);
  const sliceCount = new Int32Array(leafCount * levels);
  const fileCount = new Array<number>(filenames.length).fill(0);
  const fileLevel = new Array<number>(filenames.length).fill(-1);
  const levelCounts = new Array<number>(levels).fill(0);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];

  leaves.forEach((leaf, n) => {
    const bound = leaf.bound;
    for (let a = 0; a < 3; a += 1) {
      const lo = bound?.min[a] ?? 0;
      const hi = bound?.max[a] ?? 0;
      bounds[n * 6 + a] = lo;
      bounds[n * 6 + 3 + a] = hi;
      min[a] = Math.min(min[a] ?? lo, lo);
      max[a] = Math.max(max[a] ?? hi, hi);
    }
    for (let level = 0; level < levels; level += 1) {
      const slice = leaf.lods?.[String(level)];
      const count = slice?.count ?? 0;
      if (slice === undefined || count <= 0) continue;
      if (slice.file < 0 || slice.file >= filenames.length) {
        throw new Error(
          `@gameable/splat: lod-meta.json names file ${String(slice.file)}, which is not listed`,
        );
      }
      const k = n * levels + level;
      sliceFile[k] = slice.file;
      sliceOffset[k] = slice.offset ?? 0;
      sliceCount[k] = count;
      fileCount[slice.file] = (fileCount[slice.file] ?? 0) + count;
      fileLevel[slice.file] = level;
      levelCounts[level] = (levelCounts[level] ?? 0) + count;
    }
  });

  const files = filenames.map((name, i) => ({
    metaUrl: new URL(name, baseUrl).href,
    name,
    level: fileLevel[i] ?? -1,
    count: fileCount[i] ?? 0,
  }));
  return {
    levels,
    files,
    leafCount,
    bounds,
    sliceFile,
    sliceOffset,
    sliceCount,
    levelCounts,
    box: { min, max },
  };
}
