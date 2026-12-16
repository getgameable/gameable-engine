/** FPS asset resolution and collision bridge, kept outside game rules. */
import { parseManifest, type AssetManifest } from 'gameable/assets';
import { parseCollider } from 'gameable/placeholder';
import { loadJolt, meshShapeFromGeometry, type PhysicsService } from 'gameable/physics';
import { anglesFromDirection, strengthOf, type KeyLightEstimate } from 'gameable/splat';
import type { DirectionalLight, HemisphereLight } from 'three/webgpu';
import manifestDocument from './assets.json';
// The placeholder pack ships inside `gameable/assets`. `?url`
// hands the bundler the file, so it is copied into `dist/` with a hashed name
// — the one thing a bare path in `assets.json` cannot do for you.
import arenaUrl from 'gameable/assets/arena.spz?url';
import colliderUrl from 'gameable/assets/arena.collider.bin?url';
import hitUrl from 'gameable/assets/hit.wav?url';
import pickupUrl from 'gameable/assets/pickup.wav?url';
import shotUrl from 'gameable/assets/shot.wav?url';
import stepUrl from 'gameable/assets/step.wav?url';
// The enemies, the same way: one 3.1 MB skinned GLB with idle, walk, run and
// wave inside it, loaded once and cloned six times.
import aosrigUrl from 'gameable/assets/aosrig_v0.glb?url';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';

/** `@placeholder/<file>` in `src/assets.json` resolves through this table. */
const PLACEHOLDER_URLS: Readonly<Record<string, string>> = {
  'arena.spz': arenaUrl,
  'arena.collider.bin': colliderUrl,
  'hit.wav': hitUrl,
  'pickup.wav': pickupUrl,
  'shot.wav': shotUrl,
  'step.wav': stepUrl,
};

/** `@aosrig/<file>` in `src/assets.json` resolves through this table. */
const AOSRIG_URLS: Readonly<Record<string, string>> = {
  'aosrig_v0.glb': aosrigUrl,
};

/** The `src` prefixes `buildManifest` rewrites, and what each resolves through. */
const PACKAGED_ASSETS: readonly (readonly [string, Readonly<Record<string, string>>])[] = [
  ['@placeholder/', PLACEHOLDER_URLS],
  ['@aosrig/', AOSRIG_URLS],
];

/** Body id for the arena's static collision mesh; the guest mints from 1 up. */
const ENVIRONMENT_BODY = 1_000_000;

/** `staticGeometry` is bit 1 of the WIT `collision-layers` flags. */
const LAYER_STATIC_GEOMETRY = 1 << 1;
interface RawManifest {
  version: 1;
  baseUrl?: string;
  assets: { src: string; collider?: { src?: string } }[];
}

/**
 * Rewrite `@placeholder/...` and `@aosrig/...` sources onto the URLs the
 * bundler minted.
 *
 * Everything else is left alone: drop your own files in `public/` and write
 * their path — `"models/rifle.glb"` — straight into `src/assets.json`.
 *
 * @returns The manifest, validated.
 */
export function buildManifest(): AssetManifest {
  const raw = manifestDocument as unknown as RawManifest;

  /**
   * Resolve one `src`.
   *
   * @param src The manifest `src`.
   * @returns A URL the browser can fetch.
   */
  const resolve = (src: string): string => {
    for (const [prefix, table] of PACKAGED_ASSETS) {
      if (!src.startsWith(prefix)) continue;
      const file = src.slice(prefix.length);
      const url = table[file];
      if (url === undefined) throw new Error(`unknown packaged asset "${src}"`);
      return url;
    }
    return src;
  };

  // Rebuilt field by field rather than spread, because `parseManifest` rejects
  // any key it does not know: add a `$schema` for editor completion and a
  // spread would hand it straight to the validator.
  return parseManifest({
    version: raw.version,
    baseUrl: raw.baseUrl ?? '/',
    assets: raw.assets.map((entry) => ({
      ...entry,
      src: resolve(entry.src),
      collider:
        entry.collider?.src === undefined
          ? entry.collider
          : { ...entry.collider, src: resolve(entry.collider.src) },
    })),
  });
}

/**
 * Load the arena's collision mesh and give it to the physics world.
 *
 * A splat is scenery — there is no geometry in it a solver can use — so the
 * arena ships a baked triangle mesh alongside it. One static body, built once.
 *
 * @param world The physics service.
 * @returns Resolves once the body is in the world.
 */
export async function addEnvironmentCollider(world: PhysicsService): Promise<void> {
  const response = await fetch(colliderUrl);
  if (!response.ok) throw new Error(`collider ${colliderUrl}: HTTP ${String(response.status)}`);
  const mesh = parseCollider(await response.arrayBuffer());
  const jolt = await loadJolt({ wasmUrl: joltWasmUrl });
  const shape = meshShapeFromGeometry(jolt, mesh.positions, mesh.indices);
  world.addBody({
    id: ENVIRONMENT_BODY,
    shape: 'mesh',
    dims: [],
    position: [0, 0, 0],
    rotation: [0, 0, 0, 1],
    mass: 0,
    kind: 'static',
    layer: LAYER_STATIC_GEOMETRY,
    mask: 0xffff,
    friction: 0.8,
    restitution: 0,
    geometry: shape,
  });
  // The world took its own reference; ours is done with it.
  shape.Release();
}

/** Keep the FPS splat-shadow estimate aligned with the dim facility lighting. */
export function keyLightFrom(sun: DirectionalLight, sky: HemisphereLight): KeyLightEstimate {
  const direction = sun.position.clone().sub(sun.target.position).normalize();
  const [azimuth, elevation] = anglesFromDirection(direction.toArray());
  const keyToFill = (sun.intensity + sky.intensity) / sky.intensity;
  return {
    direction: [direction.x, direction.y, direction.z],
    azimuth,
    elevation,
    keyToFill,
    shadowStrength: strengthOf(keyToFill),
    confidence: 1,
  };
}
