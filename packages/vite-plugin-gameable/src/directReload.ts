import { resolve } from 'node:path';
import type { HmrContext, ModuleNode, ViteDevServer } from 'vite';
import { installDirectReloadClient } from './directReloadClient';

export const DIRECT_RELOAD_CLIENT = 'virtual:gameable-direct-reload';
export const RESOLVED_DIRECT_RELOAD_CLIENT = `\0${DIRECT_RELOAD_CLIENT}`;

/** A browser module shared by the injected game entries. */
export function directReloadClientSource(): string {
  return `export const registerGame = (${installDirectReloadClient.toString()})(import.meta.hot);`;
}

/** Game entries register after evaluation; only their reachable game sources are intercepted. */
export function directReloadBoundary() {
  const roots = new Map<string, string>();
  return {
    register(server: ViteDevServer) {
      // The page sends this; treat its payload as untrusted shape.
      server.ws.on('gameable:guest', (data: unknown) => {
        const { url, shell } = (data ?? {}) as { url?: unknown; shell?: unknown };
        if (typeof url === 'string') roots.set(url, typeof shell === 'string' ? shell : '');
      });
    },
    async update(ctx: HmrContext): Promise<ModuleNode[] | undefined> {
      const affected: string[] = [];
      const invalidate = new Set<ModuleNode>();
      const base = ctx.server.config.base;
      const graphUrl = (url: string): string => {
        const path = url.split('?')[0];
        return base !== '/' && path.startsWith(base) ? `/${path.slice(base.length)}` : path;
      };
      const src = `${resolve(ctx.server.config.root, 'src').replaceAll('\\', '/')}/`;
      const page = (node: ModuleNode, shell: string): boolean =>
        graphUrl(node.url) === graphUrl(shell) ||
        [...node.importers].some((parent) => parent.url.split('?')[0].endsWith('.html'));
      const eligible = (node: ModuleNode, shell: string): boolean => {
        const file = node.file?.replaceAll('\\', '/');
        return (
          file !== undefined &&
          file.startsWith(src) &&
          !file.includes('/node_modules/') &&
          !page(node, shell)
        );
      };
      for (const [url, shell] of roots) {
        const root = await ctx.server.moduleGraph.getModuleByUrl(graphUrl(url));
        if (!root || !eligible(root, shell)) continue;
        const visited = new Set<ModuleNode>();
        const pending = [root];
        while (pending.length) {
          const node = pending.pop();
          if (!node) break;
          if (visited.has(node) || page(node, shell)) continue;
          visited.add(node);
          pending.push(...node.importedModules);
        }
        const sources = [...visited].filter((node) => eligible(node, shell));
        if (!sources.some((node) => node.file === ctx.file)) continue;
        affected.push(url);
        // Only changed modules and their importers need a new URL. Re-evaluating
        // unrelated declarations can itself change shared game state.
        for (const node of sources) {
          if (node.file === ctx.file) invalidate.add(node);
        }
        invalidate.add(root);
      }
      if (!affected.length) return undefined;
      // Check the edit on the server, without running any game code: transforming the
      // changed module parses it and resolves its imports. (Re-importing it in the page
      // would evaluate it, and defineActor rejects a class name registered twice, so a
      // correct edit could look broken.) A broken edit: keep the running game and tell
      // the page why. A good edit: Vite's normal handling (a full page reload).
      try {
        for (const node of invalidate) {
          if (node.file !== ctx.file) continue;
          ctx.server.moduleGraph.invalidateModule(node);
          await ctx.server.transformRequest(node.url);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        for (const url of affected)
          ctx.server.ws.send({
            type: 'custom',
            event: 'gameable:reload-failed',
            data: { url, message: message.split('\n')[0].slice(0, 500) },
          });
        return [];
      }
      for (const url of affected)
        ctx.server.ws.send({
          type: 'custom',
          event: 'gameable:reload-ready',
          data: { url },
        });
      return undefined;
    },
  };
}
