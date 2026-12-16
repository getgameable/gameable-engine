/** Version handling for persisted documents; absent configuration preserves legacy JSON. */
import type { GameSpec } from '../defineGame';

interface Envelope {
  schemaVersion: number;
  payload: unknown;
  backups?: Record<string, unknown>;
}

/**
 * @param value Stored JSON.
 * @returns Whether it is a versioned save.
 */
function enveloped(value: unknown): value is Envelope {
  return (
    value !== null &&
    typeof value === 'object' &&
    'schemaVersion' in value &&
    Number.isInteger(value.schemaVersion) &&
    'payload' in value
  );
}

/** Internal schema state, including write locks for refused documents. */
export class SaveSchema {
  private readonly migrated = new Set<string>();
  private readonly blocked = new Set<string>();
  private readonly backups = new Map<string, Record<string, unknown>>();

  /**
   * @param spec Optional save policy.
   * @param report Guest diagnostic sink.
   */
  constructor(
    private readonly spec: GameSpec['save'],
    private readonly report: (message: string) => void,
  ) {}

  /** Clear per-run locks and backups. */
  reset(): void {
    this.migrated.clear();
    this.blocked.clear();
    this.backups.clear();
  }

  /**
   * @param key Document identity.
   * @param value Stored JSON.
   * @returns Game payload or null on refusal.
   */
  load(key: string, value: unknown): unknown {
    this.migrated.delete(key);
    this.blocked.delete(key);
    this.backups.delete(key);
    if (!this.spec || value === null) return value;
    const envelope = enveloped(value) ? value : undefined;
    const version = envelope?.schemaVersion ?? 1;
    if (version > this.spec.version) {
      this.blocked.add(key);
      this.report('GAMEABLE_SAVE_FROM_NEWER_BUILD: save schema is newer than this game');
      return null;
    }
    let payload = envelope ? envelope.payload : value;
    if (envelope?.backups) this.backups.set(key, envelope.backups);
    if (version === this.spec.version) return payload;
    try {
      // Migrations may mutate their argument. Preserve the original independently.
      payload = JSON.parse(JSON.stringify(payload)) as unknown;
      for (let next = version + 1; next <= this.spec.version; next++) {
        const migrate = this.spec.migrate?.[next];
        if (!migrate) throw new Error(`missing migration ${String(next)}`);
        payload = migrate(payload);
      }
      this.migrated.add(key);
      this.backups.set(key, { ...envelope?.backups, [`v${String(version)}`]: value });
      return payload;
    } catch {
      this.blocked.add(key);
      this.report('GAMEABLE_SAVE_FAILED: save migration failed; original retained');
      return null;
    }
  }

  /**
   * @param key Document identity.
   * @returns Whether load upgraded it.
   */
  upgraded(key: string): boolean {
    return this.migrated.has(key);
  }

  /**
   * @param key Document identity.
   * @returns Whether saving is safe.
   */
  writable(key: string): boolean {
    return !this.blocked.has(key);
  }

  /**
   * @param key Document identity.
   * @param payload Game JSON.
   * @returns Stored JSON.
   */
  wrap(key: string, payload: unknown): unknown {
    if (!this.spec) return payload;
    return { schemaVersion: this.spec.version, payload, backups: this.backups.get(key) };
  }
}
