/**
 * A streaming place: SuperSplat's tiled bundle (`lod-meta.json` and SOG files, or a `.ssog` zip of
 * them) drawn as one splat whose pieces come and go with the camera.
 *
 * - **One splat, one sort.** Every piece shown lives in a slot range of one dynamic
 *   `AnimatedGaussianSplat` (fork edits 1, 26 to 29), so the whole place sorts back to front as one
 *   and no two pieces interleave wrongly at their seams. Its capacity is the budget plus headroom;
 *   free slots are colour 0, which the fork does not draw (edit 31).
 * - **A level per leaf.** The octree's leaves each show exactly one of their levels: the one the
 *   budget gives them by distance (`select.ts`, PlayCanvas's distance mode). The first picture comes
 *   from the coarsest level only, as SuperSplat's does; the full range opens once it is complete.
 * - **Files load and unload.** A file is fetched and decoded (in workers, `sog/worker.ts`) only
 *   while some leaf needs a slice of it that is not on screen yet; once its slices are uploaded
 *   the file is dropped after a cooldown. What stays is what is drawn: the slices in the splat.
 * - **No long frames.** Decoding happens in workers; the main thread uploads at most
 *   `uploadPerFrame` gaussians a frame, the nearer pieces first.
 */
import { gameUrl } from '@gameable/assets';
import { Matrix4, Vector3, type Camera, type Object3D, type WebGPURenderer } from 'three/webgpu';

import { AnimatedSplat } from '../AnimatedSplat.js';
import { getGPUDevice } from '../backendBuffers.js';
import type { SlotRange } from '../slots.js';
import { initCountingSortPatch } from '../sortPatch.js';
import type { SogMeta } from '../sog/decode.js';
import { parseSogMeta, sogFiles } from '../sog/parse.js';
import { SogWorkerPool, type SogExpanded } from '../sog/worker.js';
import { readZip } from '../sog/zip.js';
import { readPlaceIndex, type LodMetaJson, type PlaceIndex } from './placeIndex.js';
import { StagingUploader } from './staging.js';
import {
  buildLodTable,
  chooseLevels,
  createLodHeap,
  fovScaleOf,
  leafCoverage,
  type LodHeap,
  type LodTable,
} from './select.js';

/** The budget on a desktop, in gaussians shown. */
export const DESKTOP_PLACE_BUDGET = 6_000_000;
/** The budget on a phone or tablet. */
export const PHONE_PLACE_BUDGET = 1_500_000;

/** Options for {@link loadSplatPlace}. */
export interface SplatPlaceOptions {
  /**
   * Gaussians shown at most. Defaults to {@link DESKTOP_PLACE_BUDGET}, or {@link PHONE_PLACE_BUDGET}
   * on a phone or tablet (a touch device whose user agent says so).
   */
  readonly budget?: number;
  /** Capacity above the budget, as a fraction of it, for pieces in transition. Defaults to 0.15. */
  readonly headroom?: number;
  /** Highest spherical-harmonics band drawn, 0 to 3. Defaults to 3. */
  readonly shDegree?: number;
  /** A leaf straight behind the camera counts this many times as far. Defaults to 5 (SuperSplat's). */
  readonly behindPenalty?: number;
  /** Re-choose the levels when the camera has moved this far (world units). Defaults to 1. */
  readonly lodUpdateDistance?: number;
  /** ...or turned this far (degrees). Defaults to 90 (SuperSplat's). */
  readonly lodUpdateAngle?: number;
  /** Gaussians uploaded per frame at most (one piece always goes, however big). Defaults to 300,000. */
  readonly uploadPerFrame?: number;
  /**
   * Gaussians uploaded per second at most, after the first picture (about 104 bytes each with three bands). The
   * browser copies every upload into the graphics process; past what it can carry, a frame waits for it (measured
   * on a desktop with the frame rate uncapped: 300,000 a frame stalled frames for up to 1.1 s). Defaults to 2,000,000.
   */
  readonly uploadPerSecond?: number;
  /**
   * A file no piece needs is dropped after this cooldown (ms) once the files held pass `holdBytes`. Defaults to 3000.
   */
  readonly cooldownMs?: number;
  /**
   * Decoded files the workers may keep (bytes of texels and tables), so a piece the camera comes back to need not be
   * fetched again. Past it, files no piece needs go, the longest unneeded first. Defaults to 512 MB on a desktop,
   * 128 MB on a phone.
   */
  readonly holdBytes?: number;
  /** Files fetched and decoded at once. Defaults to 4. */
  readonly concurrentLoads?: number;
  /** Decode workers. Defaults to half the processors, 2 to 6. */
  readonly workers?: number;
  /** The first picture from the coarsest level only, then the full range (SuperSplat's way). Defaults to true. */
  readonly coarsestFirst?: boolean;
  /** Depth (world units) below which the sort's bins stay nearly even (fork edit 33). Defaults to 1. */
  readonly sortNearScale?: number;
  /** How far from the camera the sort orders finely (world units); beyond, one bin. Defaults to 200. */
  readonly sortRadius?: number;
  /** What the colour bytes mean. Defaults to `'srgb'` (a SOG's colours are its photographs'). */
  readonly colorSpace?: 'linear' | 'srgb';
  /** Replaces `globalThis.fetch`. */
  readonly fetch?: typeof globalThis.fetch;
  /**
   * Project each gaussian once a frame in a compute pass and draw from that (fork edit 36), instead of
   * working out each corner of its square in the vertex stage. Defaults to true.
   */
  readonly projectedDraw?: boolean;
  /**
   * With the projected draw, a point adding less than this many pixels' worth of full coverage (opacity x 2 pi x
   * its footprint) is not drawn: PlayCanvas's `minContribution`, 1 in SuperSplat's viewer. Defaults to 0 (every
   * point): at 1 the street drew 25 % faster standing still, but the room seen close lost its faint points (the rug's
   * soft weave turned speckled; 10 % of the pixels moved by more than 16 grey levels).
   */
  readonly minContribution?: number;
  /** Told what the place does (loads, drops, first picture), for a debug overlay or the console. */
  readonly log?: (message: string) => void;
}

