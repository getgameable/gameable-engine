/**
 * A world made of several places: which place comes first, which next, and what is let go.
 *
 * The world's backdrop comes first (the world at a glance), then the place the rider starts in;
 * the world is playable then. The others arrive behind, the nearest along the way the rider
 * will go first, ranked again against where the rider is each time one has landed. A budget of
 * points says how much is held at once: a place beyond it waits, and the farthest one in is let
 * go when a nearer one needs its room. Pure: tested in node.
 */
import type { WorldBox, WorldPlaceLayer, WorldRecord, WorldRoute } from './format.js';

/**
 * Points a world of several places holds at once on a desk, by default: its backdrop and its
 * places together. Twelve million holds a world of three or four made places whole (the first
 * of them, three places and a backdrop, is 9.6 million), and is about 0.8 GB on the card.
 *
 * @example
 * ```ts
 * import { DESK_PLACES_BUDGET } from 'gameable/world';
 *
 * await engine.get('world').load('worlds/estate/', { placesBudget: DESK_PLACES_BUDGET / 2 });
 * ```
 */
export const DESK_PLACES_BUDGET = 12_000_000;

/**
 * The same on a phone (a load with `lite: true`), where each layer's lighter copy is taken.
 *
 * @example
 * ```ts
 * import { PHONE_PLACES_BUDGET } from 'gameable/world';
 *
 * console.log(PHONE_PLACES_BUDGET); // 1500000
 * ```
 */
export const PHONE_PLACES_BUDGET = 1_500_000;

/** A ring of corners on the ground, `[x, z]` each. */
type Ring = readonly (readonly [number, number])[];

/**
 * Whether a point on the ground is inside a place's rings (inside an odd number of them, so a
 * ring inside a ring is a hole).
 *
 * @param x The point, x.
 * @param z The point, z.
 * @param rings The rings.
 * @returns True when the point is inside.
 *
 * @example
 * ```ts
 * import { insideRings } from 'gameable/world';
 *
 * console.log(insideRings(1, 1, [[[0, 0], [4, 0], [4, 4], [0, 4]]])); // true
 * ```
 */
export function insideRings(x: number, z: number, rings: readonly Ring[]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const a = ring[i];
      const b = ring[j];
      if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/**
 * How far a point on the ground is from a box, seen from above.
 *
 * @param x The point, x.
 * @param z The point, z.
 * @param box The box.
 * @returns Metres; 0 inside.
 */
function toBox(x: number, z: number, box: WorldBox): number {
  const dx = Math.max(box.min[0] - x, 0, x - box.max[0]);
  const dz = Math.max(box.min[2] - z, 0, z - box.max[2]);
  return Math.hypot(dx, dz);
}

/**
 * How far a point on the ground is from a place: from the ground it is the one to show on
 * (`good`), or from its box when the package gives no such ground.
 *
 * @param place The place.
 * @param x The point, x.
 * @param z The point, z.
 * @returns Metres; 0 on the place's own ground.
 *
 * @example
 * ```ts
 * import { placeDistance, readWorld } from 'gameable/world';
 *
 * const [court] = readWorld(json).places;
 * console.log(placeDistance(court, 70, 94)); // 0 when the point is on the court
 * ```
 */
export function placeDistance(
  place: Pick<WorldPlaceLayer, 'good' | 'bounds'>,
  x: number,
  z: number,
): number {
  if (place.good.length === 0) return place.bounds === null ? 0 : toBox(x, z, place.bounds);
  if (insideRings(x, z, place.good)) return 0;
  let nearest = Infinity;
  for (const ring of place.good) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const a = ring[i];
      const b = ring[j];
      const ex = b[0] - a[0];
      const ez = b[1] - a[1];
      const length = ex * ex + ez * ez;
      const t =
        length > 0 ? Math.min(1, Math.max(0, ((x - a[0]) * ex + (z - a[1]) * ez) / length)) : 0;
      nearest = Math.min(nearest, Math.hypot(x - (a[0] + ex * t), z - (a[1] + ez * t)));
    }
  }
  return nearest;
}

/**
 * How far along a route, from where the rider is, the route first reaches a place.
 *
 * The rider is taken to be at the route's nearest point and to go the way the route runs; a
 * route that ends where it began (within ten metres) is a lap and goes round.
 *
 * @param route The route.
 * @param place The place.
 * @param x The rider, x.
 * @param z The rider, z.
 * @returns Metres along the route, or null when the route never reaches the place.
 */
