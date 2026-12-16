/**
 * A hashed payload. manifest.json describes these files and is not itself a payload.
 *
 * @example
 * ```ts
 * import type { BundleFile } from 'gameable/bundle';
 * const file: BundleFile = { path: 'assets/empty.bin', bytes: 0,
 *   sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
 *   contentType: 'application/octet-stream' };
 * console.log(file.path);
 * ```
 */
export interface BundleFile {
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly contentType: string;
  /** Version in the same game containing this path; schema 3 only. */
  readonly from?: string;
}

/**
 * Portable game identity, compatibility requirements and complete payload inventory.
 *
 * @example
 * ```ts
 * import { validateBundleManifest, type BundleManifest } from 'gameable/bundle';
 * const value: unknown = JSON.parse(await (await fetch('./manifest.json')).text());
 * const manifest: BundleManifest = validateBundleManifest(value);
 * console.log(manifest.gameId);
 * ```
 */
export type BundleManifest = BundleIdentity &
  (
    | {
        readonly schemaVersion: 1;
        readonly engine: { readonly version: string; readonly guestContract: string };
        readonly modules: readonly { readonly id: string; readonly version: string }[];
      }
    | {
        readonly schemaVersion: 2 | 3;
        readonly engine: EngineComposition;
      }
  ) & {
    readonly guest: { readonly entry: string };
    readonly settings: 'settings.json';
    readonly assets: 'assets.json';
    readonly files: readonly BundleFile[];
  };

/**
 * Game identity independent of the build payloads.
 *
 * @example
 * ```ts
 * import type { BundleIdentity } from 'gameable/bundle';
 * const identity: BundleIdentity = { gameId: 'tiny-game', version: '1.0.0', slug: 'tiny-game' };
 * console.log(identity.gameId);
 * ```
 */
export interface BundleIdentity {
  readonly gameId: string;
  readonly version: string;
  readonly slug: string;
}

/**
 * Validate identity before constructing an output directory or compiling a guest.
 *
 * @param value Candidate game identity.
 * @returns The validated identity.
 * @example
 * ```ts
 * import { validateBundleIdentity } from 'gameable/bundle';
 * console.log(validateBundleIdentity({ gameId: 'tiny-game', version: '1.0.0', slug: 'tiny-game' }));
 * ```
 */
export function validateBundleIdentity(value: unknown): BundleIdentity {
  const identity = object(value, 'identity');
  if (typeof identity.gameId !== 'string' || !/^[a-z0-9][a-z0-9-]{2,62}$/.test(identity.gameId))
    throw new Error('Invalid gameId');
  version(identity.version, 'version');
  if (typeof identity.slug !== 'string' || !/^[a-z0-9-]{1,80}$/.test(identity.slug))
    throw new Error('Invalid slug');
  return identity as unknown as BundleIdentity;
}

const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/**
 * Validate an exact semantic version, including prerelease and build metadata.
 *
 * @param value The candidate version.
 * @returns Whether it is valid semver.
 * @example
 * ```ts
 * import { isBundleVersion } from 'gameable/bundle';
 * console.log(isBundleVersion('1.2.3-beta.1+build'));
 * ```
 */
export function isBundleVersion(value: unknown): value is string {
  return typeof value === 'string' && SEMVER.test(value);
}

/**
 * Reject paths that cannot safely be resolved below a bundle directory.
 *
 * @param value A bundle-relative file path.
 * @example
 * ```ts
 * import { validateBundlePath } from 'gameable/bundle';
 * validateBundlePath('guest/game.js');
 * ```
 */
export function validateBundlePath(value: unknown): asserts value is string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    /[\\:%?#]/.test(value) ||
    Array.from(value).some((character) => character.charCodeAt(0) < 32) ||
    value.split('/').some((part) => part === '' || part === '.' || part === '..')
  ) {
    throw new Error(`Invalid bundle path: ${String(value)}`);
  }
}

/**
 *
 * Require a JSON object.
 *
 * @param value Candidate object.
 * @param label Field used in diagnostics.
 * @returns The object after validation.
 */
function object(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`${label} must be an object`);
  return value as Record<string, unknown>;
}

/**
 *
 * Require a semantic version.
 *
 * @param value Candidate version.
 * @param label Field used in diagnostics.
 */
function version(value: unknown, label: string): void {
  if (!isBundleVersion(value)) throw new Error(`${label} must be semver`);
}

/**
 * Parse and validate a version 1 or 2 manifest, throwing on malformed input.
 *
 * @param value Parsed JSON from a bundle manifest.
 * @returns The validated manifest.
 * @example
 * ```ts
 * import { validateBundleManifest } from 'gameable/bundle';
 * const value: unknown = await (await fetch('./manifest.json')).json();
 * console.log(validateBundleManifest(value).guest.entry);
 * ```
 */
