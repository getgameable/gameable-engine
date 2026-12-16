/**
 * The `gameable()` Vite plugin.
 *
 * An gameable app needs half a dozen unrelated pieces of Vite configuration
 * before it renders anything, and every one of them fails in a way that looks
 * like something else:
 *
 * | Setting | What goes wrong without it |
 * | --- | --- |
 * | `resolve.conditions: ['gameable-source']` | Workspace packages resolve to an unbuilt `dist/` |
 * | bare `three` aliased to `three/webgpu` | Two three singletons; `instanceof Vector3` is false |
 * | `optimizeDeps.exclude` for the wasm runtimes | esbuild rewrites the emscripten glue and the module never instantiates |
 * | `.wasm` never inlined, served as `application/wasm` | `WebAssembly.instantiateStreaming` refuses the response |
 * | `import.meta.env.GAMEABLE_MODE` | The app cannot tell which sandbox to build |
 * | `dist/guest/**` | The shipped build has no game module |
 *
 * The plugin is deliberately declarative: {@link resolveGameableConfig} is a pure
 * function of the options and the Vite command, and the plugin object is a
 * thin wrapper around it. That is what makes the behaviour testable without
 * starting a dev server.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, posix, resolve as resolvePath } from 'node:path';

import { checkGame, formatDiagnostic } from '@gameable/sdk/check';
import { readGameFiles } from '@gameable/sdk/check/node';

import {
  defaultClientConditions,
  loadEnv,
  transformWithEsbuild,
  type Plugin,
  type HmrContext,
  type ModuleNode,
  type ViteDevServer,
} from 'vite';
import {
  directReloadBoundary,
  directReloadClientSource,
  DIRECT_RELOAD_CLIENT,
  RESOLVED_DIRECT_RELOAD_CLIENT,
} from './directReload';

import {
  ALWAYS_EXCLUDED,
  NEVER_INLINED,
  resolveGameableConfig,
  resolveGameableMode,
  type GameableConfig,
  type GameableEnv,
  type GameableMode,
  type GameableOptions,
} from './config';
import {
  GAME_RUNTIME,
  RESOLVED_GAME_RUNTIME,
  gameRuntimeSource,
  type RuntimeResolveContext,
} from './gameRuntime';
import { buildProvenance } from './buildProvenance';
import { guestSources, guestStatusMiddleware } from './guestStatus';
import { mountTalk, type TalkServer } from './talk';
import { reportRootPaths, type SiteBundle } from './rootPaths';

export { ALWAYS_EXCLUDED, NEVER_INLINED, resolveGameableConfig, resolveGameableMode };
export type { GameableConfig, GameableEnv, GameableMode, GameableOptions };

/**
 * Every file under a directory, as paths relative to it, forward-slashed.
 *
 * @param dir Absolute directory.
 * @param prefix Accumulated relative prefix.
 * @returns Relative paths, sorted for a deterministic bundle.
 */
function walk(dir: string, prefix = ''): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) out.push(...walk(join(dir, entry.name), rel));
    else out.push(rel);
  }
  return out.sort();
}

/** Content types the dev middleware sets explicitly. */
const MIME: Readonly<Record<string, string>> = {
  '.wasm': 'application/wasm',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.ts': 'text/javascript',
};

/**
 * The shape of the Vite plugin object this package produces.
 *
 * Typed structurally rather than as Vite's `Plugin` so the package carries no
 * runtime or type dependency on a particular Vite major; a real Vite accepts
 * it because every member matches.
 */
