/**
 * `?place=<lod-meta.json or .ssog>`: a streaming place, and SuperSplat's own walk through it.
 *
 * | Query | What it does |
 * | --- | --- |
 * | `?place=<url>` | The bundle's `lod-meta.json` (files fetched as needed) or a `.ssog` / `.zip` (fetched whole) |
 * | `?budget=<n>` | Gaussians shown at most (default: 6 M on a desktop, 1.5 M on a phone) |
 * | `?sh=<0-3>` | Spherical-harmonics bands drawn (default 3) |
 * | `?walk=delft` | SuperSplat's camera walk down the Delft street (80 s, its ten keys, Catmull-Rom between them) |
 * | `?walkAt=<s>` | Stand still at that second of the walk |
 * | `?walkStart=first` | Start the walk when the first picture is complete (default: at once) |
 *
 * Publishes `window.__AOS_PLACE__`: the place's numbers, and a timeline of one row a second (frame
 * time median and 95th percentile, gaussians drawn, files held, graphics memory) for the measuring
 * script.
 */
import { loadSplatPlace, type SplatPlace } from 'gameable/splat';
import { Vector3, type PerspectiveCamera, type WebGPURenderer } from 'three/webgpu';

/** SuperSplat's walk down the Delft street: keys at 6 frames a second, positions and targets (its world frame). */
const DELFT_WALK = {
  seconds: 80,
  frames: [0, 60, 140, 200, 220, 240, 300, 360, 420, 460],
  fps: 6,
  fov: 85,
  positions: [
    2.375, 0.732, 55.288, 1.391, 0.732, 17.734, -1.272, -0.368, -23.117, -1.309, -1.465, -50.412,
    -1.884, -1.465, -58.11, -4.403, -1.465, -53.941, 0.291, -1.465, -17.712, -1.063, 0.367, 1.568,
    3.1, 0.367, 45.122, 0.419, 1.285, 57.024,
  ],
  targets: [
    2.306, 0.745, 53.809, 1.284, 0.537, 16.271, -0.153, -0.285, -24.082, -1.946, -1.491, -51.748,
    -2.624, -1.398, -56.83, -4.172, -1.36, -52.483, -0.774, -1.576, -16.69, -0.275, 0.535, 2.809,
    1.787, 0.442, 45.8, -0.001, 1.259, 55.605,
  ],
};

/** One row of the timeline: a second of the walk. */
export interface PlaceRow {
  /** Seconds since the place was asked for. */
  t: number;
  /** Seconds into the walk (null before it starts). */
  walk: number | null;
  frames: number;
  frameMsMedian: number;
  frameMsP95: number;
  shown: number;
  perLevel: number[];
  filesHeld: number;
  heldMb: number;
  gpuMb: number;
  storageMb: number;
  queued: number;
  /** The page's own heap (not the decode workers'), where the browser says it. */
  heapMb: number | null;
  /** The drawing buffer, in pixels. */
  pixels: string;
}

/** What the page publishes. */
export interface PlacePublished {
  url: string;
  budget: number;
  capacity: number;
  /** Milliseconds from navigation to the place's index being read. */
  indexMs: number;
  /** Milliseconds from navigation to the coarsest level all on screen. */
  firstPictureMs: number | null;
  stats: Record<string, unknown>;
  timeline: PlaceRow[];
  walkSeconds: number | null;
  done: boolean;
  /** Every frame of the walk: [seconds into the walk, milliseconds the frame took], published when it is done. */
  frames?: number[];
}

declare global {
  interface Window {
    /** The place's numbers, refreshed every second. */
    __AOS_PLACE__?: PlacePublished;
    /** Seconds into the walk, every frame. */
    __AOS_PLACE_WALK__?: number | null;
  }
}

/**
 * Catmull-Rom between keys `i` and `i + 1` of a flat xyz list.
 *
 * @param list Positions, three numbers a key.
 * @param i The segment.
 * @param t 0 to 1 along it.
 * @param out Written.
 * @returns `out`.
 */
