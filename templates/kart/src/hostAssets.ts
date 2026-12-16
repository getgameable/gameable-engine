/** Host-only manifest and Jolt wasm, used by the solo HostLoop. */
import { parseManifest, type AssetManifest } from 'gameable/assets';
import joltWasm from 'jolt-physics/jolt-physics.wasm.wasm?url';

import manifestDocument from './assets.json';

/** Jolt's wasm, loaded by the page's physics world. */
export const joltWasmUrl: string = joltWasm;

/** @returns The published character manifest, validated. */
export function buildManifest(): AssetManifest {
  return parseManifest(manifestDocument);
}
