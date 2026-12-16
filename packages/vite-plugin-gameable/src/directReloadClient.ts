/** Minimal Vite client context; the virtual module owns one listener per page. */
interface ReloadHot {
  send(event: string, data: { url: string }): void;
  on(event: string, callback: (data: { url: string; message: string }) => void): void;
}

/** The direct sandbox hands this to the dev client after guest initialisation. */
interface ReloadGuest {
  snapshot(): Uint8Array;
  restore(state: Uint8Array): void | Promise<void>;
  restart(): void;
}

/**
 * Install the dev/direct reload boundary. Keep this self-contained: the plugin
 * serves the function as a virtual module, absent from production and wasm pages.
 *
 * @param hot Vite's `import.meta.hot`.
 * @param report Optional broken-edit reporter.
 * @returns The game module registration callback.
 */
export function installDirectReloadClient(
  hot: ReloadHot | undefined,
  report?: (message: string) => void,
): (url: string) => void {
  if (!hot) return () => {};
  const diagnostic = (code: string, message: string, severity = 'warn') => {
    window.dispatchEvent(
      new CustomEvent('gameable:diagnostic', {
        detail: {
          severity,
          phase: 'guest',
          code,
          source: '@gameable/vite-plugin-gameable',
          message,
        },
      }),
    );
  };
  const restarted = () => {
    diagnostic('GAMEABLE_RELOAD_RESTARTED', 'Your game restarted after the change.');
  };
  const key = `gameable:reload:${new URL(window.location.href).pathname}`;
  const games = new Set<string>();
  let pending = false;
  let guest: ReloadGuest | undefined;
  window.addEventListener('gameable:direct-guest', (event) => {
    guest = (event as CustomEvent<ReloadGuest>).detail;
    let restoring = false;
    try {
      const saved = window.sessionStorage.getItem(key);
      if (saved === null) return;
      // Consume before parsing/restoring: a bad record must never cause a boot loop.
      window.sessionStorage.removeItem(key);
      const record = JSON.parse(saved) as { time: number; bytes: number[] };
      const age = Date.now() - record.time;
      if (!Number.isFinite(age) || age < 0 || age >= 60_000) {
        restarted();
        return;
      }
      if (
        !Array.isArray(record.bytes) ||
        !record.bytes.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
      )
        throw new Error('Invalid reload snapshot');
      restoring = true;
      const restored = guest.restore(new Uint8Array(record.bytes));
      const success = () => {
        diagnostic('GAMEABLE_RELOADED', 'Kept your game running across the change.', 'info');
      };
      if (restored)
        void restored.then(success, () => {
          try {
            guest?.restart();
          } catch {
            /* Recovery must never block boot. */
          }
          restarted();
        });
      else success();
    } catch {
      // Cross-build restore can fail after writing stores. Reinitialise before
      // returning to the loop, without poisoning the sandbox's trap latch.
      if (restoring) {
        try {
          guest.restart();
        } catch {
          // Reload recovery must not turn an init failure into a blocked boot.
        }
      }
      restarted();
    }
  });
  hot.on('gameable:reload-failed', ({ url, message }) => {
    pending = false;
    if (games.has(url)) {
      if (report) report(message);
      else
        diagnostic(
          'GAMEABLE_RELOAD_KEPT_OLD_CODE',
          `Your change did not load, so the game kept running the previous version: ${message}`,
          'error',
        );
    }
  });
  hot.on('gameable:reload-ready', ({ url }) => {
    if (games.has(url)) pending = true;
  });
  hot.on('vite:beforeUpdate', () => {
    pending = false;
  });
  hot.on('vite:beforeFullReload', () => {
    if (!pending || !guest) return;
    pending = false;
    try {
      window.sessionStorage.setItem(
        key,
        JSON.stringify({ time: Date.now(), bytes: Array.from(guest.snapshot()) }),
      );
    } catch {
      restarted();
    }
  });
  return (url) => {
    const path = new URL(url, window.location.href).pathname;
    games.add(path);
    hot.send('gameable:guest', { url: path });
  };
}