function alongRoute(
  route: WorldRoute,
  place: Pick<WorldPlaceLayer, 'good' | 'bounds'>,
  x: number,
  z: number,
): number | null {
  const { points } = route;
  const n = points.length;
  let from = 0;
  let best = Infinity;
  for (let i = 0; i < n; i += 1) {
    const p = points[i];
    const d = Math.hypot(p[0] - x, p[2] - z);
    if (d < best) {
      best = d;
      from = i;
    }
  }
  if (n === 0) return null;
  const first = points[0];
  const last = points[n - 1];
  const lap = Math.hypot(first[0] - last[0], first[2] - last[2]) < 10;
  let along = 0;
  for (let step = 0; step < (lap ? n : n - from); step += 1) {
    const at = points[(from + step) % n];
    if (step > 0) {
      const before = points[(from + step - 1) % n];
      along += Math.hypot(at[0] - before[0], at[2] - before[2]);
    }
    if (placeDistance(place, at[0], at[2]) === 0) return along;
  }
  return null;
}

/**
 * The places of a world in the order they should come, for a rider at a point: the place the
 * rider is on first, then each by how far along the route the rider reaches it (`route`; a
 * place the route never reaches, or a world with no route, by how far it is in a straight
 * line). Among places equally far the lower `priority` comes first, then the record's order.
 *
 * @param places The record's `places`.
 * @param x The rider, x.
 * @param z The rider, z.
 * @param route The way the rider will go (the record's first route), or null.
 * @returns Each place's index and its distance in metres, the first to come first.
 *
 * @example
 * ```ts
 * import { rankPlaces, readWorld } from 'gameable/world';
 *
 * const record = readWorld(json);
 * const { position } = record.place.spawn;
 * const order = rankPlaces(record.places, position[0], position[2], record.routes[0] ?? null);
 * console.log(order.map((entry) => record.places[entry.index]?.id));
 * ```
 */
export function rankPlaces(
  places: readonly Pick<WorldPlaceLayer, 'good' | 'bounds' | 'priority'>[],
  x: number,
  z: number,
  route: WorldRoute | null = null,
): { index: number; distance: number }[] {
  const ranked = places.map((place, index) => {
    const straight = placeDistance(place, x, z);
    const along = straight === 0 || route === null ? null : alongRoute(route, place, x, z);
    return { index, distance: along ?? straight, priority: place.priority };
  });
  ranked.sort((a, b) => a.distance - b.distance || a.priority - b.priority || a.index - b.index);
  return ranked.map(({ index, distance }) => ({ index, distance }));
}

/**
 * Where a rider will be over the next few seconds, as points on the ground: where it is now,
 * then points along the way it goes. Near one of the world's routes (within fifteen metres of
 * it) and moving along it (within about 35 degrees of its line, either way) the way is that
 * route's; elsewhere, or across a route, it is a straight line along the rider's own movement.
 * A rider that is nearly still is only where it is.
 *
 * @param x The rider, x.
 * @param z The rider, z.
 * @param vx Its speed along x, metres a second.
 * @param vz Its speed along z.
 * @param seconds How far ahead to look.
 * @param routes The world's routes (or one of them), or null.
 * @returns The points, the first where the rider is now; a tenth of the way looked ahead
 *   apart (ten metres at least on a straight line), twelve at most.
 *
 * @example
 * ```ts
 * import { ridePath } from 'gameable/world';
 *
 * console.log(ridePath(0, 0, 20, 0, 4)); // from [0, 0] to [80, 0], ten metres apart
 * ```
 */
