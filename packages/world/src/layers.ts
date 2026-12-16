/**
 * A world made of several places, brought into the engine: its backdrop and its places as ONE
 * splat (`createJoinedSplat`), the nearest first, within a budget of points.
 *
 * The order and the budget are `places.ts` (pure); this file is the part that touches the
 * engine: it makes the one object, fetches each layer's file (in a worker), hands it to the
 * object, and keeps the list of what is waiting, on its way and in.
 */
import {
  createJoinedSplat,
  createSplatLayerLoader,
  type JoinedLayer,
  type JoinedSplat,
  type LoadedSplatLayer,
  type SplatService,
} from '@gameable/splat';
import type { Camera, Object3D, Scene, WebGPURenderer } from 'three/webgpu';

import type { WorldLayer, WorldPlaceLayer, WorldRecord } from './format.js';
import { layerMatrixOf } from './place.js';
import {
  DESK_PLACES_BUDGET,
  nextPlaceStep,
  PHONE_PLACES_BUDGET,
  rankPlacesAhead,
  ridePath,
  startPlace,
  worldSphere,
  type PlaceSlot,
} from './places.js';

/** One layer of a world made of several places, as it stands now. */
export interface WorldLayerState {
  /** The place's id; `backdrop` for the world's backdrop. */
  readonly id: string;
  /** What a person calls it. */
  readonly name: string;
  /** Not asked for yet (or let go), on its way, or drawn. */
  state: 'waiting' | 'loading' | 'in';
  /** Points of the copy taken: the record's count, then the file's own once it has arrived. */
  points: number;
  /** The file's size in bytes: the record's, then the real one. 0 when the record does not say. */
  bytes: number;
  /** Milliseconds from the load's start to its file being asked for, or null. */
  askedMs: number | null;
  /** Milliseconds from the load's start to all of it being drawn, or null. */
  inMs: number | null;
}

/** What the loader needs of the engine. */
export interface WorldLayersHost {
  readonly renderer: WebGPURenderer;
  readonly scene: Scene;
  readonly camera: Camera;
  /** The splat service, so the object receives shadows as any place does; null without it. */
  readonly splat: Pick<SplatService, 'adopt'> | null;
}

/** How a world's layers are loaded. */
export interface WorldLayersOptions {
  /** Take each layer's lighter copy when it has one. */
  readonly lite: boolean;
  /** Points held at once, the backdrop and the places together; the default by `lite`. */
  readonly budget?: number;
  /** Room for the loose things that come as points: points each. */
  readonly parts: readonly number[];
  /** What the colour bytes mean. */
  readonly colorSpace: 'srgb' | 'linear';
  /** Milliseconds since the load began. */
  readonly since: () => number;
  /** True once the load was replaced: nothing more is added. */
  readonly gone: () => boolean;
  /** Told when a layer is in, or let go: the layer, how many places are in, and how many there are. */
  readonly told: (layer: WorldLayerState, done: number, total: number) => void;
}

/** A world's layers in the engine. */
export interface WorldLayers {
  /** The one splat every layer is in. */
  readonly joined: JoinedSplat;
  /** The backdrop, or null for a world without one. */
  readonly backdrop: WorldLayerState | null;
  /** Every place, in the record's order. */
  readonly places: readonly WorldLayerState[];
  /** The points held at once at most. */
  readonly budget: number;
  /** Resolves when the backdrop and the place the rider starts in are drawn. */
  readonly first: Promise<void>;
  /**
   * Resolves when every place is in; or, with a budget too small for all of them, when every
   * place the budget has room for is in and nothing is on its way.
   */
  readonly all: Promise<void>;
  /**
   * The world is playable: from here on a layer arrives in smaller pieces a frame, and the
   * other places start coming.
   *
   * @returns Nothing.
   */
  played(): void;
  /**
   * One frame's work.
   *
   * @param camera The camera the frame is drawn with: where the rider is.
   * @returns Nothing.
   */
  update(camera: Camera): void;
  /**
   * Take everything out.
   *
   * @returns Nothing.
   */
  dispose(): void;
}

