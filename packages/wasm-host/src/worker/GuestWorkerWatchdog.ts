import { showErrorOverlay } from '../adapter/errorOverlay';

/**
 * The page-owned transport; no guest lifecycle call is made on termination.
 *
 * @example
 * const port: GuestWorkerPort = new Worker('/simulation.js', { type: 'module' });
 * port.terminate();
 */
export interface GuestWorkerPort {
  onmessage: ((event: MessageEvent<GuestWorkerReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: (() => void) | null;
  postMessage(message: GuestWorkerRequest): void;
  terminate(): void;
}

/**
 * One ordered request. The payload must contain only structured-cloneable data.
 *
 * @example
 * const request: GuestWorkerRequest = { generation: 1, sequence: 0, payload: {} };
 * console.log(request.sequence);
 */
export interface GuestWorkerRequest {
  generation: number;
  sequence: number;
  payload: unknown;
}

/**
 * A completion, tagged with the request's generation and sequence.
 *
 * @example
 * const reply: GuestWorkerReply = { generation: 1, sequence: 0, payload: 'ready' };
 * console.log(reply.payload);
 */
export type GuestWorkerReply = GuestWorkerRequest;

/**
 * The page can distinguish a timeout from a guest trap without parsing prose.
 *
 * @example
 * console.log(new GuestHungError().code); // GAMEABLE_GUEST_HUNG
 */
export class GuestHungError extends Error {
  readonly code = 'GAMEABLE_GUEST_HUNG';

  constructor() {
    super('The game stopped responding (it may be stuck in an endless loop), so it was stopped.');
    this.name = 'GuestHungError';
  }
}

/**
 * Page-side lifecycle primitive for a colocated guest/Jolt worker. This does
 * not construct a sandbox or move physics; the simulation integration supplies
 * the worker and handles completed presentation data. Never used by default.
 *
 * @example
 * const session = new GuestWorkerWatchdog(console.log, console.error);
 * session.start(() => new Worker('/simulation.js', { type: 'module' }), {});
 * session.dispose();
 */
export class GuestWorkerWatchdog {
  private worker: GuestWorkerPort | null = null;
  private generation = 0;
  private sequence = 0;
  private pending = false;
  private stopped = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly onReply: (payload: unknown) => void,
    // Must stop page simulation, audio and input capture. Must not report a
    // second diagnostic: this supervisor owns fatal reporting.
    private readonly onFailure: (error: Error) => void,
  ) {}

  /**
   * Arm before construction: includes module fetch, evaluation and init.
   *
   * @param createWorker Constructs the browser worker after the deadline is armed.
   * @param config Cloneable boot configuration.
   */
  start(createWorker: () => GuestWorkerPort, config: unknown): void {
    if (this.worker !== null || this.stopped || this.pending) return;
    this.generation += 1;
    this.pending = true;
    this.timer = setTimeout(this.timeout, 15_000);
    try {
      this.worker = createWorker();
      this.worker.onmessage = this.receive;
      this.worker.onerror = this.workerError;
      this.worker.onmessageerror = this.messageError;
      this.post(config);
    } catch (error) {
      this.fail(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * One step in flight. A busy/stopped worker never queues another input.
   *
   * @returns True when this input was dispatched.
   * @param input Cloneable fixed-step input.
   */
  dispatch(input: unknown): boolean {
    if (this.worker === null || this.stopped || this.pending) return false;
    this.pending = true;
    this.sequence += 1;
    this.timer = setTimeout(this.timeout, 2_000);
    try {
      this.post(input);
    } catch (error) {
      this.fail(error instanceof Error ? error : new Error(String(error)));
    }
    return !this.stopped;
  }

  /** No shutdown or snapshot RPC, including when the guest is hung. */
  dispose(): void {
    this.stopped = true;
    this.generation += 1;
    this.pending = false;
    clearTimeout(this.timer);
    this.timer = undefined;
    const worker = this.worker;
    this.worker = null;
    if (worker === null) return;
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    worker.terminate();
  }

  private post(payload: unknown): void {
    // Encoder records and typed-array views are reused. Copy before handing
    // ownership to an asynchronous transport, including worker test shims.
    this.worker?.postMessage({
      generation: this.generation,
      sequence: this.sequence,
      payload: structuredClone(payload),
    });
  }

  private readonly receive = (event: MessageEvent<GuestWorkerReply>): void => {
    const reply = event.data as GuestWorkerReply | null;
    if (
      this.stopped ||
      !this.pending ||
      reply === null ||
      typeof reply !== 'object' ||
      reply.generation !== this.generation ||
      reply.sequence !== this.sequence
    )
      return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.pending = false;
    this.onReply(reply.payload);
  };

  private readonly timeout = (): void => {
    this.fail(new GuestHungError());
  };
  private readonly workerError = (event: ErrorEvent): void => {
    event.preventDefault();
    this.fail(new Error(event.message || 'The game worker failed.'));
  };
  private readonly messageError = (): void => {
    this.fail(new Error('The game worker returned an unreadable message.'));
  };

  private fail(error: Error): void {
    if (this.stopped) return;
    this.dispose();
    try {
      this.onFailure(error);
    } finally {
      showErrorOverlay(error.message, error);
    }
  }
}
