/**
 * Minimal transaction-based IndexedDB fake for solo persistence tests.
 *
 * @returns The factory, stored values and quota failure switch.
 */
export function memoryIndexedDB() {
  const databases = new Map<string, Map<string, Map<string, string>>>();
  let failWrites = false;
  const factory = {
    open(name: string) {
      const request: Record<string, unknown> = {};
      setTimeout(() => {
        const fresh = !databases.has(name);
        if (fresh) databases.set(name, new Map());
        const stores = databases.get(name);
        if (!stores) throw new Error('Missing database');
        request.result = {
          createObjectStore(store: string) {
            stores.set(store, new Map());
          },
          close() {},
          transaction(store: string, mode: string) {
            const values = stores.get(store);
            if (!values) throw new Error('Missing object store');
            const pending = new Map(values);
            let tasks = 0;
            const tx: Record<string, unknown> = {};
            tx.abort = () => {
              (tx.onabort as (() => void) | undefined)?.();
            };
            const schedule = (fn: () => void) => {
              tasks++;
              setTimeout(() => {
                try {
                  fn();
                } catch {
                  (tx.onabort as (() => void) | undefined)?.();
                  return;
                }
                tasks--;
                if (tasks !== 0) return;
                if (mode === 'readwrite' && failWrites) {
                  (tx.onabort as (() => void) | undefined)?.();
                } else {
                  if (mode === 'readwrite') stores.set(store, pending);
                  (tx.oncomplete as (() => void) | undefined)?.();
                }
              }, 0);
            };
            tx.objectStore = () => ({
              get(key: string) {
                const result: Record<string, unknown> = {};
                schedule(() => {
                  result.result = pending.get(key);
                  (result.onsuccess as (() => void) | undefined)?.();
                });
                return result;
              },
              put(value: string, key: string) {
                schedule(() => {
                  pending.set(key, value);
                });
              },
            });
            return tx;
          },
        };
        if (fresh) (request.onupgradeneeded as (() => void) | undefined)?.();
        (request.onsuccess as (() => void) | undefined)?.();
      }, 0);
      return request;
    },
  };
  return {
    factory: factory as unknown as IDBFactory,
    databases,
    quotaError() {
      failWrites = true;
    },
  };
}