/** What a place is doing, updated every frame (read it, do not keep it). */
export interface SplatPlaceStats {
  /** Gaussians drawn now. */
  shown: number;
  /** Gaussians the chosen levels add up to. */
  wanted: number;
  /** The budget. */
  budget: number;
  /** Gaussians the splat can hold. */
  capacity: number;
  /** Gaussians drawn per level (0 the finest). */
  readonly perLevel: number[];
  /** Leaves showing each level. */
  readonly leavesPerLevel: number[];
  /** Leaves showing nothing yet. */
  leavesEmpty: number;
  /** Files decoded and held in the workers now. */
  filesHeld: number;
  /** Their bytes (texels and tables). */
  heldBytes: number;
  /** Files being fetched and decoded. */
  filesLoading: number;
  /** Files ever loaded, and ever dropped. */
  loads: number;
  unloads: number;
  /** Bytes fetched so far. */
  fetchedBytes: number;
  /** Pieces decoded and waiting for their upload. */
  queued: number;
  /** Gaussians uploaded in the last frame. */
  uploadedLastFrame: number;
  /** Graphics memory of the splat's buffers (bytes): gaussians, bands, colour pass, sort. */
  gpuBytes: number;
  /** Page memory freed from three's copies of those buffers. */
  releasedCpuBytes: number;
  /** When (ms on the page's clock) the coarsest level was all on screen. */
  firstPictureMs: number | null;
  /** When the place was asked for. */
  startedMs: number;
  /** Level choices made so far. */
  lodUpdates: number;
  /** The longest a frame's place work took (ms). */
  slowestTickMs: number;
}

/** A file's state: not loaded, loading, decoded and held in a worker, failed. */
const FILE_IDLE = 0;
const FILE_LOADING = 1;
const FILE_HELD = 2;
const FILE_FAILED = 3;

/** A decoded piece waiting for its upload. */
interface Upload {
  readonly leaf: number;
  readonly level: number;
  readonly data: SogExpanded;
  readonly start: number;
  readonly count: number;
  readonly priority: number;
  readonly shrink: boolean;
}

/** Where a place's files come from. */
interface PlaceSource {
  /** A file's meta. */
  meta(file: number): Promise<SogMeta>;
  /** Where its images are: URLs, or bytes (copies the worker may keep). */
  images(
    file: number,
    meta: SogMeta,
    shDegree: number,
  ): {
    urls?: Record<string, string>;
    files?: Record<string, Uint8Array>;
  };
}

/**
 * Decode workers by default: half the logical processors, 2 to 6.
 *
 * @returns How many.
 */
function defaultWorkers(): number {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 4;
  return Math.min(6, Math.max(2, Math.floor((cores || 4) / 2)));
}

/**
 * Whether this looks like a phone or tablet.
 *
 * @returns True on a touch device whose user agent says mobile.
 */
