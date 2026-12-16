import { describeModule } from './moduleCatalog';
import type { GameContext } from '../defineGame';
import { entityExists, hasComponent, Transform } from '../ecs';
import type { GameplayPart } from './steps';

/**
 * Guest-side point zones, independent of physics. Inside queries reflect the last
 * step. All exits precede all enters, volume ascending then watch insertion order.
 * Removing/unwatching fires exits in watch/volume order only when ctx is supplied.
 *
 * @example
 * ```ts
 * import { createTriggers, type Triggers } from 'gameable';
 * const zones: Triggers = createTriggers({ capacity: 4, watchCapacity: 8 });
 * zones.addSphere(0, 0, 0, 2);
 * ```
 */
export interface Triggers extends GameplayPart {
  /** Add inclusive bounds, returning the first free volume index. */
  addBox(
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
  ): number;
  /** Add an inclusive sphere; radius must be nonnegative. */
  addSphere(x: number, y: number, z: number, radius: number): number;
  /** Free a volume, optionally reporting its exits in watch order. */
  remove(volume: number, ctx?: GameContext): void;
  /** Recenter a volume, preserving its size. */
  moveTo(volume: number, x: number, y: number, z: number): void;
  /** Disable/enable; exits from disabling are reported next step. */
  enable(volume: number, on: boolean): void;
  /** Watch once, in insertion order. Throws if full. */
  watch(entity: number): void;
  /** Remove a watch, preserving the other watches' order. */
  unwatch(entity: number, ctx?: GameContext): void;
  /** Test geometry, emit all exits then enters, and auto-unwatch deleted entities. */
  step(ctx: GameContext): void;
  /** Last observed containment, including pending disabled-volume exits. */
  inside(volume: number, entity: number): boolean;
  /** Number of watched entities last observed inside. */
  count(volume: number): number;
}

/**
 * Create preallocated geometric zones. Call reset from init before adding zones.
 * No physics or networking is consulted. Entities without Transform are outside.
 * Events run synchronously: exits first, then enters, volume index then watch order.
 *
 * @param options Fixed volume/watch ceilings and optional event callbacks.
 * @param options.capacity Maximum number of volumes.
 * @param options.watchCapacity Maximum number of watched entities.
 * @param options.contains Optional containment test for transformed actor shapes.
 * @param options.compactSnapshot Emit sparse volume and inside rows for large actor tables.
 * @param options.onEnter Called after exits, in volume then watch order.
 * @param options.onExit Called before enters, in volume then watch order.
 * @returns A trigger part whose snapshot includes volumes, watches and inside bits.
 * @example
 * ```ts
 * import { createTriggers, defineGame } from 'gameable';
 * const zones = createTriggers({ capacity: 1, watchCapacity: 1 });
 * export default defineGame({
 *   init(ctx) { zones.reset(); zones.addSphere(0, 0, 0, 3); zones.watch(ctx.player); },
 *   systems: [ctx => zones.step(ctx)],
 * });
 * ```
 */
