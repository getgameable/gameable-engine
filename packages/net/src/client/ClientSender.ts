/** Outbound activity and a wall-clock keep-alive, independent of fixed steps. */
import type { RoomConnection } from './RoomConnection.js';

/** All client sends share one timestamp, including look changes and pings. */
export class ClientSender {
  private lastSentAt = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly connection: RoomConnection,
    private readonly now: () => number,
  ) {}

  sendText(text: string): void {
    this.connection.sendText(text);
    this.lastSentAt = this.now();
  }

  sendInput(bytes: Uint8Array): void {
    this.connection.sendInput(bytes);
    this.lastSentAt = this.now();
  }

  ping(): void {
    this.sendText(`{"t":"ping","at":${String(this.now())}}`);
  }

  /** Start only after a welcome. Repeated welcomes keep the same timer. */
  start(): void {
    if (this.timer !== undefined) return;
    this.lastSentAt = this.now();
    this.timer = setInterval(this.keepAlive, 10_000);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  private readonly keepAlive = (): void => {
    if (this.now() - this.lastSentAt >= 5_000) this.ping();
  };
}