function isPhoneLike(): boolean {
  if (typeof navigator === 'undefined') return false;
  return navigator.maxTouchPoints > 0 && /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

/** How far (world units) the camera moves before the view-dependent colour is worked out again: tan(10 degrees) x 1 m. */
const SH_UPDATE_DISTANCE = Math.tan((10 * Math.PI) / 180);

/** How far (world units) the camera moves before the place is sorted again (and its view test redone). */
const SORT_MOVE_DISTANCE = 0.25;
/** Decode requests a file may have waiting in its worker at once (the next starts as the last returns). */
const EXPANDS_IN_FLIGHT = 2;
/** Gaussians uploaded a frame before the first picture (the coarsest level, or a single SOG, goes up at once). */
const FIRST_PICTURE_PER_FRAME = 1 << 20;
/** Gaussians one decode request asks a worker for, at most (beyond its first piece). */
const EXPAND_BATCH = 1 << 20;
/** A single SOG (no levels) is cut into pieces of this many gaussians: what one frame uploads, and one sorts. */
const SINGLE_PIECE = 1 << 18;
/**
 * How far beyond the screen's edge (clip units, 1 = the edge) a gaussian's centre may be and still be drawn: about
 * five degrees of turn at a 85 degree view, more than the 1.8 degrees the sort waits for, and a quarter metre of walk.
 */
const SORT_CULL_MARGIN = 1.3;

const _inverse = new Matrix4();
const _camera = new Vector3();
const _forward = new Vector3();
const _sphere = new Vector3();

/** A streaming place in the scene. */
export class SplatPlace {
  /** The place's index (`lod-meta.json`). */
  readonly index: PlaceIndex;
  /** The splat every piece is drawn in. */
  readonly sink: AnimatedSplat;
  /** Live numbers. */
  readonly stats: SplatPlaceStats;

  readonly #source: PlaceSource;
  readonly #pool: SogWorkerPool;
  readonly #device: GPUDevice;
  readonly #levels: number;
  readonly #shDegree: number;
  readonly #opts: Required<
    Omit<
      SplatPlaceOptions,
      'fetch' | 'colorSpace' | 'workers' | 'log' | 'projectedDraw' | 'minContribution'
    >
  >;
  readonly #log: ((message: string) => void) | null;
  readonly #full: LodTable;
  readonly #coarse: LodTable;
  readonly #heap: LodHeap;
  readonly #coverage: Float32Array;
  readonly #want: Int16Array;
  readonly #shown: Int16Array;
  readonly #pending: Int16Array;
  readonly #slots: (SlotRange[] | null)[];
  readonly #fileState: Uint8Array;
  readonly #fileNeededAt: Float64Array;
  readonly #fileNeed: Float32Array;
  readonly #fileHeld: Float64Array;
  readonly #expanding: Uint8Array;
  readonly #metas = new Map<number, SogMeta>();
  #uploads: Upload[] = [];
  #budget: number;
  #needLod = true;
  #firstDone = false;
  #lastLodAt = new Vector3(Infinity, 0, 0);
  #lastLodForward = new Vector3(0, 0, 0);
  #lastSortAt = new Vector3(Infinity, 0, 0);
  readonly #staging: StagingUploader;
  readonly #bytesPerGaussian: number;
  #frame = -1;
  #ticks = 0;
  #allowance = 0;
  #lastUploadAt = performance.now();
  #releasing = true;
  #disposed = false;
  #onFirstPicture: (() => void) | null = null;
  readonly #firstPicture: Promise<void>;

  /**
   * Use {@link loadSplatPlace}.
   *
   * @param renderer An initialised `WebGPURenderer` on the WebGPU backend.
   * @param index The place's index.
   * @param source Where its files come from.
   * @param options Budget and the rest.
   * @param ready Workers already started and metas already fetched (by {@link loadSplatPlace}, so they get going
   *   while the index is read and before this constructor makes the splat's buffers).
   * @param ready.pool The decode workers.
   * @param ready.metas Files' metas by file index.
   */
  constructor(
    renderer: WebGPURenderer,
    index: PlaceIndex,
    source: PlaceSource,
    options: SplatPlaceOptions = {},
    ready: { pool?: SogWorkerPool; metas?: ReadonlyMap<number, SogMeta> } = {},
  ) {
    initCountingSortPatch();
    this.index = index;
    this.#source = source;
    this.#log = options.log ?? null;
    this.#levels = index.levels;
    this.#device = getGPUDevice(renderer);
    this.#budget = Math.max(
      1,
      Math.floor(options.budget ?? (isPhoneLike() ? PHONE_PLACE_BUDGET : DESKTOP_PLACE_BUDGET)),
    );
    this.#opts = {
      budget: this.#budget,
      headroom: options.headroom ?? 0.15,
      shDegree: options.shDegree ?? 3,
      behindPenalty: options.behindPenalty ?? 5,
      lodUpdateDistance: options.lodUpdateDistance ?? 1,
      lodUpdateAngle: options.lodUpdateAngle ?? 90,
      uploadPerFrame: options.uploadPerFrame ?? 300_000,
      uploadPerSecond: options.uploadPerSecond ?? 2_000_000,
      cooldownMs: options.cooldownMs ?? 3000,
      holdBytes: options.holdBytes ?? (isPhoneLike() ? 128e6 : 512e6),
      concurrentLoads: options.concurrentLoads ?? 4,
      coarsestFirst: options.coarsestFirst ?? true,
      sortNearScale: options.sortNearScale ?? 1,
      sortRadius: options.sortRadius ?? 200,
    };
    this.#shDegree = Math.max(0, Math.min(3, Math.floor(this.#opts.shDegree)));
    // Every buffer must fit one storage binding: the widest is band 3 (24 bytes a gaussian), else a vec4 (16).
    const widest = this.#shDegree >= 3 ? 24 : 16;
    const fits = Math.floor(this.#device.limits.maxStorageBufferBindingSize / widest);
    // a place with one level cannot go coarser: it holds all it has, whatever the budget
    // (and needs no room for pieces in transition: nothing changes once it is all on screen)
    const single = index.levels === 1;
    if (single) this.#budget = index.levelCounts[0] ?? 0;
    let capacity = single ? this.#budget : Math.ceil(this.#budget * (1 + this.#opts.headroom));
    if (capacity > fits) {
      capacity = fits;
      this.#budget = Math.floor(capacity / (1 + this.#opts.headroom));
      console.warn(
        `@gameable/splat: this device binds at most ${String(this.#device.limits.maxStorageBufferBindingSize)} ` +
          `bytes a buffer: the place's budget is ${String(this.#budget)} gaussians`,
      );
    }
    const box = index.box;
    const center: [number, number, number] = [
      ((box.min[0] ?? 0) + (box.max[0] ?? 0)) / 2,
      ((box.min[1] ?? 0) + (box.max[1] ?? 0)) / 2,
      ((box.min[2] ?? 0) + (box.max[2] ?? 0)) / 2,
    ];
    this.#pool = ready.pool ?? new SogWorkerPool(options.workers ?? defaultWorkers());
    if (ready.metas !== undefined)
      for (const [file, meta] of ready.metas) this.#metas.set(file, meta);

    const leaves = index.leafCount;
    this.#full = buildLodTable(index, 0, this.#levels - 1);
    this.#coarse = buildLodTable(index, this.#levels - 1, this.#levels - 1);
    this.#heap = createLodHeap(leaves);
    this.#coverage = new Float32Array(leaves);
    this.#want = new Int16Array(leaves).fill(-1);
    this.#shown = new Int16Array(leaves).fill(-1);
    this.#pending = new Int16Array(leaves).fill(-1);
    this.#slots = new Array<SlotRange[] | null>(leaves).fill(null);
    const files = index.files.length;
    this.#fileState = new Uint8Array(files);
    this.#fileNeededAt = new Float64Array(files);
    this.#fileNeed = new Float32Array(files);
    this.#fileHeld = new Float64Array(files);
    this.#expanding = new Uint8Array(files);
    let largest = 0;
    for (const count of index.sliceCount) largest = Math.max(largest, count);

    const shWords = [0, 3, 7, 13][this.#shDegree] ?? 0;
    this.#bytesPerGaussian = 16 * 3 + 4 + shWords * 4;
    // staging: room for a frame's allowance and the largest piece, in a few buffers
    const stagingBytes =
      Math.max(largest, this.#opts.uploadPerFrame, FIRST_PICTURE_PER_FRAME) *
      this.#bytesPerGaussian;
    this.#staging = new StagingUploader(this.#device, Math.ceil(stagingBytes / 2), 4);
    this.stats = {
      shown: 0,
      wanted: 0,
      budget: this.#budget,
      capacity,
      perLevel: new Array<number>(this.#levels).fill(0),
      leavesPerLevel: new Array<number>(this.#levels).fill(0),
      leavesEmpty: leaves,
      filesHeld: 0,
      heldBytes: 0,
      filesLoading: 0,
      loads: 0,
      unloads: 0,
      fetchedBytes: 0,
      queued: 0,
      uploadedLastFrame: 0,
      // centre, two covariance halves (vec4 each), colour; the bands; the colour pass's vec4; the sort's order and
      // bins; the projected squares (two vec4s, edit 36)
      gpuBytes:
        capacity *
        (16 * 3 +
          4 +
          shWords * 4 +
          (this.#shDegree > 0 ? 16 : 0) +
          8 +
          ((options.projectedDraw ?? true) ? 32 : 0)),
      releasedCpuBytes: 0,
      firstPictureMs: null,
      startedMs: performance.now(),
      lodUpdates: 0,
      slowestTickMs: 0,
    };
    this.#firstPicture = new Promise<void>((resolve) => {
      this.#onFirstPicture = resolve;
    });

    // The coarsest level is needed whatever the camera does: its files start loading now, while the
    // splat's buffers are made.
    if (this.#opts.coarsestFirst) {
      const now = performance.now();
      for (let file = 0; file < files; file += 1) {
        if (index.files[file]?.level === this.#levels - 1 && (index.files[file]?.count ?? 0) > 0) {
          this.#fileNeededAt[file] = now;
          // every leaf's coarsest piece in this file is asked for with the load: no second trip
          const leavesHere: number[] = [];
          let batch = 0;
          for (let leaf = 0; leaf < leaves && batch < EXPAND_BATCH; leaf += 1) {
            const lod = this.#coarse.startLod[leaf] ?? -1;
            if (lod >= 0 && index.sliceFile[leaf * this.#levels + lod] === file) {
              leavesHere.push(leaf);
              batch += index.sliceCount[leaf * this.#levels + lod] ?? 0;
            }
          }
          this.#load(file, leavesHere);
        }
      }
    }

    const making = performance.now();
    this.sink = new AnimatedSplat(renderer, {
      capacity,
      boundingSphere: { center, radius: this.#opts.sortRadius },
      colorSpace: options.colorSpace ?? 'srgb',
      shDegree: this.#shDegree,
    });
    this.#log?.(
      `splat of ${String(capacity)} gaussians made in ${(performance.now() - making).toFixed(0)} ms`,
    );
    this.sink.splat.name = 'SplatPlace';
    this.sink.splat.setSortDepthCurve(this.#opts.sortNearScale, SORT_CULL_MARGIN);
    // each gaussian projected once a frame in a compute pass, not once per corner (fork edit 36)
    if (options.projectedDraw ?? true) {
      this.sink.splat.useProjectedDraw(options.minContribution ?? 0);
    }
    // The draw count comes from the sort itself (fork edits 33 and 35): free slots and gaussians out of view go to
    // the last bin and are not drawn.

    // Every frame the splat is drawn: the camera it is drawn for chooses the pieces.
    const splat = this.sink.splat;
    const draw = splat.onBeforeRender.bind(splat);
    splat.onBeforeRender = (renderer2, scene, camera, geometry, material, group) => {
      this.#tick(renderer2 as unknown as WebGPURenderer, camera);
      draw(renderer2, scene, camera, geometry, material, group);
    };
  }

  /**
   * The scene object.
   *
   * @returns The splat; add it to the scene, move it, turn it.
   */
  get object3D(): Object3D {
    return this.sink.object3D;
  }

  /**
   * Resolves once the coarsest level of every leaf is on screen (the first picture).
   *
   * @returns The promise.
   */
  get firstPicture(): Promise<void> {
    return this.#firstPicture;
  }

  /**
   * Gaussians shown at most.
   *
   * @returns The budget.
   */
  get budget(): number {
    return this.#budget;
  }

  /**
   * Change the budget (capped by the capacity the place was made with).
   *
   * @param value Gaussians.
   */
  set budget(value: number) {
    this.#budget = Math.max(1, Math.min(Math.floor(value), this.stats.capacity));
    this.stats.budget = this.#budget;
    this.#needLod = true;
  }

  /**
   * One frame's work, for the camera the place is drawn with.
   *
   * @param renderer The renderer drawing.
   * @param camera The camera.
   * @returns Nothing.
   */
  #tick(renderer: WebGPURenderer, camera: Camera): void {
    if (this.#disposed) return;
    const frame = renderer.info.frame;
    if (frame === this.#frame) return;
    this.#frame = frame;
    const now = performance.now();
    if (this.#ticks < 3) this.#log?.(`frame ${String(this.#ticks)} at ${now.toFixed(0)} ms`);
    this.#ticks += 1;
    const object = this.sink.splat;
    object.updateWorldMatrix(true, false);
    _inverse.copy(object.matrixWorld).invert();
    _camera.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(_inverse);
    _forward.set(0, 0, -1).transformDirection(camera.matrixWorld).transformDirection(_inverse);
    const scale = object.matrixWorld.getMaxScaleOnAxis();

    // the view-dependent colour is worked out again after tan(10 degrees) of a metre's move (PlayCanvas's own rule
    // for the nearest pieces), not every frame of a walk (edit 32)
    object.sphericalHarmonicsUpdateDistance = SH_UPDATE_DISTANCE / Math.max(scale, 1e-9);

    // the sort's range starts at the camera (edit 33's bins are finest there)
    _sphere.copy(_camera);
    object.setBoundingSphere(_sphere, this.#opts.sortRadius / Math.max(scale, 1e-9));

    // choose the levels when the camera moved or turned enough, or something changed
    const moved = _camera.distanceTo(this.#lastLodAt) * scale;
    const turned =
      (Math.acos(Math.min(1, Math.max(-1, _forward.dot(this.#lastLodForward)))) * 180) / Math.PI;
    if (
      this.#needLod ||
      moved > this.#opts.lodUpdateDistance ||
      turned > this.#opts.lodUpdateAngle
    ) {
      this.#choose(camera, scale);
    }

    const chosen = performance.now();
    this.#scheduleFiles(now);
    const scheduled = performance.now();
    this.#upload(now);
    const uploaded = performance.now();
    this.#dropFiles(now);
    const took = performance.now() - now;
    if (took > this.stats.slowestTickMs) this.stats.slowestTickMs = took;
    if (took > 30) {
      this.#log?.(
        `slow frame work ${took.toFixed(0)} ms: levels ${(chosen - now).toFixed(0)}, files ` +
          `${(scheduled - chosen).toFixed(0)}, uploads ${(uploaded - scheduled).toFixed(0)} ` +
          `(${String(this.stats.uploadedLastFrame)} gaussians)`,
      );
    }

    // first picture: the coarsest level everywhere; then the full range opens
    if (!this.#firstDone && this.stats.leavesEmpty === this.#countWithoutStart()) {
      this.#firstDone = true;
      this.stats.firstPictureMs = now;
      this.#log?.(`first picture at ${now.toFixed(0)} ms: ${String(this.stats.shown)} gaussians`);
      this.#needLod = true;
      this.#onFirstPicture?.();
    }

    // a walk keeps the order (and what is in view: edit 35) honest as the camera moves
    if (_camera.distanceTo(this.#lastSortAt) * scale > SORT_MOVE_DISTANCE) {
      this.#lastSortAt.copy(_camera);
      object.markGaussiansChanged();
    }

    if (this.#releasing && frame > 2) {
      const released = this.sink.releaseCpuCopies();
      this.stats.releasedCpuBytes += released.bytes;
      if (released.waiting === 0) this.#releasing = false;
    }
  }

  /**
   * Leaves that have nothing in range at the start (never shown).
   *
   * @returns Their number.
   */
  #countWithoutStart(): number {
    let n = 0;
    const table = this.#opts.coarsestFirst ? this.#coarse : this.#full;
    for (const lod of table.startLod) if (lod < 0) n += 1;
    return n;
  }

  /**
   * Choose every leaf's level for this camera.
   *
   * @param camera The camera.
   * @param scale World units per place unit.
   * @returns Nothing.
   */
  #choose(camera: Camera, scale: number): void {
    this.#needLod = false;
    this.#lastLodAt.copy(_camera);
    this.#lastLodForward.copy(_forward);
    const perspective = camera as Camera & { fov?: number; aspect?: number };
    const fovScale =
      perspective.fov !== undefined ? fovScaleOf(perspective.fov, perspective.aspect ?? 1) : 1;
    leafCoverage(
      this.index,
      {
        x: _camera.x,
        y: _camera.y,
        z: _camera.z,
        fx: _forward.x,
        fy: _forward.y,
        fz: _forward.z,
        fovScale,
        behindPenalty: this.#opts.behindPenalty,
        scale,
      },
      this.#coverage,
    );
    const table = this.#opts.coarsestFirst && !this.#firstDone ? this.#coarse : this.#full;
    this.stats.wanted = chooseLevels(table, this.#coverage, this.#budget, this.#want, this.#heap);
    this.stats.lodUpdates += 1;
  }

  /**
   * Mark the files the chosen levels need, start their loads, ask the workers for the pieces.
   *
   * @param now The page's clock.
   * @returns Nothing.
   */
  #scheduleFiles(now: number): void {
    const levels = this.#levels;
    const need = this.#fileNeed;
    need.fill(0);
    for (let leaf = 0; leaf < this.index.leafCount; leaf += 1) {
      const want = this.#want[leaf] ?? -1;
      if (want < 0 || want === this.#shown[leaf] || want === this.#pending[leaf]) continue;
      const file = this.index.sliceFile[leaf * levels + want] ?? -1;
      if (file < 0) continue;
      need[file] = Math.max(need[file] ?? 0, (this.#coverage[leaf] ?? 0) + 1e-12);
      this.#fileNeededAt[file] = now;
    }
    // loads: the most needed first, a few at a time
    let loading = this.stats.filesLoading;
    while (loading < this.#opts.concurrentLoads) {
      let best = -1;
      for (let file = 0; file < need.length; file += 1) {
        if (
          (need[file] ?? 0) > 0 &&
          this.#fileState[file] === FILE_IDLE &&
          (best < 0 || (need[file] ?? 0) > (need[best] ?? 0))
        ) {
          best = file;
        }
      }
      if (best < 0) break;
      this.#load(best);
      loading += 1;
    }
    // pieces: one request per held file at a time, its needing leaves nearest first
    for (let file = 0; file < need.length; file += 1) {
      if (
        (need[file] ?? 0) > 0 &&
        this.#fileState[file] === FILE_HELD &&
        (this.#expanding[file] ?? 0) < EXPANDS_IN_FLIGHT
      ) {
        this.#expand(file);
      }
    }
  }

  /**
   * Fetch and decode one file in a worker.
   *
   * @param file The file.
   * @returns Nothing; the state changes when it is done.
   */
  #load(file: number, expandLeaves: readonly number[] = []): void {
    this.#fileState[file] = FILE_LOADING;
    const asked_ = this.#ask(expandLeaves, () => this.#coarse.startLod);
    this.stats.filesLoading += 1;
    const key = String(file);
    const asked = performance.now();
    this.#log?.(`load ${this.index.files[file]?.name ?? key} at ${asked.toFixed(0)} ms`);
    const run = async (): Promise<void> => {
      let meta = this.#metas.get(file);
      if (meta === undefined) {
        meta = await this.#source.meta(file);
        this.#metas.set(file, meta);
      }
      const loaded = await this.#pool.load(
        key,
        meta,
        this.#source.images(file, meta, this.#shDegree),
        this.#shDegree,
        asked_ === null ? undefined : { ranges: asked_.ranges, shDegree: this.#shDegree },
      );
      if (loaded.expanded !== undefined && asked_ !== null) {
        this.#queuePieces(asked_, loaded.expanded);
      }
      this.stats.fetchedBytes += loaded.bytes;
      this.#fileHeld[file] = loaded.heldBytes;
      this.stats.heldBytes += loaded.heldBytes;
      this.stats.filesHeld += 1;
      this.stats.loads += 1;
      this.#log?.(
        `held ${this.index.files[file]?.name ?? key}: ${String(loaded.count)} gaussians, ` +
          `${(loaded.bytes / 1e6).toFixed(1)} MB fetched, ${(performance.now() - asked).toFixed(0)} ms ` +
          `(workers ${loaded.ms.toFixed(0)} ms; images waited ${(loaded.imageWaitMs ?? []).join(', ')}, ` +
          `fetched ${(loaded.imageFetchMs ?? []).join(', ')}, decoded ${(loaded.imageMs ?? []).join(', ')} ms)`,
      );
    };
    run().then(
      () => {
        this.stats.filesLoading -= 1;
        if (this.#disposed) return;
        this.#fileState[file] = FILE_HELD;
      },
      (error: unknown) => {
        this.stats.filesLoading -= 1;
        if (asked_ !== null) for (const leaf of asked_.leaves) this.#pending[leaf] = -1;
        if (this.#disposed) return;
        this.#fileState[file] = FILE_FAILED;
        console.warn(
          `@gameable/splat: place file ${this.index.files[file]?.name ?? String(file)} failed`,
          error,
        );
      },
    );
  }

  /**
   * Ask a file's worker for the pieces its needing leaves want, nearest first.
   *
   * @param file A held file.
   * @returns Nothing; the pieces queue for upload when they come back.
   */
  #expand(file: number): void {
    const levels = this.#levels;
    const leaves: number[] = [];
    for (let leaf = 0; leaf < this.index.leafCount; leaf += 1) {
      const want = this.#want[leaf] ?? -1;
      if (want < 0 || want === this.#shown[leaf] || want === this.#pending[leaf]) continue;
      if (this.index.sliceFile[leaf * levels + want] !== file) continue;
      leaves.push(leaf);
    }
    if (leaves.length === 0) return;
    leaves.sort((a, b) => (this.#coverage[b] ?? 0) - (this.#coverage[a] ?? 0));
    // one request at most about a million gaussians (about 100 MB back): the rest on the next frames
    let batch = 0;
    let keep = 0;
    while (keep < leaves.length && (keep === 0 || batch < EXPAND_BATCH)) {
      const leaf = leaves[keep] ?? 0;
      batch += this.index.sliceCount[leaf * levels + (this.#want[leaf] ?? 0)] ?? 0;
      keep += 1;
    }
    leaves.length = keep;
    const asked = this.#ask(leaves, () => this.#want);
    if (asked === null) return;
    this.#expanding[file] = (this.#expanding[file] ?? 0) + 1;
    const started = performance.now();
    this.#pool.expand(String(file), asked.ranges, this.#shDegree).then(
      (data) => {
        this.#expanding[file] = Math.max(0, (this.#expanding[file] ?? 0) - 1);
        if (this.#disposed) return;
        this.#log?.(
          `pieces of ${this.index.files[file]?.name ?? String(file)}: ${String(asked.leaves.length)} leaves, ` +
            `${String(data.count)} gaussians in ${(performance.now() - started).toFixed(0)} ms`,
        );
        this.#queuePieces(asked, data);
      },
      (error: unknown) => {
        this.#expanding[file] = Math.max(0, (this.#expanding[file] ?? 0) - 1);
        for (const leaf of asked.leaves) this.#pending[leaf] = -1;
        if (this.#disposed) return;
        // the worker dropped the file (or failed): load it again when it is needed
        this.#fileState[file] = FILE_IDLE;
        console.warn('@gameable/splat: a place piece failed to decode', error);
      },
    );
  }

  /**
   * The ranges of the pieces `leaves` want (at the level `levels()` gives each), marked pending.
   *
   * @param leaves The leaves.
   * @param levels Per leaf, the level asked for.
   * @returns The request, or null when there is nothing to ask.
   */
  #ask(
    leaves: readonly number[],
    levels: () => Int16Array,
  ): { leaves: readonly number[]; levels: Int16Array; ranges: Int32Array } | null {
    if (leaves.length === 0) return null;
    const per = levels();
    const ranges = new Int32Array(leaves.length * 2);
    const asked = new Int16Array(leaves.length);
    leaves.forEach((leaf, i) => {
      const level = per[leaf] ?? -1;
      const k = leaf * this.#levels + level;
      ranges[i * 2] = this.index.sliceOffset[k] ?? 0;
      ranges[i * 2 + 1] = this.index.sliceCount[k] ?? 0;
      asked[i] = level;
      this.#pending[leaf] = level;
    });
    return { leaves, levels: asked, ranges };
  }

  /**
   * Queue decoded pieces for upload, back to back in the order they were asked for.
   *
   * @param asked The request.
   * @param asked.leaves Its leaves.
   * @param asked.levels Their levels.
   * @param asked.ranges Their ranges (offset, count pairs).
   * @param data What the worker sent back.
   * @returns Nothing.
   */
  #queuePieces(
    asked: { leaves: readonly number[]; levels: Int16Array; ranges: Int32Array },
    data: SogExpanded,
  ): void {
    let start = 0;
    asked.leaves.forEach((leaf, i) => {
      const count = asked.ranges[i * 2 + 1] ?? 0;
      this.#uploads.push({
        leaf,
        level: asked.levels[i] ?? -1,
        data,
        start,
        count,
        priority: this.#coverage[leaf] ?? 0,
        shrink: this.#shownCount(leaf) > count,
      });
      start += count;
    });
    this.stats.queued = this.#uploads.length;
  }

  /**
   * Gaussians a leaf shows now.
   *
   * @param leaf The leaf.
   * @returns The count.
   */
  #shownCount(leaf: number): number {
    const shown = this.#shown[leaf] ?? -1;
    return shown < 0 ? 0 : (this.index.sliceCount[leaf * this.#levels + shown] ?? 0);
  }

  /**
   * Upload decoded pieces, shrinking ones and nearer ones first, up to the frame's allowance.
   *
   * @param now The page's clock (the allowance grows with time).
   * @returns Nothing.
   */
  #upload(now: number): void {
    this.stats.uploadedLastFrame = 0;
    // the allowance grows with time, up to one frame's worth; the first picture is not held back
    const seconds = Math.min(1, Math.max(0, (now - this.#lastUploadAt) / 1000));
    this.#lastUploadAt = now;
    this.#allowance = Math.min(
      this.#opts.uploadPerFrame,
      this.#allowance + seconds * this.#opts.uploadPerSecond,
    );
    if (this.#uploads.length === 0) return;
    if (!this.#firstDone) this.#allowance = FIRST_PICTURE_PER_FRAME;
    if (this.#allowance <= 0) return;
    this.#uploads.sort((a, b) =>
      a.shrink !== b.shrink ? (a.shrink ? -1 : 1) : b.priority - a.priority,
    );
    let changed = false;
    const kept: Upload[] = [];
    for (const item of this.#uploads) {
      if (this.#allowance <= 0) {
        kept.push(item);
        continue;
      }
      const result = this.#apply(item);
      if (result === 'later') kept.push(item);
      else if (result === 'done') {
        this.#allowance -= item.count;
        this.stats.uploadedLastFrame += item.count;
        changed = true;
      }
    }
    this.#uploads = kept;
    this.stats.queued = kept.length;
    this.#staging.flush();
    if (changed) this.sink.markGaussiansChanged();
  }

  /**
   * Put one piece on screen in place of what its leaf showed.
   *
   * @param item The piece.
   * @returns `'done'`, `'stale'` (the leaf wants something else now) or `'later'` (no room yet).
   */
  #apply(item: Upload): 'done' | 'stale' | 'later' {
    const { leaf, level } = item;
    if (this.#pending[leaf] === level) this.#pending[leaf] = -1;
    if (this.#want[leaf] !== level && (this.#shown[leaf] ?? -1) >= 0) return 'stale';
    if (this.#shown[leaf] === level) return 'stale';

    // room: the old slots are given back first (their colour is zeroed below, before the new data
    // lands, in queue order), so a piece may reuse its own leaf's slots
    const old = this.#slots[leaf] ?? null;
    const oldCount = this.#shownCount(leaf);
    if (
      this.sink.available + oldCount < item.count ||
      this.#staging.room < item.count * this.#bytesPerGaussian
    ) {
      if (this.#pending[leaf] < 0) this.#pending[leaf] = level;
      return 'later';
    }
    if (old !== null) for (const run of old) this.sink.free(run);
    const runs: SlotRange[] = [];
    let left = item.count;
    while (left > 0) {
      const n = Math.min(left, this.sink.largestFree);
      runs.push(this.sink.allocate(n));
      left -= n;
    }

    const staging = this.#staging;
    if (old !== null) {
      for (const run of old) staging.clear(this.sink.buffers.color, run.offset * 4, run.count * 4);
    }
    const data = item.data;
    const sh = this.sink.shBuffers;
    const bands = [data.sh1, data.sh2, data.sh3];
    const words = [3, 4, 6];
    let at = item.start;
    for (const run of runs) {
      const n = run.count;
      const o = run.offset;
      staging.write(this.sink.buffers.center, o * 16, data.center.subarray(at * 4, (at + n) * 4));
      staging.write(
        this.sink.buffers.covarianceA,
        o * 16,
        data.covA.subarray(at * 4, (at + n) * 4),
      );
      staging.write(
        this.sink.buffers.covarianceB,
        o * 16,
        data.covB.subarray(at * 4, (at + n) * 4),
      );
      staging.write(this.sink.buffers.color, o * 4, data.color.subarray(at, at + n));
      for (let band = 0; band < sh.length; band += 1) {
        const values = bands[band];
        const w = words[band] ?? 0;
        const target = sh[band];
        if (values === null) continue;
        staging.write(target, o * w * 4, values.subarray(at * w, (at + n) * w));
      }
      at += n;
    }

    // bookkeeping
    const before = this.#shown[leaf] ?? -1;
    if (before >= 0) {
      this.stats.perLevel[before] = (this.stats.perLevel[before] ?? 0) - this.#shownCount(leaf);
      this.stats.leavesPerLevel[before] = (this.stats.leavesPerLevel[before] ?? 0) - 1;
      this.stats.shown -= this.#shownCount(leaf);
    } else {
      this.stats.leavesEmpty -= 1;
    }
    this.#shown[leaf] = level;
    this.#slots[leaf] = runs;
    this.stats.perLevel[level] = (this.stats.perLevel[level] ?? 0) + item.count;
    this.stats.leavesPerLevel[level] = (this.stats.leavesPerLevel[level] ?? 0) + 1;
    this.stats.shown += item.count;
    return 'done';
  }

  /**
   * Drop files nobody has needed for the cooldown.
   *
   * @param now The page's clock.
   * @returns Nothing.
   */
  #dropFiles(now: number): void {
    // over the allowance, drop files no piece needs, the longest unneeded first, past their cooldown
    while (this.stats.heldBytes > this.#opts.holdBytes) {
      let oldest = -1;
      for (let file = 0; file < this.#fileState.length; file += 1) {
        if (this.#fileState[file] !== FILE_HELD || this.#expanding[file] !== 0) continue;
        if ((this.#fileNeed[file] ?? 0) > 0) continue;
        if (now - (this.#fileNeededAt[file] ?? 0) < this.#opts.cooldownMs) continue;
        if (oldest < 0 || (this.#fileNeededAt[file] ?? 0) < (this.#fileNeededAt[oldest] ?? 0))
          oldest = file;
      }
      if (oldest < 0) return;
      this.#fileState[oldest] = FILE_IDLE;
      this.stats.filesHeld -= 1;
      this.stats.heldBytes -= this.#fileHeld[oldest] ?? 0;
      this.#fileHeld[oldest] = 0;
      this.stats.unloads += 1;
      this.#log?.(
        `drop ${this.index.files[oldest]?.name ?? String(oldest)} at ${now.toFixed(0)} ms`,
      );
      void this.#pool.unload(String(oldest));
    }
  }

  /**
   * Remove from the scene, stop the workers, free the splat's buffers.
   *
   * @returns Nothing.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#pool.dispose();
    this.#staging.dispose();
    this.sink.dispose();
    this.#uploads = [];
  }
}

/**
 * A folder of files by URL: each file's `meta.json` and its images beside it.
 *
 * @param index The place.
 * @param doFetch The fetch.
 * @returns The source.
 */
function folderSource(index: PlaceIndex, doFetch: typeof globalThis.fetch): PlaceSource {
  return {
    async meta(file) {
      const entry = index.files[file] as PlaceIndex['files'][number] | undefined;
      if (entry === undefined) throw new Error(`no file ${String(file)}`);
      const url = entry.metaUrl;
      const response = await doFetch(url);
      if (!response.ok) throw new Error(`fetch ${url}: ${String(response.status)}`);
      return parseSogMeta(new Uint8Array(await response.arrayBuffer()));
    },
    images(file, meta, shDegree) {
      const base = index.files[file]?.metaUrl ?? '';
      const urls: Record<string, string> = {};
      for (const name of sogFiles(meta, shDegree).names) urls[name] = new URL(name, base).href;
      return { urls };
    },
  };
}

/**
 * A `.ssog` held whole in memory: `lod-meta.json` at its top, each file's folder inside.
 *
 * @param index The place.
 * @param entries The zip's files.
 * @returns The source.
 */
function zipSource(index: PlaceIndex, entries: Map<string, Uint8Array>): PlaceSource {
  const dir = (file: number): string => {
    const name = index.files[file]?.name ?? '';
    const slash = name.lastIndexOf('/');
    return slash < 0 ? '' : name.slice(0, slash + 1);
  };
  return {
    meta(file) {
      const bytes = entries.get(index.files[file]?.name ?? '');
      if (bytes === undefined)
        return Promise.reject(new Error(`the bundle has no ${index.files[file]?.name ?? ''}`));
      return Promise.resolve(parseSogMeta(bytes));
    },
    images(file, meta, shDegree) {
      const files: Record<string, Uint8Array> = {};
      for (const name of sogFiles(meta, shDegree).names) {
        const bytes = entries.get(dir(file) + name);
        // a copy: the worker keeps it, and the zip's buffer stays whole here
        if (bytes !== undefined) files[name] = bytes.slice();
      }
      return { files };
    },
  };
}

/**
 * A single SOG as a place of one level: its gaussians cut into pieces of {@link SINGLE_PIECE}, each
 * with the file's whole box (the pieces have no levels to choose; they only stream in, nearest first
 * by box, which is all of them, and are drawn after the view test like any place's).
 *
 * @param meta The SOG's meta.
 * @param metaUrl Its `meta.json` URL (or, in a zip, its entry name resolved against the zip's URL).
 * @param name Its entry name (`meta.json` or `folder/meta.json`).
 * @returns The index.
 */
export function singleSogIndex(meta: SogMeta, metaUrl: string, name: string): PlaceIndex {
  const count = meta.count;
  const leafCount = Math.max(1, Math.ceil(count / SINGLE_PIECE));
  const linear = (v: number): number => Math.sign(v) * (Math.exp(Math.abs(v)) - 1);
  const min = [0, 1, 2].map((a) => linear(meta.means.mins[a] ?? 0));
  const max = [0, 1, 2].map((a) => linear(meta.means.maxs[a] ?? 0));
  const bounds = new Float32Array(leafCount * 6);
  const sliceFile = new Int32Array(leafCount);
  const sliceOffset = new Int32Array(leafCount);
  const sliceCount = new Int32Array(leafCount);
  for (let leaf = 0; leaf < leafCount; leaf += 1) {
    bounds.set([...min, ...max], leaf * 6);
    sliceOffset[leaf] = leaf * SINGLE_PIECE;
    sliceCount[leaf] = Math.min(SINGLE_PIECE, count - leaf * SINGLE_PIECE);
  }
  return {
    levels: 1,
    files: [{ metaUrl, name, level: 0, count }],
    leafCount,
    bounds,
    sliceFile,
    sliceOffset,
    sliceCount,
    levelCounts: [count],
    box: { min, max },
  };
}

/**
 * Open a streaming place: SuperSplat's tiled bundle with levels of detail, by its `lod-meta.json`
 * URL (the files beside it are fetched as the camera needs them) or as a `.ssog` / `.zip` (fetched
 * whole, then decoded piece by piece).
 *
 * The returned place draws itself: add `place.object3D` to the scene and every frame it is drawn
 * it chooses each leaf's level for that camera, loads the files the chosen pieces need, uploads
 * them nearest first and drops files no piece needs after a cooldown. A SuperSplat scene's up is
 * -y: turn it (`object3D.rotation.z = Math.PI`) as SuperSplat's viewer does.
 *
 * @param renderer An initialised `WebGPURenderer` on the WebGPU backend.
 * A single SOG (a `.sog`, or a folder's `meta.json`) opens the same way, as a place of one level:
 * it streams in piece by piece and is drawn after the view test, but it has nothing coarser to
 * show, so it holds all its gaussians whatever the budget.
 *
 * @param url The bundle's `lod-meta.json`, or a `.ssog` / `.zip` of the bundle; or a single SOG.
 * @param options Budget (desktop 6 M, phone 1.5 M by default) and the rest.
 * @returns The place; its `firstPicture` resolves when the coarsest level is all on screen.
 */
export async function loadSplatPlace(
  renderer: WebGPURenderer,
  url: string,
  options: SplatPlaceOptions = {},
): Promise<SplatPlace> {
  url = gameUrl(url);
  const doFetch = options.fetch ?? globalThis.fetch;
  // the workers start (and compile) while the index is fetched
  const pool = new SogWorkerPool(options.workers ?? defaultWorkers());
  try {
    const response = await doFetch(url);
    if (!response.ok) {
      throw new Error(`@gameable/splat: fetch ${url} failed: ${String(response.status)}`);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    const base = new URL(url, typeof location !== 'undefined' ? location.href : 'http://localhost/')
      .href;
    let index: PlaceIndex;
    let source: PlaceSource;
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
      const entries = await readZip(bytes);
      const lodMeta = entries.get('lod-meta.json');
      const sogMetaName = entries.has('meta.json')
        ? 'meta.json'
        : [...entries.keys()].find((name) => /^[^/]+\/meta\.json$/.test(name));
      if (lodMeta !== undefined) {
        index = readPlaceIndex(JSON.parse(new TextDecoder().decode(lodMeta)) as LodMetaJson, base);
      } else if (sogMetaName !== undefined) {
        const meta = parseSogMeta(entries.get(sogMetaName) as Uint8Array);
        index = singleSogIndex(meta, new URL(sogMetaName, base).href, sogMetaName);
      } else {
        throw new Error('@gameable/splat: this zip holds neither lod-meta.json nor meta.json');
      }
      source = zipSource(index, entries);
    } else {
      const json = JSON.parse(new TextDecoder().decode(bytes)) as Partial<LodMetaJson> &
        Partial<SogMeta>;
      index =
        json.means !== undefined && json.lodLevels === undefined
          ? singleSogIndex(json as SogMeta, base, base)
          : readPlaceIndex(json as LodMetaJson, base);
      source = folderSource(index, doFetch);
    }
    // the coarsest level's metas now, so its images are asked for before the splat's buffers are made
    const metas = new Map<number, SogMeta>();
    if (options.coarsestFirst ?? true) {
      await Promise.all(
        index.files.map(async (file, i) => {
          if (file.level === index.levels - 1 && file.count > 0) metas.set(i, await source.meta(i));
        }),
      );
    }
    // the workers start with the page's thread: let them, before the place makes its buffers
    await Promise.race([pool.ready(), new Promise((resolve) => setTimeout(resolve, 2000))]);
    return new SplatPlace(renderer, index, source, options, { pool, metas });
  } catch (error) {
    pool.dispose();
    throw error;
  }
}