export function validateBundleManifest(value: unknown): BundleManifest {
  const m = object(value, 'manifest');
  if (m.schemaVersion !== 1 && m.schemaVersion !== 2 && m.schemaVersion !== 3)
    throw new Error('Unsupported schemaVersion');
  validateBundleIdentity(m);
  const engine = object(m.engine, 'engine');
  if (m.schemaVersion === 1) version(engine.version, 'engine.version');
  else validateEngineComposition(engine);
  if (
    typeof engine.guestContract !== 'string' ||
    !/^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*@/.test(engine.guestContract)
  )
    throw new Error('Invalid guestContract');
  version(
    engine.guestContract.slice(engine.guestContract.indexOf('@') + 1),
    'guestContract version',
  );
  const modules = m.schemaVersion === 1 ? m.modules : engine.modules;
  if (!Array.isArray(modules)) throw new Error('modules must be an array');
  const ids = new Set<string>();
  for (const value of modules) {
    const module = object(value, 'module');
    if (typeof module.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(module.id) || ids.has(module.id))
      throw new Error('Invalid or duplicate module id');
    ids.add(module.id);
    version(module.version, 'module.version');
  }
  const guest = object(m.guest, 'guest');
  validateBundlePath(guest.entry);
  if (m.settings !== 'settings.json' || m.assets !== 'assets.json')
    throw new Error('settings/assets must name settings.json/assets.json');
  if (!Array.isArray(m.files)) throw new Error('files must be an array');
  const paths = new Set<string>();
  for (const value of m.files) {
    const file = object(value, 'file');
    validateBundlePath(file.path);
    if (
      file.from !== undefined &&
      (m.schemaVersion !== 3 || !isBundleVersion(file.from) || file.from === m.version)
    )
      throw new Error('Invalid shared file version');
    if (file.path === 'manifest.json' || paths.has(file.path))
      throw new Error(`Duplicate or reserved path: ${file.path}`);
    paths.add(file.path);
    if (!Number.isSafeInteger(file.bytes) || (file.bytes as number) < 0)
      throw new Error('Invalid file bytes');
    if (typeof file.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(file.sha256))
      throw new Error('Invalid sha256');
    if (typeof file.contentType !== 'string' || !/^[\w.+-]+\/[\w.+-]+$/.test(file.contentType))
      throw new Error('Invalid contentType');
  }
  for (const path of [guest.entry, m.settings, m.assets]) {
    if (!paths.has(path)) throw new Error(`Missing files entry: ${path}`);
  }
  return m as unknown as BundleManifest;
}

/**
 * Exact versions of the implementations included in a runtime.
 *
 * @example
 * const composition: EngineComposition = { compositionId: '0123456789abcdef', core: '1.0.0', modules: [], guestContract: 'gameable:engine@0.2.0' };
 * console.log(composition.core);
 */
export interface EngineComposition {
  readonly compositionId: string;
  /** SHA-256 of sorted runtime paths and content hashes; absent on legacy runtimes. */
  readonly runtimeDigest?: string;
  readonly core: string;
  readonly modules: readonly { readonly id: string; readonly version: string }[];
  readonly guestContract: string;
}

/**
 * Validate the readable runtime metadata, without hashing it.
 *
 * @param value Candidate metadata.
 * @returns Validated metadata.
 * @example
 * const composition = validateEngineComposition(await (await fetch('composition.json')).json());
 * console.log(composition.core);
 */
export function validateEngineComposition(value: unknown): EngineComposition {
  const c = object(value, 'engine composition');
  if (typeof c.compositionId !== 'string' || !/^[a-f0-9]{16}$/.test(c.compositionId))
    throw new Error('Invalid engine compositionId');
  if (
    c.runtimeDigest !== undefined &&
    (typeof c.runtimeDigest !== 'string' || !/^[a-f0-9]{64}$/.test(c.runtimeDigest))
  )
    throw new Error('Invalid engine runtimeDigest');
  version(c.core, 'engine.core');
  if (!Array.isArray(c.modules)) throw new Error('engine.modules must be an array');
  const ids = new Set<string>();
  for (const item of c.modules) {
    const m = object(item, 'module');
    if (typeof m.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(m.id) || ids.has(m.id))
      throw new Error('Invalid or duplicate module id');
    ids.add(m.id);
    version(m.version, 'module.version');
  }
  if (
    typeof c.guestContract !== 'string' ||
    !/^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*@/.test(c.guestContract)
  )
    throw new Error('Invalid guestContract');
  version(c.guestContract.slice(c.guestContract.indexOf('@') + 1), 'guestContract version');
  return c as unknown as EngineComposition;
}

/**
 * Canonical composition JSON: exact core and modules sorted by ASCII id.
 *
 * @param composition Exact runtime versions.
 * @returns Stable JSON to hash or compare; the guest contract is checked separately.
 * @example
 * console.log(canonicalComposition({ core: '1.0.0', modules: [] }));
 */
export function canonicalComposition(
  composition: Pick<EngineComposition, 'core' | 'modules'>,
): string {
  return JSON.stringify({
    core: composition.core,
    modules: [...composition.modules]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map(({ id, version }) => ({ id, version })),
  });
}

/**
 * Derive the runtime id from canonical versions and the built runtime digest.
 * Legacy compositions without a digest retain their original version-only id.
 *
 * @param composition Exact runtime versions and build digest.
 * @returns First 16 lowercase hex characters of SHA-256.
 * @example
 * console.log(await compositionId({ core: '1.0.0', modules: [], runtimeDigest: 'a'.repeat(64) }));
 */
export async function compositionId(
  composition: Pick<EngineComposition, 'core' | 'modules' | 'runtimeDigest'>,
): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(
      canonicalComposition(composition) +
        (composition.runtimeDigest === undefined ? '' : `\n${composition.runtimeDigest}`),
    ),
  );
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 16);
}
