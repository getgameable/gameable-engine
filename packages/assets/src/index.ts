/**
 * `gameable/assets` — the `assets.json` manifest and the asset registry.
 *
 * Assets are addressed by **string id only**. The registry is the single place
 * that knows a URL; game logic asks for `'arena'` and never for a path. Every
 * export below carries its own TSDoc and a runnable `@example` at its
 * declaration site.
 *
 * @example
 * ```ts
 * import { createAssetRegistry, createDefaultLoaders, parseManifest } from 'gameable/assets';
 *
 * const manifest = parseManifest({
 *   version: 1,
 *   baseUrl: 'assets/',
 *   assets: [{ id: 'arena', type: 'gltf', src: 'arena.glb', tags: ['world'] }],
 * });
 * const assets = createAssetRegistry({ manifest, loaders: createDefaultLoaders().loaders });
 * await assets.preload('world');
 * ```
 */

export {
  findEntry,
  joinUrl,
  loadManifest,
  ManifestError,
  parseManifest,
  resolveAssetUrl,
} from './manifest.js';

export type {
  AssetCollider,
  AssetEntry,
  AssetLook,
  AssetManifest,
  AssetRig,
  AssetType,
  ColliderLayer,
  ColliderShape,
  ExpressionSegment,
  ExpressionSpace,
  ExpressionSpaceKind,
  LoadManifestOptions,
  ParseManifestOptions,
  RigBackend,
  Vec3,
} from './manifest.js';

export { assetUrl, AssetError, createAssetRegistry } from './registry.js';

export type {
  AssetLoader,
  AssetLoaderContext,
  AssetLoaderMap,
  AssetProgress,
  AssetRegistry,
  CreateAssetRegistryOptions,
} from './registry.js';

export {
  createAudioLoader,
  createDefaultLoaders,
  createGltfLoader,
  DEFAULT_DRACO_DECODER_PATH,
} from './loaders.js';

export type {
  AudioLoaderOptions,
  DefaultLoaderOptions,
  DefaultLoaders,
  GltfLoaderHandle,
  GltfLoaderOptions,
} from './loaders.js';

/**
 * Package identity marker.
 *
 * @example
 * ```ts
 * import { PACKAGE } from 'gameable/assets';
 *
 * console.log(PACKAGE); // 'gameable/assets'
 * ```
 */
export const PACKAGE = '@gameable/assets' as const;

/**
 * Compact triangle-mesh collider codec, shared by browser and server loaders.
 *
 * @example
 * ```ts
 * import { encodeCollider, parseCollider } from 'gameable/assets';
 * const bytes = encodeCollider([0, 0, 0, 1, 0, 0, 0, 0, 1], [0, 1, 2]);
 * console.log(parseCollider(bytes).indices.length); // 3
 * ```
 */
export { ColliderFormatError, encodeCollider, parseCollider } from './collider';
/**
 * Collider codec data and validation options.
 *
 * @example
 * ```ts
 * import type { ParseColliderOptions } from 'gameable/assets';
 * const options: ParseColliderOptions = { validate: true };
 * console.log(options.validate);
 * ```
 */
export type { ColliderMesh, ParseColliderOptions } from './collider';

export { gameRoot, setGameRoot, gameUrl, SITE_ROOTS } from './manifest.js';

export { resolveGameAddress, GameAddressError } from './address.js';

export { fetchGameFile, isNetworkLoadError } from './fetchGameFile.js';