/** Points a layer is taken to hold when its record does not say: a full copy, a lighter one. */
const UNSAID_POINTS = 3_000_000;
const UNSAID_LITE_POINTS = 400_000;
/** Gaussians written a frame before the world is playable, and after. */
const PER_FRAME_FIRST = 1 << 19;
const PER_FRAME_PLAYING = 131_072;
/** Frames between two looks at where the rider is going and what should come or go. */
const LOOK_EVERY = 10;
/** How far ahead of the rider the choice looks, seconds: a place takes about one to arrive. */
const LOOK_AHEAD_SECONDS = 4;
/**
 * The rider's way reaches a place when it comes this near its ground, metres: where a rider
 * will be in four seconds is not known to the metre.
 */
const REACHES = 15;
/** A move faster than this, metres a second, is a cut of the view, not a ride. */
const FASTEST_RIDE = 80;

/**
 * Bring a world's backdrop and places into the engine as one splat.
 *
 * @param host The renderer, the scene, the camera and the splat service.
 * @param record The world's record (one with `places` or a `backdrop`).
 * @param base The address of the package's folder, with its trailing slash.
 * @param options The copies, the budget, the things' room, the progress.
 * @returns The layers: `first` resolves when the world can be shown.
 */
export function loadWorldLayers(
  host: WorldLayersHost,
  record: WorldRecord,
  base: string,
  options: WorldLayersOptions,
): WorldLayers {
  const { lite, since, gone } = options;
  /**
   * The copy of a layer this load takes.
   *
   * @param layer The layer.
   * @returns Its file, and the points and bytes the record says it has.
   */
  const copyOf = (layer: WorldLayer): { file: string; points: number; bytes: number } => {
    const { splat } = layer.forms;
    return lite && splat.lite !== null
      ? {
          file: splat.lite,
          points: splat.litePoints ?? UNSAID_LITE_POINTS,
          bytes: splat.liteBytes ?? 0,
        }
      : { file: splat.file, points: splat.points ?? UNSAID_POINTS, bytes: splat.bytes ?? 0 };
  };
  const stateOf = (id: string, name: string, layer: WorldLayer): WorldLayerState => {
    const copy = copyOf(layer);
    return {
      id,
      name,
      state: 'waiting',
      points: copy.points,
      bytes: copy.bytes,
      askedMs: null,
      inMs: null,
    };
  };
  const backdrop =
    record.backdrop === null ? null : stateOf('backdrop', 'Backdrop', record.backdrop);
  const places = record.places.map((place) => stateOf(place.id, place.name, place));
  const start = startPlace(record);

  // The backdrop and the place the rider starts in are held whatever the budget says: a
  // world is never shown without them.
  const asked = Math.max(
    1,
    Math.floor(options.budget ?? (lite ? PHONE_PLACES_BUDGET : DESK_PLACES_BUDGET)),
  );
  const everything = (backdrop?.points ?? 0) + places.reduce((sum, place) => sum + place.points, 0);
  const least = (backdrop?.points ?? 0) + (places[start]?.points ?? 0);
  if (asked < least) {
    console.warn(
      `world: the budget of ${String(asked)} points is less than the backdrop and the first ` +
        `place hold (${String(least)}); those are taken whole`,
    );
  }
  const joined = createJoinedSplat(host.renderer, host.scene, {
    // A little over what the record says, so a file a few points longer still fits.
    capacity: Math.min(everything, Math.max(asked, least)) + 4096,
    parts: options.parts,
    bounds: worldSphere(record),
    colorSpace: options.colorSpace,
    onObject: (object: Object3D) => host.splat?.adopt(object),
  });
  joined.uploadPerFrame = PER_FRAME_FIRST;
  const budget = joined.capacity;
  const loader = createSplatLayerLoader();
  const handles = new Map<WorldLayerState, JoinedLayer>();
  const failed = new Set<WorldLayerState>();
  const route = record.routes[0] ?? null;
  const [spawnX, , spawnZ] = record.place.spawn.position;
  let disposed = false;
  let playing = false;
  let frames = 0;
  let busy = false;
  let settled = false;
  let settle: () => void = () => undefined;
  const all = new Promise<void>((resolve) => {
    settle = resolve;
  });
  const done = (): number => places.filter((place) => place.state === 'in').length;
  const stopped = (): boolean => disposed || gone();

  /**
   * Fetch a layer's file, in the world's frame.
   *
   * @param state The layer's state.
   * @param layer The layer.
   * @returns Its gaussians.
   */
  const fetchLayer = (state: WorldLayerState, layer: WorldLayer): Promise<LoadedSplatLayer> => {
    state.state = 'loading';
    state.askedMs = since();
    return loader.load(base + copyOf(layer).file, layerMatrixOf(layer.fileTransform));
  };

  /**
   * Hand a layer's gaussians to the one object and wait until all of it is drawn.
   *
   * @param state The layer's state.
   * @param data Its gaussians.
   * @returns True when it is in.
   */
  const draw = async (state: WorldLayerState, data: LoadedSplatLayer): Promise<boolean> => {
    if (stopped()) return false;
    state.points = data.count;
    state.bytes = data.bytes;
    const layer = joined.add(data);
    if (layer === null) {
      console.warn(
        `world: "${state.id}" holds ${String(data.count)} points and there is room for ` +
          `${String(budget - joined.used)}; it waits`,
      );
      state.state = 'waiting';
      return false;
    }
    handles.set(state, layer);
    try {
      await layer.done;
    } catch {
      return false;
    }
    if (stopped()) return false;
    state.state = 'in';
    state.inMs = since();
    options.told(state, done(), places.length);
    return true;
  };

  // Both files are asked for at once; the backdrop is drawn first, then the place.
  const first = (async (): Promise<void> => {
    const backdropData =
      backdrop !== null && record.backdrop !== null ? fetchLayer(backdrop, record.backdrop) : null;
    const startState = places[start] as WorldLayerState | undefined;
    const startLayer = record.places[start] as WorldPlaceLayer | undefined;
    const startData =
      startState !== undefined && startLayer !== undefined
        ? fetchLayer(startState, startLayer)
        : null;
    // Its place among what has not arrived is not this load's failure to report twice.
    startData?.catch(() => undefined);
    // The card builds the object's programs off the frame, as `addBuilt` does for a place.
    const object = joined.incremental ? joined.object : null;
    let building: Promise<unknown> = Promise.resolve();
    if (object !== null) {
      object.visible = true;
      building = host.renderer.compileAsync(object, host.camera, host.scene).catch(() => undefined);
      object.visible = false;
    }
    if (backdrop !== null && backdropData !== null) await draw(backdrop, await backdropData);
    if (startState !== undefined && startData !== null) await draw(startState, await startData);
    await building;
    if (object !== null && !stopped()) object.visible = true;
  })();

  /** How the rider moves, metres a second, from where it was at the last look. */
  const speed = { x: 0, z: 0 };
  let last: { x: number; z: number; at: number } | null = null;
  /**
   * Work out how the rider moves from where it was at the last look (eased, so one odd frame
   * does not send the choice the wrong way; a cut of the view is no movement).
   *
   * @param camera The frame's camera.
   * @returns Nothing.
   */
  const track = (camera: Camera): void => {
    const { x, z } = rider(camera);
    const at = performance.now() / 1000;
    if (last !== null && at > last.at) {
      const vx = (x - last.x) / (at - last.at);
      const vz = (z - last.z) / (at - last.at);
      if (Math.hypot(vx, vz) > FASTEST_RIDE) {
        speed.x = 0;
        speed.z = 0;
      } else {
        speed.x += (vx - speed.x) * 0.5;
        speed.z += (vz - speed.z) * 0.5;
      }
    }
    last = { x, z, at };
  };
  /** Where the camera stood when the world became playable: until a game moves it, it says nothing. */
  let cameraWas: { x: number; z: number } | null = null;
  /**
   * Where the rider is: the camera, once the world is playable and a game has put the camera
   * somewhere; the start until then.
   *
   * @param camera The frame's camera.
   * @returns The point on the ground.
   */
  const rider = (camera: Camera): { x: number; z: number } => {
    const m = camera.matrixWorld.elements;
    if (cameraWas !== null && (m[12] !== cameraWas.x || m[14] !== cameraWas.z)) cameraWas = null;
    if (!playing || cameraWas !== null) return { x: spawnX, z: spawnZ };
    return { x: m[12], z: m[14] };
  };

  /**
   * Look at what should come or go now, and do the next step.
   *
   * @param camera The frame's camera.
   * @returns Nothing.
   */
  /** The place got ready ahead of its turn: its file fetched (or on its way), not yet given room. */
  let ahead: { index: number; data: LoadedSplatLayer | null } | null = null;

  const look = (camera: Camera): void => {
    if (stopped() || busy || !playing) return;
    const { x, z } = rider(camera);
    // Where the rider will be in a few seconds counts as much as where it is: the place ahead
    // is asked for before the rider is on it, and the one let go is the one behind.
    const path = ridePath(x, z, speed.x, speed.z, LOOK_AHEAD_SECONDS, record.routes);
    const distance = new Map<number, number>();
    for (const entry of rankPlacesAhead(record.places, path, route)) {
      distance.set(entry.index, entry.distance);
    }
    // A place whose file did not load is not asked for again: to the budget it is in, and
    // empty. One being got ready ahead holds no room yet: to the budget it still waits.
    const slots: PlaceSlot[] = places.map((place, index) =>
      failed.has(place)
        ? { points: 0, state: 'in', distance: 0, keep: true }
        : {
            points: place.points,
            state: place.state === 'in' ? 'in' : 'waiting',
            distance: distance.get(index) ?? Infinity,
          },
    );
    const held =
      (backdrop?.points ?? 0) +
      places.reduce((sum, place) => sum + (place.state === 'in' ? place.points : 0), 0);
    const room = budget - held;
    let step = nextPlaceStep(slots, room);
    // A file already fetched is not thrown away for a change of mind: if it fits, it comes.
    const ready = ahead;
    if (ready !== null && places[ready.index].points <= room) step = { load: ready.index };
    // Which place to get ready: the one the step is for; with no step, the nearest waiting
    // place the rider's way reaches, so it is there the moment something may go for it.
    let target = step === null ? -1 : 'load' in step ? step.load : step.for;
    if (target < 0) {
      let nearest = Infinity;
      slots.forEach((slot, index) => {
        if (slot.state !== 'waiting' || slot.distance > REACHES || slot.distance >= nearest) return;
        nearest = slot.distance;
        target = index;
      });
    }
    // Nothing can come and nothing may go: every place the budget holds is in.
    if (step === null && !settled) {
      settled = true;
      settle();
    }
    if (target < 0) return;
    const state = places[target];
    if (ahead === null || (ahead.index !== target && ahead.data !== null)) {
      // (A file fetched for another place and not wanted now is let go of.)
      if (ahead !== null) places[ahead.index].state = 'waiting';
      const mine = { index: target, data: null as LoadedSplatLayer | null };
      ahead = mine;
      const fetching = fetchLayer(state, record.places[target]);
      // Got ready with no room for it yet: to whoever asks, it still waits.
      if (step === null) state.state = 'waiting';
      fetching.then(
        (data) => {
          if (ahead !== mine) return;
          mine.data = data;
          state.points = data.count;
          state.bytes = data.bytes;
          look(camera);
        },
        (error: unknown) => {
          console.warn(`world: the place "${state.id}" did not load`, error);
          state.state = 'waiting';
          failed.add(state);
          if (ahead === mine) ahead = null;
          look(camera);
        },
      );
      return;
    }
    // Its file is on its way, or there is no room for it yet and nothing may go: wait.
    if (ahead.index === target) state.state = step === null ? 'waiting' : 'loading';
    if (ahead.index !== target || ahead.data === null || step === null) return;
    if ('drop' in step) {
      // The far place goes only now, with the near one's file in hand: the near one is drawn
      // within a few frames of the far one going.
      const gone_ = places[step.drop];
      const layer = handles.get(gone_);
      if (layer === undefined) return;
      joined.remove(layer);
      handles.delete(gone_);
      gone_.state = 'waiting';
      gone_.inMs = null;
      options.told(gone_, done(), places.length);
      look(camera);
      return;
    }
    const data = ahead.data;
    ahead = null;
    busy = true;
    draw(state, data)
      .catch((error: unknown) => {
        console.warn(`world: the place "${state.id}" was not drawn`, error);
        state.state = 'waiting';
        failed.add(state);
      })
      .finally(() => {
        busy = false;
        // Ranked again against where the rider is now.
        look(camera);
      });
  };

  return {
    joined,
    backdrop,
    places,
    budget,
    first,
    all,
    played() {
      playing = true;
      const m = host.camera.matrixWorld.elements;
      cameraWas = { x: m[12], z: m[14] };
      joined.uploadPerFrame = PER_FRAME_PLAYING;
      look(host.camera);
    },
    update(camera) {
      if (disposed) return;
      joined.update(camera);
      frames += 1;
      if (frames % LOOK_EVERY !== 0) return;
      track(camera);
      if (places.some((place) => place.state !== 'in' && !failed.has(place))) look(camera);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      loader.dispose();
      joined.dispose();
      handles.clear();
      if (!settled) settle();
    },
  };
}
