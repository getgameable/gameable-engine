/**
 * The structural voice state used by the admission policy.
 *
 * @example
 * ```ts
 * const voice: ConcurrencyVoice = { id: 1, group: 'hit', reserved: false,
 *   fading: false, order: 0, volume: 1, occlusion: 0 };
 * ```
 */
export interface ConcurrencyVoice {
  id: number;
  group: string | number;
  reserved: boolean;
  fading: boolean;
  order: number;
  volume: number;
  occlusion: number;
}

/**
 * Voice admission settings shared with the audio engine.
 *
 * @example
 * ```ts
 * const options: ConcurrencyOptions = { maxVoices: 8, reservedBuses: ['music'] };
 * ```
 */
export interface ConcurrencyOptions {
  /** Maximum admitted non-reserved voices. Defaults to 32; fade tails are excluded. */
  maxVoices?: number;
  /** Per-group limits; missing groups use max 4, stopOldest, and a 30 ms retrigger delay. */
  concurrency?: Record<
    string,
    {
      max: number;
      rule?: 'stopOldest' | 'preventNew' | 'stopQuietest' | 'stopFarthest';
      retriggerMs?: number;
    }
  >;
  /** Protected buses, excluded from maxVoices. Defaults to music and dialogue (voice). */
  reservedBuses?: string[];
}

type Admission<V> =
  | { kind: 'drop' }
  | { kind: 'start'; steal: V[]; reserved: boolean; group: string | number; order: number };

/**
 * Create the voice admission policy, without owning audio nodes or mutating voices.
 * Call noteStarted only after the source successfully starts.
 *
 * @param options Group limits, global cap and protected buses.
 * @returns Admission decisions, retrigger bookkeeping and lifetime counters.
 * @example
 * ```ts
 * const policy = createConcurrency({ maxVoices: 8 });
 * const result = policy.admit({ id: 1, group: 'hit', bus: 'sfx', now: 0,
 *   active: [], distance: () => 0 });
 * if (result.kind === 'start') policy.noteStarted(result.group, 0);
 * ```
 */
export function createConcurrency(options: ConcurrencyOptions = {}) {
  const maxVoices = options.maxVoices ?? 32;
  if (!Number.isInteger(maxVoices) || maxVoices < 0) {
    throw new RangeError('audio: maxVoices must be a non-negative integer');
  }
  for (const limit of Object.values(options.concurrency ?? {})) {
    if (
      !Number.isInteger(limit.max) ||
      limit.max < 0 ||
      !Number.isFinite(limit.retriggerMs ?? 30) ||
      (limit.retriggerMs ?? 30) < 0
    ) {
      throw new RangeError(
        'audio: concurrency requires a non-negative integer max and finite retriggerMs',
      );
    }
  }
  const reservedBuses = new Set(options.reservedBuses ?? ['music', 'dialogue']);
  // Dialogue is the existing voice bus, including calls that use its legacy name.
  if (reservedBuses.has('dialogue')) reservedBuses.add('voice');
  const lastStarts = new Map<string | number, number>();
  let sequence = 0;
  let dropped = 0;
  let stolen = 0;

  /**
   * Select victims without changing the caller's active voices.
   *
   * @param input Incoming sound, active voices and listener distance reader.
   * @returns A drop or the victims and metadata for the new voice.
   */
  function admit<V extends ConcurrencyVoice>(input: {
    id: number;
    group: string | number;
    bus: string;
    now: number;
    active: readonly V[];
    distance: (voice: V) => number;
  }): Admission<V> {
    const { id, group, bus, now, active, distance } = input;
    const victims: V[] = [];
    const limit = options.concurrency?.[group];
    // Expiring deadlines avoid retaining every unique fallback handle forever.
    for (const [key, deadline] of lastStarts) {
      if (deadline <= now) lastStarts.delete(key);
    }
    const last = lastStarts.get(group);
    if (last !== undefined && now < last) {
      dropped += 1;
      return { kind: 'drop' };
    }
    const busName = bus === 'dialogue' ? 'voice' : bus;
    const reserved = reservedBuses.has(busName);
    const rule = limit?.rule ?? 'stopOldest';
    let count = 0;
    let candidate: V | undefined;
    let nonReserved = 0;
    for (const current of active) {
      if (current.fading || current.id === id) continue;
      if (!current.reserved) {
        nonReserved += 1;
      }
      if (current.group !== group) continue;
      count += 1;
      if (current.reserved) continue;
      if (
        !candidate ||
        (rule === 'stopQuietest'
          ? current.volume * (1 - 0.4 * current.occlusion) <
            candidate.volume * (1 - 0.4 * candidate.occlusion)
          : rule === 'stopFarthest'
            ? distance(current) > distance(candidate)
            : current.order < candidate.order)
      )
        candidate = current;
    }
    if (count >= (limit?.max ?? 4)) {
      if (rule === 'preventNew' || !candidate) {
        dropped += 1;
        return { kind: 'drop' };
      }
      victims.push(candidate);
      stolen += 1;
      nonReserved -= 1;
    }
    if (!reserved && nonReserved >= maxVoices) {
      // The group victim may also have been the oldest global voice.
      let oldest: V | undefined;
      for (const current of active) {
        if (
          !current.fading &&
          current !== victims[0] &&
          !current.reserved &&
          current.id !== id &&
          (!oldest || current.order < oldest.order)
        )
          oldest = current;
      }
      if (!oldest) {
        dropped += 1;
        return { kind: 'drop' };
      }
      victims.push(oldest);
      stolen += 1;
    }
    return { kind: 'start', steal: victims, reserved, group, order: sequence++ };
  }

  return {
    admit,
    noteStarted(group: string | number, now: number): void {
      const retriggerMs = options.concurrency?.[group]?.retriggerMs ?? 30;
      if (retriggerMs > 0) lastStarts.set(group, now + retriggerMs / 1000);
    },
    stats() {
      return { dropped, stolen };
    },
  };
}