export interface GameableVitePlugin {
  /** Plugin name, as it appears in Vite's logs. */
  name: string;
  /** Inject the development boundary into modules that declare a game. */
  transform?: Plugin['transform'];
  /** Install the engine runtime before the game's module script. */
  transformIndexHtml?: { order: 'pre'; handler: (html: string) => string };
  /** Resolve the internal development client. */
  resolveId?: (id: string) => string | undefined;
  /** Serve the internal development client. */
  load?: (id: string) => string | undefined | Promise<string | undefined>;
  /** Intercept only registered direct game sources during development. */
  handleHotUpdate?(ctx: HmrContext): Promise<ModuleNode[] | undefined>;
  /** Run before Vite's own resolution, so the alias and conditions win. */
  enforce?: 'pre' | 'post';
  /**
   * Contribute configuration.
   *
   * @param config The user's configuration so far.
   * @param env Vite's command and mode.
   * @param env.command Dev or production build.
   * @param env.mode Vite mode override.
   * @returns A partial configuration Vite deep-merges.
   */
  config?(
    config: Record<string, unknown>,
    env: { command: 'serve' | 'build'; mode?: string },
  ): unknown;
  /**
   * Check authored content before production compilation.
   *
   * @param this Build diagnostics.
   * @param this.warn Report a structured build warning.
   * @param this.error Fail the build with a structured error.
   */
  buildStart?(this: {
    warn(warning: { code: string; message: string }): void;
    error(error: { code: string; message: string }): never;
  }): void;
  /**
   * Record the base Vite resolved, so the guest URL is right under a sub-path.
   *
   * @param config The resolved configuration.
   * @param config.base Resolved public base.
   * @param config.root Absolute project root.
   * @param config.publicDir Resolved public directory, or false.
   */
  configResolved?(config: { base?: string; root?: string; publicDir?: string | false }): void;
  /**
   * Install the dev middlewares.
   *
   * @param server The dev server.
   * @param server.middlewares Connect middleware stack.
   * @param server.middlewares.use Register a middleware.
   */
  configureServer?(server: { middlewares: { use: (fn: DevMiddleware) => void } }): void;
  /**
   * Install the preview server's middlewares (the talk relay).
   *
   * @param server The preview server.
   */
  configurePreviewServer?(server: unknown): void;
  /**
   * Emit the transpiled guest into the build.
   *
   * @param this The Rollup plugin context, for `emitFile`.
   */
  generateBundle?(this: EmitContext): void;
  /**
   * Check final site addresses. Build hooks are never invoked by the dev server.
   *
   * @param this The Rollup diagnostic context.
   * @param this.warn Report a structured build warning.
   * @param this.error Fail the build with a structured error.
   * @param options Output options.
   * @param bundle Final emitted chunks and assets.
   */
  writeBundle?(
    this: {
      warn(warning: { code: string; message: string }): void;
      error(error: { code: string; message: string }): never;
    },
    options: unknown,
    bundle: SiteBundle,
  ): void;
}

/** The slice of a connect middleware the plugin uses. */
export type DevMiddleware = (
  req: { url?: string },
  res: {
    setHeader(name: string, value: string): void;
    statusCode: number;
    end(chunk?: unknown): void;
  },
  next: () => void,
) => void;

/** The slice of the Rollup plugin context the plugin uses. */
export interface EmitContext {
  /**
   * Emit one asset into the build.
   *
   * @param asset The asset descriptor.
   * @param asset.type Asset output kind.
   * @param asset.fileName Path relative to the output directory.
   * @param asset.source Asset contents.
   */
  emitFile(asset: { type: 'asset'; fileName: string; source: Uint8Array | string }): void;
  /**
   * Report a build-time warning.
   *
   * @param message What to say.
   */
  warn(message: string): void;
}

/**
 * The gameable Vite plugin.
 *
 * Add it to `plugins` and the app resolves workspace packages from source,
 * gets exactly one `three`, keeps the wasm runtimes out of the pre-bundle,
 * serves `.wasm` correctly, and learns which sandbox to build through
 * `import.meta.env.GAMEABLE_MODE`.
 *
 * @param options Mode override, guest directory and the opt-outs.
 * @returns A Vite plugin.
 *
 * @example
 * ```ts
 * import { gameable } from 'gameable/vite';
 * import { defineConfig } from 'vite';
 *
 * export default defineConfig({ plugins: [gameable()] });
 * ```
 */
