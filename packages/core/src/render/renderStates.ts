/** Temporary state scoped to a complete main-view render. */
export interface RenderState {
  begin(): void;
  end(): void;
}

/** Reusable complete-frame transactions, independent of individual renderer passes. */
export class RenderStates {
  private readonly states: RenderState[] = [];
  private count = 0;
  /** Attach during setup, returning an idempotent detach function. */
  add(state: RenderState): () => void {
    this.states.push(state);
    return () => {
      const index = this.states.indexOf(state);
      if (index >= 0) this.states.splice(index, 1);
    };
  }
  /** Begin each transaction, recording partially applied callbacks for restoration. */
  begin(): void {
    this.count = 0;
    while (this.count < this.states.length) this.states[this.count++].begin();
  }
  /** Restore in reverse order, including partially applied begin callbacks. */
  end(): void {
    while (this.count > 0) this.states[--this.count].end();
  }
  /** Scope a standalone draw with the same transaction hooks used by the engine. */
  run(draw: () => void): void {
    try {
      this.begin();
      draw();
    } finally {
      this.end();
    }
  }
}