export function createTriggers(options: {
  capacity: number;
  watchCapacity: number;
  /** Optional local-space containment override for moving actor shapes. */
  contains?: (volume: number, entity: number) => boolean;
  /** Serialize only allocated volumes and occupied inside slots. */
  compactSnapshot?: boolean;
  onEnter?: (ctx: GameContext, volume: number, entity: number) => void;
  onExit?: (ctx: GameContext, volume: number, entity: number) => void;
}): Triggers {
  const capacity = options.capacity;
  const width = options.watchCapacity;
  if (
    !Number.isSafeInteger(capacity) ||
    capacity < 1 ||
    !Number.isSafeInteger(width) ||
    width < 1 ||
    !Number.isSafeInteger(capacity * width)
  )
    throw new Error('Invalid trigger capacity');
  const kinds = new Uint8Array(capacity); // 0 free, 1 box, 2 sphere
  const enabled = new Uint8Array(capacity);
  // Six coordinates: box bounds, or sphere centre and radius.
  const geometry = new Float64Array(capacity * 6);
  const watches = new Uint32Array(width);
  const bits = new Uint8Array(capacity * width);
  const next = new Uint8Array(capacity * width);
  let watched = 0;
  const invalid = new Error('Invalid trigger volume, entity or geometry');
  const full = new Error('Trigger capacity exceeded');
  /**
   * Check the allocated volume range.
   *
   * @param volume Volume index.
   * @returns Whether the index fits the part.
   */
  function volumeIndex(volume: number): boolean {
    return Number.isInteger(volume) && volume >= 0 && volume < capacity;
  }
  /**
   * Require an allocated volume.
   *
   * @param volume Volume index.
   */
  function check(volume: number): void {
    if (!volumeIndex(volume) || !kinds[volume]) throw invalid;
  }
  /**
   * Find an entity in watch insertion order.
   *
   * @param entity Entity index.
   * @returns Its watch slot, or -1.
   */
  function find(entity: number): number {
    for (let i = 0; i < watched; i++) if (watches[i] === entity) return i;
    return -1;
  }
  /**
   * Find the first available volume.
   *
   * @returns A free volume index.
   */
  function free(): number {
    for (let i = 0; i < capacity; i++) if (!kinds[i]) return i;
    throw full;
  }
  /**
   * Remove a watch and compact its inside columns.
   *
   * @param entity Entity index.
   * @param ctx Context for optional exit callbacks.
   */
  function unwatch(entity: number, ctx?: GameContext): void {
    const slot = find(entity);
    if (slot < 0) return;
    for (let v = 0; v < capacity; v++) {
      const base = v * width;
      if (bits[base + slot] && ctx) options.onExit?.(ctx, v, entity);
      for (let j = slot; j < watched - 1; j++) bits[base + j] = bits[base + j + 1];
      bits[base + watched - 1] = 0;
    }
    for (let j = slot; j < watched - 1; j++) watches[j] = watches[j + 1];
    watches[--watched] = 0;
  }
  /**
   * Clear all part bookkeeping.
   */
  function reset(): void {
    kinds.fill(0);
    enabled.fill(0);
    geometry.fill(0);
    watches.fill(0);
    bits.fill(0);
    next.fill(0);
    watched = 0;
  }
  return {
    reset,
    addBox(minX, minY, minZ, maxX, maxY, maxZ) {
      if (
        !Number.isFinite(minX) ||
        !Number.isFinite(minY) ||
        !Number.isFinite(minZ) ||
        !Number.isFinite(maxX) ||
        !Number.isFinite(maxY) ||
        !Number.isFinite(maxZ) ||
        minX > maxX ||
        minY > maxY ||
        minZ > maxZ
      )
        throw invalid;
      const v = free();
      const g = v * 6;
      kinds[v] = 1;
      enabled[v] = 1;
      geometry[g] = minX;
      geometry[g + 1] = minY;
      geometry[g + 2] = minZ;
      geometry[g + 3] = maxX;
      geometry[g + 4] = maxY;
      geometry[g + 5] = maxZ;
      return v;
    },
    addSphere(x, y, z, radius) {
      if (
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !Number.isFinite(z) ||
        !Number.isFinite(radius) ||
        radius < 0
      )
        throw invalid;
      const v = free();
      const g = v * 6;
      kinds[v] = 2;
      enabled[v] = 1;
      geometry[g] = x;
      geometry[g + 1] = y;
      geometry[g + 2] = z;
      geometry[g + 3] = radius;
      return v;
    },
    remove(volume, ctx) {
      check(volume);
      const base = volume * width;
      for (let j = 0; j < watched; j++) {
        if (bits[base + j] && ctx) options.onExit?.(ctx, volume, watches[j]);
        bits[base + j] = 0;
      }
      kinds[volume] = 0;
      enabled[volume] = 0;
      geometry.fill(0, volume * 6, volume * 6 + 6);
    },
    moveTo(volume, x, y, z) {
      check(volume);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw invalid;
      const g = volume * 6;
      if (kinds[volume] === 1) {
        const hx = (geometry[g + 3] - geometry[g]) / 2;
        const hy = (geometry[g + 4] - geometry[g + 1]) / 2;
        const hz = (geometry[g + 5] - geometry[g + 2]) / 2;
        geometry[g] = x - hx;
        geometry[g + 1] = y - hy;
        geometry[g + 2] = z - hz;
        geometry[g + 3] = x + hx;
        geometry[g + 4] = y + hy;
        geometry[g + 5] = z + hz;
      } else {
        geometry[g] = x;
        geometry[g + 1] = y;
        geometry[g + 2] = z;
      }
    },
    enable(volume, on) {
      check(volume);
      enabled[volume] = on ? 1 : 0;
    },
    watch(entity) {
      if (!Number.isInteger(entity) || entity < 0 || entity > 0xffffffff) throw invalid;
      if (find(entity) >= 0) return;
      if (watched === width) throw full;
      watches[watched++] = entity;
    },
    unwatch,
    step(ctx) {
      next.fill(0);
      for (let v = 0; v < capacity; v++) {
        if (!kinds[v] || !enabled[v]) continue;
        const g = v * 6;
        for (let j = 0; j < watched; j++) {
          const entity = watches[j];
          if (!entityExists(ctx.world, entity) || !hasComponent(ctx.world, entity, Transform))
            continue;
          const x = Transform.x[entity];
          const y = Transform.y[entity];
          const z = Transform.z[entity];
          let inside: boolean;
          if (kinds[v] === 1)
            inside =
              x >= geometry[g] &&
              y >= geometry[g + 1] &&
              z >= geometry[g + 2] &&
              x <= geometry[g + 3] &&
              y <= geometry[g + 4] &&
              z <= geometry[g + 5];
          else {
            const dx = x - geometry[g];
            const dy = y - geometry[g + 1];
            const dz = z - geometry[g + 2];
            inside = dx * dx + dy * dy + dz * dz <= geometry[g + 3] * geometry[g + 3];
          }
          next[v * width + j] = (options.contains ? options.contains(v, entity) : inside) ? 1 : 0;
        }
      }
      for (let v = 0; v < capacity; v++)
        for (let j = 0; j < watched; j++) {
          const slot = v * width + j;
          if (bits[slot] && !next[slot]) {
            bits[slot] = 0;
            options.onExit?.(ctx, v, watches[j]);
          }
        }
      for (let v = 0; v < capacity; v++)
        for (let j = 0; j < watched; j++) {
          const slot = v * width + j;
          if (!bits[slot] && next[slot]) {
            bits[slot] = 1;
            options.onEnter?.(ctx, v, watches[j]);
          }
        }
      for (let j = 0; j < watched;) {
        if (!entityExists(ctx.world, watches[j])) unwatch(watches[j]);
        else j++;
      }
    },
    inside(volume, entity) {
      const j = find(entity);
      return volumeIndex(volume) && j >= 0 && bits[volume * width + j] === 1;
    },
    count(volume) {
      if (!volumeIndex(volume)) return 0;
      let total = 0;
      for (let j = 0; j < watched; j++) total += bits[volume * width + j];
      return total;
    },
    snapshot() {
      if (options.compactSnapshot) {
        const volumes: number[][] = [];
        const inside: number[] = [];
        for (let v = 0; v < capacity; v++) {
          if (!kinds[v]) continue;
          const g = v * 6;
          volumes.push([
            v,
            kinds[v],
            enabled[v],
            geometry[g],
            geometry[g + 1],
            geometry[g + 2],
            geometry[g + 3],
            geometry[g + 4],
            geometry[g + 5],
          ]);
          for (let j = 0; j < watched; j++) if (bits[v * width + j]) inside.push(v * width + j);
        }
        return {
          sparse: 1,
          capacity,
          width,
          volumes,
          inside,
          watches: Array.from(watches.subarray(0, watched)),
        };
      }
      return {
        kinds: Array.from(kinds),
        enabled: Array.from(enabled),
        geometry: Array.from(geometry),
        watches: Array.from(watches.subarray(0, watched)),
        bits: Array.from(bits),
      };
    },
    restore(state) {
      if (!state || typeof state !== 'object') throw new Error('Invalid trigger snapshot');
      let s = state as Record<string, unknown>;
      if (s.sparse === 1) {
        if (
          s.capacity !== capacity ||
          s.width !== width ||
          !Array.isArray(s.volumes) ||
          !Array.isArray(s.inside)
        )
          throw new Error('Invalid sparse trigger snapshot');
        const restoredKinds = new Uint8Array(capacity);
        const restoredEnabled = new Uint8Array(capacity);
        const restoredGeometry = new Float64Array(capacity * 6);
        const restoredBits = new Uint8Array(capacity * width);
        for (const value of s.volumes as unknown[]) {
          if (
            !Array.isArray(value) ||
            value.length !== 9 ||
            !volumeIndex(value[0] as number) ||
            restoredKinds[value[0] as number] ||
            (value[1] !== 1 && value[1] !== 2) ||
            (value[2] !== 0 && value[2] !== 1)
          )
            throw new Error('Invalid sparse trigger volume');
          const row = value as number[];
          if (row.some((n) => !Number.isFinite(n)))
            throw new Error('Invalid sparse trigger geometry');
          restoredKinds[row[0]] = row[1];
          restoredEnabled[row[0]] = row[2];
          for (let i = 0; i < 6; i++) restoredGeometry[row[0] * 6 + i] = row[i + 3];
        }
        for (const value of s.inside as unknown[]) {
          if (
            typeof value !== 'number' ||
            !Number.isInteger(value) ||
            value < 0 ||
            value >= restoredBits.length ||
            restoredBits[value]
          )
            throw new Error('Invalid sparse trigger bit');
          restoredBits[value] = 1;
        }
        s = {
          kinds: Array.from(restoredKinds),
          enabled: Array.from(restoredEnabled),
          geometry: Array.from(restoredGeometry),
          bits: restoredBits,
          watches: s.watches,
        };
      }
      if (
        !Array.isArray(s.kinds) ||
        s.kinds.length !== capacity ||
        !Array.isArray(s.enabled) ||
        s.enabled.length !== capacity ||
        !Array.isArray(s.geometry) ||
        s.geometry.length !== capacity * 6 ||
        !Array.isArray(s.watches) ||
        s.watches.length > width ||
        (!Array.isArray(s.bits) && !(s.bits instanceof Uint8Array)) ||
        s.bits.length !== bits.length
      )
        throw new Error('Invalid trigger snapshot shape');
      const k = s.kinds as unknown[];
      const e = s.enabled as unknown[];
      const g = s.geometry as number[];
      const w = s.watches as number[];
      const b = s.bits as ArrayLike<unknown>;
      for (let i = 0; i < g.length; i++)
        if (typeof g[i] !== 'number' || !Number.isFinite(g[i]))
          throw new Error('Invalid trigger geometry');
      for (let i = 0; i < w.length; i++) {
        if (!Number.isInteger(w[i]) || w[i] < 0 || w[i] > 0xffffffff)
          throw new Error('Invalid trigger watch');
        for (let j = 0; j < i; j++) if (w[j] === w[i]) throw new Error('Duplicate trigger watch');
      }
      for (let v = 0; v < capacity; v++) {
        if (
          (k[v] !== 0 && k[v] !== 1 && k[v] !== 2) ||
          (e[v] !== 0 && e[v] !== 1) ||
          (!k[v] && e[v])
        )
          throw new Error('Invalid trigger volume');
        const base = v * 6;
        if (
          (k[v] === 1 &&
            (g[base] > g[base + 3] || g[base + 1] > g[base + 4] || g[base + 2] > g[base + 5])) ||
          (k[v] === 2 && g[base + 3] < 0)
        )
          throw new Error('Invalid trigger bounds');
        for (let j = 0; j < width; j++) {
          const bit = b[v * width + j];
          if ((bit !== 0 && bit !== 1) || ((!k[v] || j >= w.length) && bit !== 0))
            throw new Error('Invalid trigger inside bit');
        }
      }
      reset();
      kinds.set(k as number[]);
      enabled.set(e as number[]);
      geometry.set(g);
      watches.set(w);
      watched = w.length;
      bits.set(b as number[]);
    },
  };
}

