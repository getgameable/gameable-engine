/** Manifest URLs for the reusable sample character and starter meshes. */
import { parseManifest, type AssetManifest } from 'gameable/assets';
import aosrigUrl from 'gameable/assets/aosrig_v0.glb?url';
import joltWasm from 'jolt-physics/jolt-physics.wasm.wasm?url';
import manifest from './assets.json';
export const joltWasmUrl: string = joltWasm;
export function buildManifest(): AssetManifest {
  return parseManifest({
    ...manifest,
    baseUrl: import.meta.env.BASE_URL,
    assets: manifest.assets.map((entry) => ({
      ...entry,
      src: entry.src === '@aosrig/aosrig_v0.glb' ? aosrigUrl : entry.src,
    })),
  });
}
