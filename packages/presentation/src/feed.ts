/**
 * A feed of a match's lines (the racing kit, from Roadkill): the last few lines of what happened,
 * newest at the bottom, each fading out some seconds after its moment. It never names an event: the game hands it
 * lines with a time and a kind, and its stylesheet draws the kind's class.
 */

/** A line of the feed: its words, when it happened (the match's clock), and a kind the stylesheet draws. */
export interface FeedLine {
  readonly text: string;
  readonly t: number;
  readonly kind?: string;
}

export class Feed {
  readonly #element: HTMLElement;
  readonly #keep: number;
  readonly #fadeAfter: number;
  #last: FeedLine | null = null;
  #shown: FeedLine[] = [];

  /**
   * @param element The feed's element (its children are the lines).
   * @param keep How many lines are shown (5).
   * @param fadeAfter Seconds after a line's moment it fades (6).
   */
  constructor(element: HTMLElement, keep = 5, fadeAfter = 6) {
    this.#element = element;
    this.#keep = keep;
    this.#fadeAfter = fadeAfter;
  }

  /**
   * Each frame: the newest lines shown (rebuilt only when a new line came), the old ones faded.
   *
   * @param lines The match's lines so far, oldest first.
   * @param now The match's clock.
   */
  frame(lines: readonly FeedLine[], now: number): void {
    const newest = lines[lines.length - 1] ?? null;
    if (newest !== this.#last) {
      this.#last = newest;
      this.#shown = lines.slice(-this.#keep);
      const doc = this.#element.ownerDocument;
      this.#element.replaceChildren();
      for (const line of this.#shown) {
        const d = doc.createElement('div');
        d.textContent = line.text;
        if (line.kind !== undefined) d.className = line.kind;
        this.#element.appendChild(d);
      }
    }
    const children = this.#element.children;
    for (let i = 0; i < children.length; i += 1) {
      const line = this.#shown[i];
      (children[i] as HTMLElement).style.opacity = now - line.t > this.#fadeAfter ? '0' : '1';
    }
  }
}