export function gameable(options: GameableOptions = {}): GameableVitePlugin {
  const reload = directReloadBoundary();
  let root = process.cwd();
  let publicDir: string | false | undefined;
  let base = '/';
  let command: 'serve' | 'build' = 'serve';
  let mode: GameableMode | undefined;
  let resolved = resolveGameableConfig(options, { command: 'serve', env: process.env });

  /**
   * Absolute path of the transpiled guest directory.
   *
   * @returns The directory, which may not exist yet.
   */
  function guestDir(): string {
    return resolvePath(root, options.guestDir ?? 'build/guest');
  }

  /**
   * Mount the talk relay when the game asked for it (`talk`).
   *
   * @param server A Vite dev or preview server.
   */
  function talkOn(server: unknown): void {
    if (options.talk === undefined || options.talk === false) return;
    const s = server as TalkServer;
    const envDir = typeof s.config.envDir === 'string' ? s.config.envDir : s.config.root;
    // the key stays on the server: every variable, not only VITE_ ones, and never handed to the page
    const env = { ...loadEnv(s.config.mode, envDir, ''), ...process.env };
    void mountTalk(s, options.talk === true ? {} : options.talk, env).catch((error: unknown) => {
      s.config.logger.error(`gameable: talk could not start: ${(error as Error).message}`);
    });
  }

  return {
    name: 'gameable',
    // Before Vite's own resolve plugin, or the `three` alias never applies.
    enforce: 'pre',

    config(config, env) {
      command = env.command;
      resolved = resolveGameableConfig(options, {
        command: env.command,
        viteMode: env.mode,
        env: process.env,
        base: typeof config.base === 'string' ? config.base : '/',
      });
      mode = resolved.mode;
      return {
        resolve: {
          // A plugin's `resolve.conditions` replaces Vite's defaults (Vite 6+),
          // so keep them: without `browser`, a dependency with a browser build
          // (`ws`, under `@colyseus/sdk`) resolves to its Node build in the page.
          conditions: [...resolved.conditions, ...defaultClientConditions],
          alias: resolved.alias,
          // One `three` for the app and the engine. A game that links the engine from a
          // checkout (`"gameable": "file:..."`, as `create-gameable` writes it there) would
          // otherwise bundle its own copy beside the engine's: its lights would belong to
          // another three than the renderer's, and every lit character would draw black.
          dedupe: resolved.alias.length > 0 ? ['three'] : [],
        },
        optimizeDeps: { exclude: resolved.exclude },
        define: {
          ...resolved.define,
          'import.meta.env.GAMEABLE_DEV_RELOAD': JSON.stringify(
            command === 'serve' && resolved.mode === 'direct',
          ),
        },
        build: {
          // Top-level await in the engine bootstrap; WebGPU is evergreen anyway.
          target: 'esnext',
          // A wasm module inlined as a base64 data URI cannot be streamed, and
          // an engine asset inlined into the entry chunk delays the first frame.
          assetsInlineLimit: (filePath: string): boolean | undefined =>
            NEVER_INLINED.some((extension) => filePath.endsWith(extension)) ? false : undefined,
        },
      };
    },

    configResolved(config) {
      if (typeof config.root === 'string') root = config.root;
      publicDir = config.publicDir;
      base = config.base ?? '/';
      // Keep whatever `config` decided: `configResolved` has no `command`, and
      // re-deriving here would turn every build back into a dev build.
      resolved = resolveGameableConfig(
        { ...options, mode: mode ?? resolved.mode },
        { command: 'serve', env: process.env, base: config.base ?? '/' },
      );
    },

    buildStart() {
      if (command !== 'build' || options.check === 'off') return;
      // A root-absolute address is a bug only in a relocatable build (relative base, how
      // sites publish); it follows the same rootPaths rule as the output scan.
      const rootMode =
        options.rootPaths ?? (base.startsWith('/') || /^https?:/.test(base) ? 'warn' : 'error');
      const diagnostics = checkGame({ files: readGameFiles(root) }).flatMap((d) =>
        d.code !== 'GAMEABLE_RAW_ROOT_URL'
          ? [d]
          : rootMode === 'off'
            ? []
            : [
                {
                  ...d,
                  severity: rootMode === 'error' ? ('error' as const) : ('warning' as const),
                },
              ],
      );
      for (const warning of diagnostics.filter((d) => d.severity === 'warning'))
        this.warn({ code: 'GAMEABLE_CHECK', message: formatDiagnostic(warning) });
      const errors = diagnostics.filter((d) => d.severity === 'error');
      if (!errors.length) return;
      const diagnostic = {
        code: 'GAMEABLE_CHECK',
        message: errors.map(formatDiagnostic).join('\n'),
      };
      if (options.check === 'warn') this.warn(diagnostic);
      else this.error(diagnostic);
    },

    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        if (options.runtime === false || html.includes(GAME_RUNTIME)) return html;
        const script = `\n<script type="module">import '${GAME_RUNTIME}';</script>\n`;
        if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, `$&${script}`);
        const firstScript = html.search(/<script\b/i);
        return firstScript < 0
          ? `${script}${html}`
          : `${html.slice(0, firstScript)}${script}${html.slice(firstScript)}`;
      },
    },

    resolveId(id) {
      if (id === GAME_RUNTIME) return RESOLVED_GAME_RUNTIME;
      if (command === 'serve' && resolved.mode === 'direct' && id === DIRECT_RELOAD_CLIENT)
        return RESOLVED_DIRECT_RELOAD_CLIENT;
    },

    load(id) {
      if (id === RESOLVED_GAME_RUNTIME) return gameRuntimeSource(
          // Vite calls `load` with its plugin context as `this`.
          this as unknown as RuntimeResolveContext,
          join(root, 'index.html'),
        );
      if (command === 'serve' && resolved.mode === 'direct' && id === RESOLVED_DIRECT_RELOAD_CLIENT)
        return directReloadClientSource();
    },

    transform: {
      async handler(code, id, options) {
        // Only the browser module gets the reload hook: the dev server also loads game
        // modules server-side (SSR: rooms, serve), where import.meta.hot does not exist.
        if (command !== 'serve' || resolved.mode !== 'direct' || options?.ssr) return;
        const file = id.split('?')[0].replaceAll('\\', '/');
        if (
          !file.startsWith(`${root.replaceAll('\\', '/')}/src/`) ||
          file.includes('/node_modules/')
        )
          return;
        if (!/\.[cm]?[jt]sx?$/.test(file)) return;
        if (!code.includes('defineGame')) return;
        // Inspect stripped JavaScript, but inject into the original source before
        // Vite's import analysis so the client import is resolved normally.
        const javascript = await transformWithEsbuild(code, file);
        const ast = this.parse(javascript.code);
        const names = new Set<string>();
        for (const statement of ast.body) {
          if (
            statement.type !== 'ImportDeclaration' ||
            !['gameable', '@gameable/sdk'].includes(statement.source.value)
          )
            continue;
          for (const specifier of statement.specifiers) {
            if (
              specifier.type === 'ImportSpecifier' &&
              specifier.imported.type === 'Identifier' &&
              specifier.imported.name === 'defineGame'
            )
              names.add(specifier.local.name);
          }
        }
        if (!names.size) return;
        // An imported SDK defineGame call identifies a game declaration without
        // treating shell files, comments or arbitrary filenames as game entries.
        const declaresGame = (value: unknown): boolean => {
          if (!value || typeof value !== 'object') return false;
          const node = value as Record<string, unknown>;
          if (node.type === 'CallExpression') {
            const callee = node.callee as { type?: string; name?: string };
            if (callee.type === 'Identifier' && names.has(callee.name ?? '')) return true;
          }
          return Object.values(node).some((child) =>
            Array.isArray(child) ? child.some(declaresGame) : declaresGame(child),
          );
        };
        if (!declaresGame(ast)) return;
        return {
          code: `${code}\nimport { registerGame as __gameableRegisterGame } from '${DIRECT_RELOAD_CLIENT}';\n__gameableRegisterGame(import.meta.url);\n`,
          map: null,
        };
      },
    },

    handleHotUpdate(ctx) {
      if (command !== 'serve' || resolved.mode !== 'direct') return Promise.resolve(undefined);
      return reload.update(ctx);
    },

    configureServer(server) {
      if (command === 'serve' && resolved.mode === 'direct' && 'ws' in server)
        reload.register(server as ViteDevServer);
      const dir = guestDir();
      const base = resolved.guestBase;
      // Play Solo's authority runs the built guest even in dev: say when it is stale.
      server.middlewares.use(
        guestStatusMiddleware(() => ({
          guestEntry: join(guestDir(), 'game.js'),
          sources:
            options.guestSources?.map((path) => resolvePath(root, path)) ?? guestSources(root),
        })),
      );

      server.middlewares.use((req, res, next) => {
        const url = req.url ?? '';
        const path = url.split('?')[0];

        // 1. The transpiled guest, straight off disk. It is a build output, so
        //    Vite's module graph must not try to transform it.
        if (path.startsWith(base)) {
          const relative = path.slice(base.length);
          const file = resolvePath(dir, relative);
          // Refuse to escape the guest directory.
          if (file.startsWith(dir) && existsSync(file) && statSync(file).isFile()) {
            res.setHeader('Content-Type', MIME[extname(file)] ?? 'application/octet-stream');
            res.setHeader('Cache-Control', 'no-cache');
            res.end(readFileSync(file));
            return;
          }
        }

        // 2. Anything else ending in .wasm gets the right type, whatever
        //    served it. `instantiateStreaming` rejects every other type.
        if (path.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
        next();
      });
      talkOn(server);
    },

    configurePreviewServer(server) {
      talkOn(server);
    },

    writeBundle(_outputOptions, bundle) {
      // A relative base ('./') is a relocatable build, as every published site is: a
      // root-absolute address there is a bug. An absolute base hosts the site at a fixed
      // path and Vite itself writes '/assets/...', so the default only warns.
      const mode =
        options.rootPaths ?? (base.startsWith('/') || /^https?:/.test(base) ? 'warn' : 'error');
      reportRootPaths(
        root,
        publicDir ?? resolvePath(root, 'public'),
        bundle,
        mode,
        (diagnostic) => {
          if (mode === 'error') this.error(diagnostic);
          else this.warn(diagnostic);
        },
      );
    },

    generateBundle() {
      if (command === 'build')
        this.emitFile({
          type: 'asset',
          fileName: '.gameable/build.json',
          source: JSON.stringify(buildProvenance(root)),
        });
      // Direct builds ship the guest too when there is one: a multiplayer
      // game's Play Solo runs its authority as the wasm guest in every mode.
      const dir = guestDir();
      const files = walk(dir);
      if (files.length === 0) {
        this.warn(
          resolved.mode === 'wasm'
            ? `gameable: no transpiled guest in ${dir}. Run \`npm run build:guest\` before ` +
                '`vite build`, or build in direct mode with GAMEABLE_MODE=direct.'
            : `gameable: no transpiled guest in ${dir}, so this direct build has none. A ` +
                "multiplayer game's Play Solo needs it: run `npm run build:guest` first. A " +
                'single-player game can ignore this.',
        );
        return;
      }
      for (const file of files) {
        this.emitFile({
          type: 'asset',
          fileName: posix.join(resolved.guestOutDir, file),
          source: readFileSync(join(dir, file)),
        });
      }
    },
  };
}
