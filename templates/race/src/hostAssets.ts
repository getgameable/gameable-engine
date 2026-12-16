/** Host-only manifest and Jolt wasm, shared by prediction and Play Solo. */
import { parseManifest, type AssetManifest } from 'gameable/assets';
import joltWasm from 'jolt-physics/jolt-physics.wasm.wasm?url';

import manifestDocument from './assets.json';

/** Jolt's wasm, shared by the page and the authority's physics worlds. */
export const joltWasmUrl: string = joltWasm;

/** @returns The published character manifest, validated. */
export function buildManifest(): AssetManifest {
  return parseManifest(manifestDocument);
}