function catmullRom(list: readonly number[], i: number, t: number, out: Vector3): Vector3 {
  const keys = list.length / 3;
  const at = (k: number, a: number): number =>
    list[Math.max(0, Math.min(keys - 1, k)) * 3 + a] ?? 0;
  const t2 = t * t;
  const t3 = t2 * t;
  const v = [0, 1, 2].map((a) => {
    const p0 = at(i - 1, a);
    const p1 = at(i, a);
    const p2 = at(i + 1, a);
    const p3 = at(i + 2, a);
    return (
      0.5 *
      (2 * p1 +
        (-p0 + p2) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
    );
  });
  return out.set(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
}

const _position = new Vector3();
const _target = new Vector3();

/**
 * Put the camera where SuperSplat's walk is at `seconds`.
 *
 * @param camera The camera.
 * @param seconds Into the walk (clamped to its length).
 * @returns Nothing.
 */
function placeOnWalk(camera: PerspectiveCamera, seconds: number): void {
  const frame = Math.max(0, Math.min(DELFT_WALK.seconds, seconds)) * DELFT_WALK.fps;
  const keys = DELFT_WALK.frames;
  let i = 0;
  while (i < keys.length - 2 && frame > (keys[i + 1] ?? 0)) i += 1;
  const from = keys[i] ?? 0;
  const to = keys[i + 1] ?? from + 1;
  const t = Math.max(0, Math.min(1, (frame - from) / Math.max(1e-6, to - from)));
  catmullRom(DELFT_WALK.positions, i, t, _position);
  catmullRom(DELFT_WALK.targets, i, t, _target);
  camera.position.copy(_position);
  camera.lookAt(_target);
}

/**
 * The page's JavaScript heap, where the browser reports it (Chromium's `performance.memory`).
 *
 * @returns Megabytes, or null.
 */
function heapMb(): number | null {
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  return memory === undefined ? null : Math.round(memory.usedJSHeapSize / 1e6);
}

/**
 * Nearest-rank percentile of a sorted copy.
 *
 * @param values Sample.
 * @param p 0 to 1.
 * @returns The value.
 */
function quantile(values: number[], p: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? Number.NaN;
}

/**
 * Load the place, put it in the scene, and return the per-frame camera and bookkeeping.
 *
 * @param renderer The engine's renderer.
 * @param scene Where it goes.
 * @param scene.add Adds the place's object.
 * @param camera The engine's camera.
 * @param query The page's query.
 * @returns The place, a per-frame update and the lines for the stats overlay.
 */
export async function startPlace(
  renderer: WebGPURenderer,
  scene: { add(object: import('three/webgpu').Object3D): unknown },
  camera: PerspectiveCamera,
  query: URLSearchParams,
): Promise<{ place: SplatPlace; update: () => void; lines: () => string[] }> {
  const url = query.get('place') ?? '';
  const budget = query.has('budget') ? Number(query.get('budget')) : undefined;
  const uploadPerSecond = query.has('rate') ? Number(query.get('rate')) : undefined;
  const sh = query.has('sh') ? Number(query.get('sh')) : undefined;
  const place = await loadSplatPlace(renderer, url, {
    budget,
    shDegree: sh,
    uploadPerSecond,
    projectedDraw: query.get('projected') !== '0',
    minContribution: query.has('minc') ? Number(query.get('minc')) : undefined,
    log: query.get('log') === '1' ? (m) => console.log(`GAMEABLE_PLACE ${m}`) : undefined,
  });
  const indexMs = performance.now();
  if (query.get('up') === '-y') place.object3D.rotation.z = Math.PI;
  scene.add(place.object3D);

  const walking = query.get('walk') === 'delft';
  const walkAt = query.has('walkAt') ? Number(query.get('walkAt')) : null;
  const waitForFirst = query.get('walkStart') === 'first';
  if (walking || walkAt !== null) {
    camera.fov = DELFT_WALK.fov;
    camera.near = 0.05;
    camera.far = 2000;
    camera.updateProjectionMatrix();
    placeOnWalk(camera, walkAt ?? 0);
  }

  // the walk runs on the wall clock, as SuperSplat's animation does (the engine's step is clamped)
  let walkStartedAt: number | null = walking && !waitForFirst ? performance.now() : null;
  let walkClock: number | null = walkStartedAt === null ? null : 0;
  void place.firstPicture.then(() => {
    if (walking && walkStartedAt === null) {
      walkStartedAt = performance.now();
      walkClock = 0;
    }
  });

  const published: PlacePublished = {
    url,
    budget: place.stats.budget,
    capacity: place.stats.capacity,
    indexMs,
    firstPictureMs: null,
    stats: {},
    timeline: [],
    walkSeconds: null,
    done: false,
  };
  window.__AOS_PLACE__ = published;
  const started = performance.now();
  let secondFrames: number[] = [];
  const walkFrames: number[] = [];
  let lastFrame = performance.now();
  let nextRow = 1;

  const update = (): void => {
    const now = performance.now();
    secondFrames.push(now - lastFrame);
    if (walkClock !== null && !published.done)
      walkFrames.push(
        Math.round(walkClock * 1000) / 1000,
        Math.round((now - lastFrame) * 1000) / 1000,
      );
    lastFrame = now;
    if (walkAt !== null) placeOnWalk(camera, walkAt);
    else if (walkStartedAt !== null) {
      walkClock = (now - walkStartedAt) / 1000;
      placeOnWalk(camera, walkClock);
      if (walkClock >= DELFT_WALK.seconds && !published.done) {
        published.done = true;
        published.frames = walkFrames;
      }
    }
    window.__AOS_PLACE_WALK__ = walkClock;
    const t = (now - started) / 1000;
    if (t >= nextRow) {
      nextRow += 1;
      const s = place.stats;
      const memory = renderer.info.memory as { storageAttributesSize?: number };
      published.timeline.push({
        t: Math.round(t * 10) / 10,
        walk: walkClock === null ? null : Math.round(walkClock * 10) / 10,
        frames: secondFrames.length,
        frameMsMedian: Math.round(quantile(secondFrames, 0.5) * 100) / 100,
        frameMsP95: Math.round(quantile(secondFrames, 0.95) * 100) / 100,
        shown: s.shown,
        perLevel: [...s.perLevel],
        filesHeld: s.filesHeld,
        heldMb: Math.round(s.heldBytes / 1e5) / 10,
        gpuMb: Math.round(s.gpuBytes / 1e5) / 10,
        storageMb: Math.round((memory.storageAttributesSize ?? 0) / 1e5) / 10,
        queued: s.queued,
        heapMb: heapMb(),
        pixels: `${String(renderer.domElement.width)} x ${String(renderer.domElement.height)}`,
      });
      secondFrames = [];
      published.firstPictureMs = s.firstPictureMs;
      published.walkSeconds = walkClock;
      published.stats = {
        ...s,
        perLevel: [...s.perLevel],
        leavesPerLevel: [...s.leavesPerLevel],
        storageBytes: memory.storageAttributesSize ?? 0,
      };
    }
  };

  const lines = (): string[] => {
    const s = place.stats;
    return [
      `place       ${url.split('/').slice(-2).join('/')}`,
      `shown       ${s.shown.toLocaleString()} of ${s.budget.toLocaleString()}`,
      `per level   ${s.perLevel.map((n) => (n / 1e6).toFixed(2)).join(' ')} M`,
      `files held  ${String(s.filesHeld)} (${(s.heldBytes / 1e6).toFixed(0)} MB), loading ${String(s.filesLoading)}`,
      `loads       ${String(s.loads)}, dropped ${String(s.unloads)}`,
      `gpu         ${(s.gpuBytes / 1e6).toFixed(0)} MB`,
      `walk        ${walkClock === null ? '--' : walkClock.toFixed(1)} s`,
    ];
  };

  return { place, update, lines };
}