export function ridePath(
  x: number,
  z: number,
  vx: number,
  vz: number,
  seconds: number,
  routes: WorldRoute | readonly WorldRoute[] | null = null,
): [number, number][] {
  const path: [number, number][] = [[x, z]];
  const speed = Math.hypot(vx, vz);
  const reach = speed * Math.max(0, seconds);
  if (speed < 0.5 || reach < 1) return path;
  // The route the rider is riding, if any: the nearest one (within fifteen metres) whose
  // line the rider moves along, with it or against it. A rider crossing a route is not
  // riding it: its own movement says where it goes.
  let ridden: { points: WorldRoute['points']; from: number; sense: 1 | -1 } | null = null;
  let nearest = 15;
  const list = routes === null ? [] : 'points' in routes ? [routes] : routes;
  for (const { points } of list) {
    const n = points.length;
    if (n < 2) continue;
    let from = -1;
    let best = nearest;
    for (let i = 0; i < n; i += 1) {
      const d = Math.hypot(points[i][0] - x, points[i][2] - z);
      if (d < best) {
        best = d;
        from = i;
      }
    }
    if (from < 0) continue;
    // Along the piece of the route before this point, or the piece after it.
    let along = 0;
    for (const [a, b] of [
      [Math.max(0, from - 1), from],
      [from, Math.min(n - 1, from + 1)],
    ]) {
      const dx = points[b][0] - points[a][0];
      const dz = points[b][2] - points[a][2];
      const length = Math.hypot(dx, dz);
      if (length === 0) continue;
      const cos = (dx * vx + dz * vz) / (length * speed);
      if (Math.abs(cos) > Math.abs(along)) along = cos;
    }
    if (Math.abs(along) < 0.8) continue;
    nearest = best;
    ridden = { points, from, sense: along >= 0 ? 1 : -1 };
  }
  if (ridden !== null) {
    const { points, sense } = ridden;
    const n = points.length;
    const lap = Math.hypot(points[0][0] - points[n - 1][0], points[0][2] - points[n - 1][2]) < 10;
    // A point of the route about every tenth of the way looked ahead (a route's own points
    // may be two metres apart), and the last one reached.
    const apart = reach / 10;
    let gone = 0;
    let said = 0;
    let at = ridden.from;
    for (let step = 0; step < n && gone < reach; step += 1) {
      let to = at + sense;
      if (to < 0 || to >= n) {
        if (!lap) break;
        to = (to + n) % n;
      }
      gone += Math.hypot(points[to][0] - points[at][0], points[to][2] - points[at][2]);
      at = to;
      if (gone - said >= apart || gone >= reach) {
        path.push([points[at][0], points[at][2]]);
        said = gone;
      }
    }
    const end = path[path.length - 1];
    if (end[0] !== points[at][0] || end[1] !== points[at][2]) {
      path.push([points[at][0], points[at][2]]);
    }
    return path;
  }
  const steps = Math.min(11, Math.max(1, Math.ceil(reach / 10)));
  for (let k = 1; k <= steps; k += 1) {
    const t = (seconds * k) / steps;
    path.push([x + vx * t, z + vz * t]);
  }
  return path;
}

/**
 * {@link rankPlaces} for a rider that is moving: the place under the rider is under it, and
 * any other is as near as the rider's way over the next seconds comes to it (`ridePath`: the
 * points after the first). So the place ahead is asked for before the rider is on it, and a
 * place just left is already as far as the first point ahead is from it: under a budget the
 * place let go is the one behind.
 *
 * @param places The record's `places`.
 * @param path Where the rider is now, then where it will be (`ridePath`).
 * @param route The way the rider will go, or null.
 * @returns Each place's index and its distance in metres, the first to come first.
 *
 * @example
 * ```ts
 * import { rankPlacesAhead, ridePath } from 'gameable/world';
 *
 * const path = ridePath(rider.x, rider.z, speed.x, speed.z, 4, record.routes[0] ?? null);
 * const [next] = rankPlacesAhead(record.places, path, record.routes[0] ?? null);
 * ```
 */
export function rankPlacesAhead(
  places: readonly Pick<WorldPlaceLayer, 'good' | 'bounds' | 'priority'>[],
  path: readonly (readonly [number, number])[],
  route: WorldRoute | null = null,
): { index: number; distance: number }[] {
  const [x, z] = path.length > 0 ? path[0] : [0, 0];
  const ranked = rankPlaces(places, x, z, route).map((entry) => {
    let distance = entry.distance;
    // The place under the rider is under the rider. Any other, for a rider that is moving,
    // is as far as the way ahead comes to it: where the rider is now is already behind.
    if (distance > 0 && path.length > 1) {
      distance = Infinity;
      for (let i = 1; i < path.length && distance > 0; i += 1) {
        distance = Math.min(distance, placeDistance(places[entry.index], path[i][0], path[i][1]));
      }
    }
    return { index: entry.index, distance, priority: places[entry.index].priority };
  });
  ranked.sort((a, b) => a.distance - b.distance || a.priority - b.priority || a.index - b.index);
  return ranked.map(({ index, distance }) => ({ index, distance }));
}

/**
 * The place a rider starts in: the one whose own ground holds the start, else the nearest.
 *
 * @param record The world's record.
 * @returns The place's index among `places`, or -1 for a world with none.
 *
 * @example
 * ```ts
 * import { readWorld, startPlace } from 'gameable/world';
 *
 * const record = readWorld(json);
 * console.log(record.places[startPlace(record)]?.id); // 'house-front'
 * ```
 */
export function startPlace(record: Pick<WorldRecord, 'places' | 'place'>): number {
  const [x, , z] = record.place.spawn.position;
  // A straight line, not the route: where the rider stands is what must be there first.
  return rankPlaces(record.places, x, z)[0]?.index ?? -1;
}

/** One place as the budget sees it. */
export interface PlaceSlot {
  /** Points it holds (the copy that would be taken). */
  readonly points: number;
  /** Not asked for, on its way, or drawn. */
  readonly state: 'waiting' | 'loading' | 'in';
  /** How far it is from the rider now (`rankPlaces`). */
  readonly distance: number;
  /** True for a place that is never let go (the one the rider started in is not, while near). */
  readonly keep?: boolean;
}

