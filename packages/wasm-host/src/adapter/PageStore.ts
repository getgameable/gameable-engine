/** Solo documents, loaded before the first guest tick and written in ordered IDB transactions. */
import type { GameEvent } from '@gameable/sdk';
import { emitDiagnostic } from './diagnostic';

interface SaveEnvelope {
  schemaVersion: number;
  payload: unknown;
  backups?: Record<string, unknown>;
}

/**
 * @param value Stored JSON.
 * @returns The SDK envelope, or undefined for legacy documents.
 */
function envelope(value: unknown): SaveEnvelope | undefined {
  return value !== null &&
    typeof value === 'object' &&
    'schemaVersion' in value &&
    Number.isInteger(value.schemaVersion) &&
    'payload' in value
    ? (value as SaveEnvelope)
    : undefined;
}

/** Internal page store; JSON is kept in memory even when durable writes fail. */
export class PageStore {
  readonly values = new Map<string, string>();
  readonly ready: Promise<void>;
  private db: IDBDatabase | null = null;
  private tail: Promise<void> = Promise.resolve();

  /**
   * @param gameId Stable game identity.
   * @param events Guest boot event queue.
   * @param player Solo seat.
   */
  constructor(gameId: string, events: GameEvent[], player: number) {
    this.ready = this.open(gameId)
      .then(async () => {
        await this.read('game', '#game');
        await this.read('players', String(player));
      })
      .catch(() => {
        this.db?.close();
        this.db = null; // A failed load must never let defaults overwrite unread saves.
        this.failed();
      })
      .then(() => {
        const game = this.values.get('#game');
        const doc = this.values.get(String(player));
        let payload: unknown = null;
        try {
          if (doc !== undefined) payload = JSON.parse(doc) as unknown;
        } catch {
          this.db?.close();
          this.db = null;
          this.failed();
        }
        if (game !== undefined) events.push({ tag: 'game-data', val: { data: game } });
        events.push({
          tag: 'player-joined',
          val: {
            player,
            name: 'Player',
            data: JSON.stringify({ doc: payload, savedAt: null, now: Date.now() }),
          },
        });
      });
  }

  /**
   * @param player Solo seat.
   * @param data Document JSON.
   */
  savePlayer(player: number, data: string): void {
    this.save('players', String(player), data);
  }
  /** @param data Game document JSON. */
  saveGame(data: string): void {
    this.save('game', '#game', data);
  }
  /** @returns Completion of pending durable writes. */
  flushed(): Promise<void> {
    return this.tail;
  }

  /**
   * @param gameId Database identity.
   * @returns Open completion.
   */
  private open(gameId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(`gameable:${gameId}`, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('players');
        request.result.createObjectStore('game');
      };
      request.onsuccess = () => {
        this.db = request.result;
        this.db.onversionchange = () => this.db?.close();
        resolve();
      };
      request.onerror = () => {
        reject(new Error('IndexedDB open failed'));
      };
      request.onblocked = () => {
        reject(new Error('IndexedDB open blocked'));
      };
    });
  }

  /**
   * @param store Object store.
   * @param key Document key.
   * @returns Stored JSON.
   */
  private read(store: string, key: string): Promise<string | undefined> {
    return new Promise((resolve, reject) => {
      if (!this.db) {
        resolve(undefined);
        return;
      }
      const tx = this.db.transaction(store, 'readonly');
      const request = tx.objectStore(store).get(key);
      tx.oncomplete = () => {
        const value = request.result as string | undefined;
        if (value !== undefined) this.values.set(key, value);
        resolve(value);
      };
      tx.onabort = tx.onerror = () => {
        reject(new Error('IndexedDB read failed'));
      };
    });
  }

  /**
   * @param store Object store.
   * @param key Document key.
   * @param data JSON, copied by value.
   */
  private save(store: string, key: string, data: string): void {
    this.values.set(key, data);
    this.tail = this.tail
      .then(() => this.ready)
      .then(
        () =>
          new Promise<void>((resolve, reject) => {
            if (!this.db) {
              reject(new Error('IndexedDB unavailable'));
              return;
            }
            const tx = this.db.transaction(store, 'readwrite');
            const docs = tx.objectStore(store);
            // The read and write share a transaction: another tab cannot interleave a newer save.
            const read = docs.get(key);
            read.onsuccess = () => {
              try {
                const previous = read.result as string | undefined;
                const incoming = envelope(JSON.parse(data) as unknown);
                const old =
                  previous === undefined ? undefined : envelope(JSON.parse(previous) as unknown);
                if (
                  old?.schemaVersion !== undefined &&
                  (incoming?.schemaVersion ?? 1) < old.schemaVersion
                ) {
                  emitDiagnostic({
                    code: 'GAMEABLE_SAVE_FROM_NEWER_BUILD',
                    severity: 'error',
                    phase: 'runtime',
                    source: '@gameable/wasm-host',
                    message: 'A newer save was retained.',
                  });
                  return;
                }
                for (const [version, backup] of Object.entries(incoming?.backups ?? {}))
                  docs.put(JSON.stringify(backup), `${key}.bak.${version}`);
                docs.put(data, key);
              } catch {
                tx.abort();
              }
            };
            tx.oncomplete = () => {
              resolve();
            };
            tx.onabort = tx.onerror = () => {
              reject(new Error('IndexedDB write failed'));
            };
          }),
      )
      .catch(() => {
        this.failed();
      });
  }

  /** Report storage failures without throwing into gameplay. */
  private failed(): void {
    emitDiagnostic({
      code: 'GAMEABLE_SAVE_FAILED',
      severity: 'error',
      phase: 'runtime',
      source: '@gameable/wasm-host',
      message: 'Solo save storage failed; the in-memory document is retained.',
    });
  }
}
