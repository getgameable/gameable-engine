/**
 * What the page and the motion sets' thread say to each other (`./motionWorker.ts`,
 * `./motionSets.ts`), and how a set and a table are handed across: as the arrays
 * themselves, not copies, wherever the sender no longer needs them.
 */
import {
  GETUP_MODULE,
  type MotionData,
  type MotionRigSnapshot,
  type MotionTable,
  type MotionTableOptions,
} from '@gameable/animation';

/** What the page asks of the thread. */
export type MotionWorkerRequest =
  | {
      id: number;
      kind: 'read';
      /** What the page calls this reading of the file (its address, and which modules). */
      key: string;
      /**
       * The files' bytes, handed over: one set, or a character's own set first and the
       * shared set it is laid over second.
       */
      parts: ArrayBuffer[];
      /** Only these modules' takes (a binary set); absent: all of them. */
      modules?: readonly string[];
    }
  | {
      id: number;
      kind: 'table';
      key: string;
      /** The little of the character's rig a table reads, taken at rest. */
      rig: MotionRigSnapshot;
      /**
       * The table builder's own words (`buildMotionTable`'s options: how a walk is stood on
       * the floor), when the game states one. Absent: none is stated, and the message and
       * the table are what they always were.
       */
      options?: MotionTableOptions;
    }
  | { id: number; kind: 'forget'; key: string };

/** What the thread answers. */
export interface MotionWorkerAnswer {
  id: number;
  ok: boolean;
  error?: string;
  /** `read`: the packed set, what its file says in words, which form it was, and the milliseconds it took. */
  data?: MotionData;
  source?: unknown;
  binary?: boolean;
  ms?: number;
  /** `table`: the table, without its set (the page has the set already). */
  table?: Omit<MotionTable, 'data'>;
}

/**
 * Every array buffer under a value (a few levels down: a table, its gaits, its tree), once each.
 *
 * @param value What is about to be sent.
 * @param keep Buffers that stay with the sender.
 * @returns The buffers to hand over.
 */
function buffersOf(value: unknown, keep: ReadonlySet<ArrayBufferLike>): Transferable[] {
  const found = new Set<ArrayBufferLike>();
  const walk = (each: unknown, depth: number): void => {
    if (each === null || typeof each !== 'object') return;
    if (ArrayBuffer.isView(each)) {
      if (!keep.has(each.buffer)) found.add(each.buffer);
      return;
    }
    if (depth >= 4) return;
    if (Array.isArray(each)) {
      // (lists of plain records: the stands, the bands; nothing to hand over in a long list)
      if (each.length <= 64) for (const item of each) walk(item, depth + 1);
      return;
    }
    for (const item of Object.values(each)) walk(item, depth + 1);
  };
  walk(value, 0);
  return [...found].filter((buffer): buffer is ArrayBuffer => buffer instanceof ArrayBuffer);
}

/**
 * A packed set, ready to send.
 *
 * @param data The set.
 * @param copy Keep the sender's arrays (the receiver gets copies); else they are handed over.
 * @returns What to post, and the buffers handed over with it.
 */
export function takeMotionData(
  data: MotionData,
  copy: boolean,
): { value: MotionData; transfer: Transferable[] } {
  return { value: data, transfer: copy ? [] : buffersOf(data, new Set()) };
}

/**
 * A table, ready to send without its set: every array of its own is handed over.
 *
 * @param table The table; the sender must not read it again.
 * @returns What to post, and the buffers handed over with it.
 */
export function takeMotionTable(table: MotionTable): {
  value: Omit<MotionTable, 'data'>;
  transfer: Transferable[];
} {
  const { data, ...rest } = table;
  // (the set's own arrays stay: other tables are built from them)
  const keep = new Set<ArrayBufferLike>();
  for (const each of Object.values(data)) if (ArrayBuffer.isView(each)) keep.add(each.buffer);
  return { value: rest, transfer: buffersOf(rest, keep) };
}

/**
 * A table as received, joined to the set the receiver holds.
 *
 * @param table What arrived.
 * @param data The receiver's own copy of the set.
 * @returns The table.
 */
export function giveMotionTable(table: Omit<MotionTable, 'data'>, data: MotionData): MotionTable {
  return { ...table, data };
}

/**
 * A character's own set laid over the shared one: every take of the first, and of each
 * later set only the takes of the parts (modules) no earlier set carries. What the files
 * say in words is the last set's (the shared one's), under the first one's name.
 *
 * @param sources The sets as their files state them, the character's own first.
 * @returns One set.
 */
export function overlayMotionSources<T extends { takes: readonly { module?: string }[] }>(
  sources: readonly T[],
): T {
  if (sources.length === 1) return sources[0];
  const carried = new Set<string>();
  const takes: { module?: string }[] = [];
  for (const source of sources) {
    const own = new Set<string>();
    for (const take of source.takes) {
      const part = typeof take.module === 'string' ? take.module : '';
      if (carried.has(part)) continue;
      own.add(part);
      takes.push(take);
    }
    for (const part of own) carried.add(part);
  }
  const first = sources[0] as T & { name?: unknown; set?: unknown };
  return {
    ...sources[sources.length - 1],
    ...(first.name !== undefined ? { name: first.name } : {}),
    ...(first.set !== undefined ? { set: first.set } : {}),
    takes,
  };
}

/**
 * A set as it is read for getting about: without its get-ups (the takes of a body rising
 * from the floor: its `getups` part), unless that part is asked for by name. A body lying
 * still is no place for a search to stand, and a get-up is played only when asked.
 *
 * @param source The set as its file states it.
 * @param modules The parts asked for; absent: the set as a whole.
 * @returns The same set, or one without those takes.
 */
export function withoutGetUps<T extends { takes: readonly { module?: string }[] }>(
  source: T,
  modules: readonly string[] | undefined,
): T {
  if (modules !== undefined || !source.takes.some((take) => take.module === GETUP_MODULE))
    return source;
  return { ...source, takes: source.takes.filter((take) => take.module !== GETUP_MODULE) };
}

/**
 * What a set's file says outside its per-frame numbers (its name, its modules, what it
 * stands on, its actions, each take's own words: its module, its ranges, its object): what
 * is kept of the file itself once it is packed.
 *
 * @param source The set as its file states it.
 * @returns The same without any take's per-frame tracks.
 */
export function describeMotionSource(source: unknown): unknown {
  if (source === null || typeof source !== 'object') return null;
  const { takes, ...rest } = source as { takes?: unknown } & Record<string, unknown>;
  const perFrame = (value: unknown, frames: number): boolean =>
    ArrayBuffer.isView(value) ||
    (Array.isArray(value) && value.length === frames && typeof value[0] === 'number');
  return {
    ...rest,
    takes: (Array.isArray(takes) ? takes : []).map((take: unknown) => {
      const words: Record<string, unknown> = {};
      if (take === null || typeof take !== 'object') return words;
      const frames = Number((take as { frames?: unknown }).frames);
      for (const [key, value] of Object.entries(take as Record<string, unknown>)) {
        if (key === 'bones' || key === 'root' || perFrame(value, frames)) continue;
        if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
          const group = Object.values(value as Record<string, unknown>);
          if (group.length > 0 && group.every((each) => perFrame(each, frames))) continue;
        }
        words[key] = value;
      }
      return words;
    }),
  };
}
