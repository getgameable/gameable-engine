/**
 * Resolve template dependencies to exact release pins, checkout links, or npm
 * archives. Each scoped package has its own version in the release manifest.
 */
import { relativeSpecifier, toPosix } from './paths.js';

/** How engine dependencies are pointed at the engine. */
export type LinkMode = 'file' | 'semver' | 'packed';

/** Everything {@link engineDependency} needs to decide. */
export interface VersionContext {
  /** Registry pins, checkout links, or packed archives. */
  readonly mode: LinkMode;
  /** Legacy umbrella version for callers without a release manifest. */
  readonly version: string;
  /** Exact versions from the release manifest. */
  readonly versions?: Readonly<Partial<Record<string, string>>>;
  /** The engine repository root, required in `file` mode. */
  readonly repoRoot?: string;
  /** Directory containing npm-pack tarballs, required in packed mode. */
  readonly packagesDir?: string;
  /** Absolute path to the game being created, for relative `file:` links. */
  readonly gameDir: string;
}

/** Dependency specifiers that mean "the copy in this workspace". */
const WORKSPACE_SPECS = new Set(['0.0.0', '*', 'workspace:*', 'workspace:^', 'workspace:~']);

/**
 * Recognise scoped engine packages and the compatibility umbrella.
 *
 * @param name A dependency name.
 * @returns Whether this dependency belongs to the engine.
 */
export function isEnginePackage(name: string): boolean {
  return (
    name === 'gameable' ||
    (name.startsWith('@gameable/') && !name.startsWith('@gameable/template-'))
  );
}

/**
 * The version specifier a generated game should use for one dependency.
 *
 * Third-party pins and explicit legacy umbrella versions are preserved.
 * Scoped dependencies use the release manifest's exact package versions.
 *
 * @param name The dependency name.
 * @param spec What the template declared.
 * @param ctx Publishing mode, version and paths.
 * @returns The specifier to write into the game's `package.json`.
 */
export function engineDependency(name: string, spec: string, ctx: VersionContext): string {
  if (!isEnginePackage(name)) return spec;

  if (ctx.mode === 'semver' && ctx.versions !== undefined && ctx.versions[name] === undefined) {
    throw new Error(
      `No release version for ${name}; this template requires a checkout or supplied archives`,
    );
  }
  const pin =
    ctx.versions?.[name] ??
    (name === 'gameable' ? ctx.version : spec === '0.0.0' ? spec : undefined);
  const version = name !== 'gameable' ? (pin ?? spec) : WORKSPACE_SPECS.has(spec) ? pin : spec;
  if (version === undefined || (WORKSPACE_SPECS.has(version) && version !== '0.0.0'))
    throw new Error(`No release version for ${name}`);

  if (ctx.mode === 'packed') {
    if (ctx.packagesDir === undefined) throw new Error('packed mode requires packagesDir');
    const archive = `${name.replace('@', '').replace('/', '-')}-${version}.tgz`;
    return `file:${relativeSpecifier(toPosix(ctx.gameDir), `${toPosix(ctx.packagesDir)}/${archive}`)}`;
  }
  if (name === 'gameable' && !WORKSPACE_SPECS.has(spec)) return spec;

  if (ctx.mode === 'file' && ctx.repoRoot !== undefined) {
    return `file:${relativeSpecifier(toPosix(ctx.gameDir), `${toPosix(ctx.repoRoot)}/packages/${name.replace('@gameable/', '')}`)}`;
  }

  return version;
}

/**
 * Rewrite every dependency block of a template's `package.json`.
 *
 * @param pkg The parsed manifest. Not mutated.
 * @param ctx Publishing mode, version and paths.
 * @returns A new manifest with engine dependencies rewritten.
 */
export function rewriteDependencies(
  pkg: Readonly<Record<string, unknown>>,
  ctx: VersionContext,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...pkg };
  for (const block of [
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ]) {
    const deps = pkg[block];
    if (typeof deps !== 'object' || deps === null) continue;
    const rewritten: Record<string, string> = {};
    for (const [name, spec] of Object.entries(deps as Record<string, unknown>)) {
      rewritten[name] = typeof spec === 'string' ? engineDependency(name, spec, ctx) : String(spec);
    }
    out[block] = rewritten;
  }
  return out;
}

/**
 * Build the game's own `package.json` from the template's.
 *
 * Everything that only makes sense inside the monorepo is dropped: the
 * workspace `private` flag, the `files` allow-list, and any `workspaces` key a
 * template might have inherited.
 *
 * @param template The template's parsed manifest.
 * @param name The new game's package name.
 * @param ctx Publishing mode, version and paths.
 * @returns The manifest to write, pretty-printed by the caller.
 */
export function gamePackageJson(
  template: Readonly<Record<string, unknown>>,
  name: string,
  ctx: VersionContext,
): Record<string, unknown> {
  const rewritten = rewriteDependencies(template, ctx);
  delete rewritten.files;
  delete rewritten.workspaces;
  delete rewritten.publishConfig;
  if (ctx.mode === 'packed' && ctx.versions !== undefined) {
    // Archive dependencies still declare registry versions for their own
    // dependencies. Keep those transitive edges inside the supplied pack set.
    const overrides = { ...(rewritten.overrides as Record<string, unknown> | undefined) };
    for (const name of Object.keys(ctx.versions)) {
      if (!isEnginePackage(name)) continue;
      overrides[name] = engineDependency(name, '*', ctx);
    }
    for (const block of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      for (const [name, spec] of Object.entries(
        (rewritten[block] ?? {}) as Record<string, string>,
      )) {
        if (isEnginePackage(name)) overrides[name] = spec;
      }
    }
    rewritten.overrides = overrides;
  }
  // The game is the author's own work: the engine's licence is not theirs to inherit.
  delete rewritten.license;
  return {
    ...rewritten,
    name,
    version: '0.1.0',
    private: true,
    type: 'module',
  };
}
