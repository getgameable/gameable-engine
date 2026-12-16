import { parseManifest, type AssetManifest } from 'gameable/assets';
import { parseCollider } from 'gameable/placeholder';
import { loadJolt, meshShapeFromGeometry, type PhysicsService } from 'gameable/physics';
import aosrigUrl from 'gameable/assets/aosrig_v0.glb?url';
import joltWasm from 'jolt-physics/jolt-physics.wasm.wasm?url';
import manifestDocument from './assets.json';

export const joltWasmUrl: string = joltWasm;

/** Resolve the packaged hero asset. Custom asset paths are read from public/. */
export function buildManifest(): AssetManifest {
  return parseManifest({
    version: manifestDocument.version,
    baseUrl: manifestDocument.baseUrl,
    assets: manifestDocument.assets.map((entry) => ({
      ...entry,
      src: entry.src === '@aosrig/aosrig_v0.glb' ? aosrigUrl : entry.src,
    })),
  });
}

/** Load a named place's optional baked collider into the page physics world. */
export async function addEnvironmentCollider(world: PhysicsService, url?: string): Promise<void> {
  if (!url) return;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`collider ${url}: HTTP ${String(response.status)}`);
  const mesh = parseCollider(await response.arrayBuffer());
  const jolt = await loadJolt({ wasmUrl: joltWasmUrl });
  const shape = meshShapeFromGeometry(jolt, mesh.positions, mesh.indices);
  world.addBody({
    id: 1_000_000,
    shape: 'mesh',
    dims: [],
    position: [0, 0, 0],
    rotation: [0, 0, 0, 1],
    mass: 0,
    kind: 'static',
    layer: 1 << 1, // staticGeometry
    mask: 0xffff,
    friction: 0.8,
    restitution: 0,
    geometry: shape,
  });
  shape.Release();
}
