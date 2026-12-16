/** Engine page runtime, shared by development and production builds. */
export const GAME_RUNTIME = 'virtual:gameable-runtime';
export const RESOLVED_GAME_RUNTIME = '\0virtual:gameable-runtime';

/** The entry points that export `installGameRuntime`, in the order a game reaches them. */
const CORE_ENTRIES = ['gameable/core', '@gameable/core'] as const;

/** The slice of Vite's plugin context the runtime module needs. */
export interface RuntimeResolveContext {
  resolve(source: string, importer?: string): Promise<{ id: string } | null>;
  warn(message: string): void;
}

/**
 * The runtime module's source: it imports the core the game itself resolves (one copy, one card),
 * and is empty, with one build warning, in a project that has no core at all.
 *
 * @param context Vite's plugin context.
 * @param importer The page the runtime is injected into (resolution starts from the game's root).
 */
export async function gameRuntimeSource(
  context: RuntimeResolveContext,
  importer: string,
): Promise<string> {
  for (const entry of CORE_ENTRIES) {
    if (await context.resolve(entry, importer))
      return `import { installGameRuntime } from '${entry}';\ninstallGameRuntime();\n`;
  }
  context.warn(
    'gameable: this project has no gameable/core, so the engine runtime (failure screens) is not installed',
  );
  return 'export {};\n';
}
