/**
 * A trace: one run of a game, step by step, by a person or by the agent.
 *
 * Each step keeps the observation, the action (one class per head), and the
 * raw input (keys held, the mouse) so the run can be replayed exactly with
 * the same seed. Events are kept beside the steps.
 *
 * The bytes ({@link encodeTrace}): a 4-byte magic `GPT1`, a little-endian u32
 * header length, the header as UTF-8 JSON, padding to 4 bytes, then the step
 * arrays one after another: observations (f32 × obsSize), actions
 * (u8 × ACTION_SIZE, padded to 4), keys (u32 × KEY_WORDS), mouse (f32 × 2: dx,
 * dy), buttons (u8, padded to 4). `gzipTrace` wraps them for upload.
 */
import { KEY_WORDS } from '@gameable/sdk/keycodes';

import type { PlaytestEvent } from './events';
import { ACTION_SIZE, OBS_SIZE, OBS_VERSION } from './schema';

/** Who played a trace. */
export type TraceKind = 'human' | 'agent' | 'pilot' | 'replay';

/** What a trace says about itself. */
export interface TraceHeader {
  /** Format version: 1. */
  version: number;
  /** The observation layout's version. */
  obsVersion: number;
  /** Floats per observation. */
  obsSize: number;
  /** Who played. */
  kind: TraceKind;
  /** The run's seed, when the page knows it. */
  seed: number;
  /** When it started, ISO time. */
  startedAt: string;
  /** Steps a second. */
  hz: number;
  /** Steps recorded. */
  steps: number;
  /** What happened. */
  events: PlaytestEvent[];
  /** Whatever the page adds: the game, the engine commit, the template. */
  meta: Record<string, string>;
}

/** A trace in memory. */
export interface Trace {
  /** What it says about itself. */
  header: TraceHeader;
  /** `steps × obsSize`. */
  obs: Float32Array;
  /** `steps × ACTION_SIZE`. */
  actions: Uint8Array;
  /** `steps × KEY_WORDS`. */
  keys: Uint32Array;
  /** `steps × 2`: mouse dx, dy. */
  mouse: Float32Array;
  /** `steps`: mouse buttons. */
  buttons: Uint8Array;
}

const MAGIC = 0x31545047; // 'GPT1', little-endian

/**
 * Grows a trace one step at a time. Its arrays double when full, so a step
 * allocates nothing in the steady state.
 *
 * @example
 * ```ts
 * const recorder = new TraceRecorder('human', { game: 'platformer' });
 * recorder.push(observer.obs, action, input.down, input.mouse.dx, input.mouse.dy, input.mouse.buttons);
 * const trace = recorder.finish();
 * ```
 */
export class TraceRecorder {
  /** Steps so far. */
  steps = 0;
  /** What happened so far. */
  readonly events: PlaytestEvent[] = [];
  private capacity = 1024;
  private obs = new Float32Array(this.capacity * OBS_SIZE);
  private actions = new Uint8Array(this.capacity * ACTION_SIZE);
  private keys = new Uint32Array(this.capacity * KEY_WORDS);
  private mouse = new Float32Array(this.capacity * 2);
  private buttons = new Uint8Array(this.capacity);
  private readonly startedAt = new Date().toISOString();

  /**
   * @param kind Who is playing.
   * @param meta What the page adds.
   * @param seed The run's seed.
   * @param hz Steps a second.
   */
  constructor(
    readonly kind: TraceKind,
    private readonly meta: Record<string, string> = {},
    private readonly seed = 0,
    private readonly hz = 60,
  ) {}

  /**
   * Keep one step.
   *
   * @param obs The observation.
   * @param action One class per head.
   * @param keys Keys held.
   * @param dx Mouse x movement.
   * @param dy Mouse y movement.
   * @param buttons Mouse buttons.
   */
  push(
    obs: Float32Array,
    action: Uint8Array,
    keys: Uint32Array,
    dx: number,
    dy: number,
    buttons: number,
  ): void {
    if (this.steps === this.capacity) this.grow();
    const i = this.steps;
    this.obs.set(obs, i * OBS_SIZE);
    this.actions.set(action.subarray(0, ACTION_SIZE), i * ACTION_SIZE);
    this.keys.set(keys.subarray(0, KEY_WORDS), i * KEY_WORDS);
    this.mouse[i * 2] = dx;
    this.mouse[i * 2 + 1] = dy;
    this.buttons[i] = buttons;
    this.steps = i + 1;
  }