describeModule({
  name: 'createTriggers',
  category: 'zones',
  description:
    'Guest box/sphere trigger zones for watched entity points; no physics/networking. Entities without Transform are outside. Optional contains overrides geometry. Reset before adding zones.',
  aliases: ['trigger zone', 'zone', 'enter', 'exit', 'proximity'],
  options: {
    capacity: {
      type: 'number',
      description: 'Volume capacity (safe integer).',
      min: 1,
    },
    watchCapacity: {
      type: 'number',
      description: 'Watch capacity (safe integer).',
      min: 1,
    },
    contains: {
      type: 'function',
      description: '(volume: number, entity: number) => boolean. Override point geometry.',
      optional: true,
    },
    compactSnapshot: {
      type: 'boolean',
      description: 'Sparse persistence.',
      optional: true,
      default: false,
    },
    onEnter: {
      type: 'function',
      description: '(ctx: GameContext, volume: number, entity: number) => void. Enter callback.',
      optional: true,
    },
    onExit: {
      type: 'function',
      description: '(ctx: GameContext, volume: number, entity: number) => void. Exit callback.',
      optional: true,
    },
  },
  events: [
    {
      name: 'onExit',
      description: 'All exits run before enters, volume index then watch order.',
    },
    {
      name: 'onEnter',
      description: 'Runs after exits, volume index then watch order.',
    },
  ],
  example:
    "import { createTriggers, defineGame } from 'gameable';\nconst zones = createTriggers({ capacity: 1, watchCapacity: 1 });\nexport default defineGame({\n  init(ctx) { zones.reset(); zones.addSphere(0, 0, 0, 3); zones.watch(ctx.player); },\n  systems: [ctx => zones.step(ctx)],\n});",
});
