/** The client's mutable join request is also the loopback reconnect hello's source. */
import { normaliseLook } from '../protocol/look.js';
import { buildClientText } from '../protocol/textFrameFunctions.js';
import type { NetClientOptions } from './NetClientOptions.js';
import type { JoinRequest, RoomConnection } from './RoomConnection.js';

/** Keep a choice across joins and reconnects, without mutating the caller's options. */
export class ClientLook {
  readonly request: JoinRequest;

  constructor(
    private readonly connection: Pick<RoomConnection, 'sendText'>,
    options: NetClientOptions,
  ) {
    this.request = {
      name: options.name ?? '',
      ...(options.room === undefined ? {} : { room: options.room }),
      ...(options.look === undefined ? {} : { look: options.look }),
    };
  }

  set(value: string | undefined, joined: boolean): void {
    const look = normaliseLook(value);
    if (value !== undefined && look === undefined) return;
    if (look === undefined) delete this.request.look;
    else this.request.look = look;
    if (joined) this.send();
  }

  send(): void {
    const text = buildClientText({ t: 'look', look: this.request.look ?? null });
    if (text !== null) this.connection.sendText(text);
  }
}