  /**
   * @returns The trace so far, trimmed to the steps kept. The recorder can go on.
   */
  finish(): Trace {
    const n = this.steps;
    return {
      header: {
        version: 1,
        obsVersion: OBS_VERSION,
        obsSize: OBS_SIZE,
        kind: this.kind,
        seed: this.seed,
        startedAt: this.startedAt,
        hz: this.hz,
        steps: n,
        events: this.events.slice(),
        meta: { ...this.meta },
      },
      obs: this.obs.slice(0, n * OBS_SIZE),
      actions: this.actions.slice(0, n * ACTION_SIZE),
      keys: this.keys.slice(0, n * KEY_WORDS),
      mouse: this.mouse.slice(0, n * 2),
      buttons: this.buttons.slice(0, n),
    };
  }

  /** Double every array. */
  private grow(): void {
    this.capacity *= 2;
    this.obs = grown(this.obs, this.capacity * OBS_SIZE);
    this.actions = grown(this.actions, this.capacity * ACTION_SIZE);
    this.keys = grown(this.keys, this.capacity * KEY_WORDS);
    this.mouse = grown(this.mouse, this.capacity * 2);
    this.buttons = grown(this.buttons, this.capacity);
  }
}

/**
 * @param from An array.
 * @param length The new length.
 * @returns A longer copy.
 */
function grown<T extends Float32Array | Uint8Array | Uint32Array>(from: T, length: number): T {
  const to = new (from.constructor as new (n: number) => T)(length);
  to.set(from);
  return to;
}

/**
 * @param bytes A length.
 * @returns It, rounded up to 4.
 */
const pad4 = (bytes: number): number => (bytes + 3) & ~3;

/**
 * A trace as bytes.
 *
 * @param trace The trace.
 * @returns Its bytes.
 * @example
 * ```ts
 * const bytes = encodeTrace(trace);
 * const again = decodeTrace(bytes);
 * ```
 */
export function encodeTrace(trace: Trace): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(trace.header));
  const n = trace.header.steps;
  const parts: ArrayBufferView[] = [
    trace.obs,
    trace.actions,
    trace.keys,
    trace.mouse,
    trace.buttons,
  ];
  let size = 8 + pad4(json.length);
  for (const part of parts) size += pad4(part.byteLength);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, json.length, true);
  out.set(json, 8);
  let at = 8 + pad4(json.length);
  for (const part of parts) {
    out.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), at);
    at += pad4(part.byteLength);
  }
  if (trace.obs.length !== n * trace.header.obsSize) throw new Error('trace: obs length mismatch');
  return out;
}

/**
 * Bytes back into a trace.
 *
 * @param bytes What {@link encodeTrace} made.
 * @returns The trace.
 * @throws {Error} When the bytes are not a trace, or of another observation layout.
 */
export function decodeTrace(bytes: Uint8Array): Trace {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 8 || view.getUint32(0, true) !== MAGIC)
    throw new Error('trace: not a playtest trace');
  const length = view.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + length))) as TraceHeader;
  if (header.version !== 1) throw new Error(`trace: format ${String(header.version)} is unknown`);
  const n = header.steps;
  // Copied out, so the arrays are aligned whatever the input's offset.
  let at = 8 + pad4(length);
  const take = (bytesLong: number): ArrayBuffer => {
    const slice = bytes.slice(at, at + bytesLong).buffer;
    at += pad4(bytesLong);
    return slice;
  };
  const obs = new Float32Array(take(n * header.obsSize * 4));
  const actions = new Uint8Array(take(n * ACTION_SIZE));
  const keys = new Uint32Array(take(n * KEY_WORDS * 4));
  const mouse = new Float32Array(take(n * 8));
  const buttons = new Uint8Array(take(n));
  return { header, obs, actions, keys, mouse, buttons };
}

/**
 * Gzip bytes in the page (`CompressionStream`).
 *
 * @param bytes The bytes.
 * @returns The gzipped bytes.
 */
export async function gzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Gunzip bytes in the page (`DecompressionStream`).
 *
 * @param bytes Gzipped bytes.
 * @returns The bytes.
 */
export async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
