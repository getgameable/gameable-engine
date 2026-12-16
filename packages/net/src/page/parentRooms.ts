let nextCopy = 2_000_000;

/** Room links belong to the framing play page, which owns the public address and clipboard. */
export class ParentRooms {
  readonly #copies = new Map<number, { reject(error: Error): void; cancel(): void }>();

  /**
   * @param origin The named parent's exact origin.
   * @param win The framed window.
   */
  constructor(
    private readonly origin: string,
    private readonly win: Window = window,
  ) {}

  /** @param code The room now joined, or null for solo. */
  report(code: string | null): void {
    this.win.parent.postMessage({ type: 'gameable:frame:v1:room', code }, this.origin);
  }

  /** @param code The room to join on the public play page (also `new` or `quick`). */
  join(code: string): void {
    this.win.parent.postMessage({ type: 'gameable:frame:v1:join', code }, this.origin);
  }

  /**
   * @param code The room whose public link to copy.
   * @returns The parent's clipboard result.
   */
  copy(code: string): Promise<void> {
    const id = nextCopy++;
    return new Promise((resolve, reject) => {
      const cancel = () => {
        clearTimeout(timer);
        this.win.removeEventListener('message', receive);
        this.#copies.delete(id);
      };
      const receive = (event: MessageEvent<unknown>) => {
        if (event.source !== this.win.parent || event.origin !== this.origin) return;
        const data = event.data as { type?: unknown; id?: unknown; ok?: unknown } | null;
        if (
          data?.type !== 'gameable:parent:v1:copied' ||
          data.id !== id ||
          typeof data.ok !== 'boolean'
        )
          return;
        cancel();
        if (data.ok) resolve();
        else reject(new Error('Clipboard refused'));
      };
      const timer = setTimeout(() => {
        cancel();
        reject(new Error('Clipboard request timed out'));
      }, 5000);
      this.#copies.set(id, { reject, cancel });
      this.win.addEventListener('message', receive);
      this.win.parent.postMessage({ type: 'gameable:frame:v1:copy', id, code }, this.origin);
    });
  }

  /** Stop waiting for clipboard replies when the page room is disposed. */
  dispose(): void {
    for (const pending of this.#copies.values()) {
      pending.cancel();
      pending.reject(new Error('Game stopped'));
    }
  }
}