/** What to do next: bring a place in, let one go, or nothing. */
export type PlaceStep =
  { readonly load: number } | { readonly drop: number; readonly for: number } | null;

/** A place is let go only for one this much nearer: metres, and a share. */
const LET_GO_MARGIN = 10;
const LET_GO_SHARE = 1.25;

/**
 * The next step for a world's places within a budget of points: bring the nearest waiting
 * place in when there is room; when there is not, let go the farthest place that is in, if it
 * is clearly farther than the one waiting (ten metres and a quarter more) and letting such
 * places go makes the room; else that place waits, and the next nearest is looked at the same
 * way. One place is on its way at a time.
 *
 * @param places Every place: its points, its state, how far it is.
 * @param room Points the budget still has free (the budget, less the backdrop and every place
 *   in or on its way).
 * @returns The step, or null for nothing to do now.
 *
 * @example
 * ```ts
 * import { nextPlaceStep } from 'gameable/world';
 *
 * const step = nextPlaceStep(
 *   [
 *     { points: 2_500_000, state: 'in', distance: 140 },
 *     { points: 2_300_000, state: 'waiting', distance: 12 },
 *   ],
 *   500_000,
 * );
 * console.log(step); // { drop: 0, for: 1 }: the far place makes room for the near one
 * ```
 */
export function nextPlaceStep(places: readonly PlaceSlot[], room: number): PlaceStep {
  if (places.some((place) => place.state === 'loading')) return null;
  const waiting = places
    .map((place, index) => ({ place, index }))
    .filter(({ place }) => place.state === 'waiting')
    .sort((a, b) => a.place.distance - b.place.distance || a.index - b.index);
  for (const { place: wanted, index: next } of waiting) {
    if (wanted.points <= room) return { load: next };
    // What could go: places in, clearly farther than the one waiting; the farthest first.
    let farthest = -1;
    let freed = room;
    places.forEach((place, index) => {
      if (place.state !== 'in' || place.keep === true) return;
      if (place.distance <= wanted.distance * LET_GO_SHARE + LET_GO_MARGIN) return;
      freed += place.points;
      const worst = places[farthest] as PlaceSlot | undefined;
      if (worst === undefined || place.distance > worst.distance) farthest = index;
    });
    if (farthest >= 0 && freed >= wanted.points) return { drop: farthest, for: next };
    // It cannot be given room now: a smaller place further on may still fit.
  }
  return null;
}

/**
 * A sphere that holds every layer of a world there will ever be, from the record's own boxes:
 * the backdrop's, each place's, the world's own and every thing's. The joined places' depth
 * order is built from it, so it is known before anything has arrived.
 *
 * @param record The world's record.
 * @returns The sphere's middle and radius, metres; a wide one round the start when the record
 *   gives no box at all.
 *
 * @example
 * ```ts
 * import { readWorld, worldSphere } from 'gameable/world';
 *
 * const { center, radius } = worldSphere(readWorld(json));
 * console.log(center, radius);
 * ```
 */
export function worldSphere(
  record: Pick<WorldRecord, 'places' | 'backdrop' | 'place' | 'things'>,
): { center: [number, number, number]; radius: number } {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  let boxes = 0;
  const take = (box: WorldBox | null): void => {
    if (box === null) return;
    boxes += 1;
    for (let axis = 0; axis < 3; axis += 1) {
      lo[axis] = Math.min(lo[axis] ?? 0, box.min[axis] ?? 0);
      hi[axis] = Math.max(hi[axis] ?? 0, box.max[axis] ?? 0);
    }
  };
  take(record.backdrop?.bounds ?? null);
  for (const place of record.places) take(place.bounds);
  take(record.place.bounds);
  for (const thing of record.things) if (thing.state === 'loose') take(thing.box);
  if (boxes === 0) return { center: [...record.place.spawn.position], radius: 500 };
  const center: [number, number, number] = [
    ((lo[0] ?? 0) + (hi[0] ?? 0)) / 2,
    ((lo[1] ?? 0) + (hi[1] ?? 0)) / 2,
    ((lo[2] ?? 0) + (hi[2] ?? 0)) / 2,
  ];
  const radius =
    Math.hypot(
      (hi[0] ?? 0) - (lo[0] ?? 0),
      (hi[1] ?? 0) - (lo[1] ?? 0),
      (hi[2] ?? 0) - (lo[2] ?? 0),
    ) / 2;
  // A little over: a point's own size reaches past its centre.
  return { center, radius: radius * 1.05 + 2 };
}
