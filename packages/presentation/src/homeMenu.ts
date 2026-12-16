/**
 * A home screen's choices as pairs of words (the racing kit, from Roadkill; fast to go through: one pair after another,
 * Ride greyed out until every pair is chosen): a stack of pairs of words, one pair live at a time. In the live pair the
 * word in focus is huge and white and breathes, the other small and grey; up or down (or left or right, W or S) moves
 * the focus; accept (Enter, Space, a pad's A, a tap on a word) takes it and wakes the next pair; once every pair is
 * taken, Ride lights and accept rides. Back (Escape, Backspace, a pad's B) wakes the pair before. The focus of each
 * pair is remembered on this device, so three presses of accept take a returning player from the title to the riders.
 *
 * It never names a mode or a rider: the game hands it its pairs and its elements (the screen, the stack the pairs go
 * in, the Ride button); the game's own stylesheet draws the classes it sets (`pair` with `done`, `live`, `ahead`;
 * `word` with `on`; the Ride button `lit`).
 */

export interface HomePair {
  readonly id: string;
  readonly choices: readonly { readonly id: string; readonly label: string }[];
}

export interface HomeHooks {
  /** A pair taken, or Ride (a sound). */
  step(): void;
  /** Ride: each pair's chosen id by the pair's id. */
  ride(choice: Record<string, string>): void;
}

export interface HomeMenuElements {
  /** The screen (shown when it lacks the `hidden` class). */
  screen: HTMLElement;
  /** The stack the pairs' rows go into, above the Ride button. */
  stack: HTMLElement;
  ride: HTMLButtonElement;
  /** The storage key's start for each pair's remembered focus (`<prefix><pair id>`); none remembers nothing. */
  storage?: string;
}

/** A pad's stick past this moves the focus; held, it moves again after `REPEAT` seconds. */
const STICK = 0.6;
const REPEAT = 0.42;

export class HomeMenu {
  readonly #pairs: readonly HomePair[];
  readonly #hooks: HomeHooks;
  readonly #screen: HTMLElement;
  readonly #stack: HTMLElement;
  readonly #ride: HTMLButtonElement;
  readonly #storage: string | null;
  readonly #words: HTMLButtonElement[][] = [];
  readonly #focus: number[];
  /** How many pairs are taken (the live pair is this one; every pair taken: Ride is live). */
  #taken = 0;
  #padHeld = 0;
  #padButtons: boolean[] = [];
  #padAt = 0;
  /** When accept was last pressed and when the screen had changed for it (ms, for the measures). */
  pressedAt = 0;
  changedIn = -1;

  constructor(pairs: readonly HomePair[], hooks: HomeHooks, elements: HomeMenuElements) {
    this.#pairs = pairs;
    this.#hooks = hooks;
    this.#screen = elements.screen;
    this.#stack = elements.stack;
    this.#ride = elements.ride;
    this.#storage = elements.storage ?? null;
    const doc = this.#screen.ownerDocument;
    this.#focus = pairs.map((p) => {
      const kept = this.#kept(p.id);
      return Math.max(
        0,
        p.choices.findIndex((c) => c.id === kept),
      );
    });
    for (const old of Array.from(this.#stack.querySelectorAll('.pair'))) old.remove();
    pairs.forEach((p, i) => {
      const row = doc.createElement('div');
      row.className = 'pair';
      const words: HTMLButtonElement[] = [];
      p.choices.forEach((c, j) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'word';
        b.textContent = c.label;
        b.addEventListener('click', () => {
          this.#tap(i, j);
        });
        row.appendChild(b);
        words.push(b);
      });
      this.#words.push(words);
      this.#stack.insertBefore(row, this.#ride);
    });
    this.#ride.addEventListener('click', () => {
      if (this.#taken === this.#pairs.length) this.#go();
    });
    const view = doc.defaultView;
    view?.addEventListener('keydown', (e) => {
      this.#key(e);
    });
    // (the title shown again, from the results, the settings or the riders: the pairs wake from the first)
    new MutationObserver(() => {
      if (this.isOpen) this.open();
    }).observe(this.#screen, { attributes: true, attributeFilter: ['class'] });
  }

  get isOpen(): boolean {
    return !this.#screen.classList.contains('hidden');
  }

  /**
   * What is taken and in focus (a measurement).
   *
   * @returns The pairs taken, each pair's focus, whether Ride is lit, and the last press's time to the change.
   */
  state(): { taken: number; focus: string[]; lit: boolean; changedIn: number } {
    return {
      taken: this.#taken,
      focus: this.#pairs.map((p, i) => p.choices[this.#focus[i]].id),
      lit: this.#taken === this.#pairs.length,
      changedIn: Math.round(this.changedIn),
    };
  }

  /** The screen opens: the first pair live, every pair's focus as last chosen here. */
  open(): void {
    this.#taken = 0;
    this.#render();
    this.#padAt = performance.now();
    requestAnimationFrame(() => {
      this.#padLoop();
    });
  }

  /**
   * Move the focus of the live pair (a key, a pad).
   *
   * @param dir Up (-1) or down (1).
   */
  move(dir: -1 | 1): void {
    if (this.#taken >= this.#pairs.length) return;
    const i = this.#taken;
    const n = this.#pairs[i].choices.length;
    this.#focus[i] = (this.#focus[i] + dir + n) % n;
    this.#render();
  }

  /** Accept: the live pair taken, or Ride once every pair is. */
  accept(): void {
    this.pressedAt = performance.now();
    this.changedIn = -1;
    if (this.#taken < this.#pairs.length) {
      this.#keep(this.#taken);
      this.#taken += 1;
      this.#hooks.step();
      this.#render();
    } else this.#go();
  }

  /** Back: the pair before wakes. */
  back(): void {
    if (this.#taken === 0) return;
    this.#taken -= 1;
    this.#render();
  }

  #kept(id: string): string | null {
    if (this.#storage === null) return null;
    try {
      return localStorage.getItem(`${this.#storage}${id}`);
    } catch {
      return null; // (a private window)
    }
  }

  #render(): void {
    const n = this.#pairs.length;
    this.#pairs.forEach((_, i) => {
      const row = this.#words[i][0].parentElement as HTMLElement;
      row.classList.toggle('done', i < this.#taken);
      row.classList.toggle('live', i === this.#taken);
      row.classList.toggle('ahead', i > this.#taken);
      this.#words[i].forEach((w, j) => w.classList.toggle('on', j === this.#focus[i]));
    });
    const lit = this.#taken === n;
    this.#ride.classList.toggle('lit', lit);
    this.#ride.disabled = !lit;
    if (this.pressedAt > 0 && this.changedIn < 0) {
      requestAnimationFrame(() => {
        this.changedIn = performance.now() - this.pressedAt;
      });
    }
  }

  /** A tap on a word: it is the focus of its pair and taken, with every pair before it taken as it stands. */
  #tap(i: number, j: number): void {
    this.pressedAt = performance.now();
    this.changedIn = -1;
    this.#focus[i] = j;
    for (let k = 0; k <= i; k += 1) this.#keep(k);
    this.#taken = i + 1;
    this.#hooks.step();
    this.#render();
  }

  #keep(i: number): void {
    if (this.#storage === null) return;
    try {
      localStorage.setItem(
        `${this.#storage}${this.#pairs[i].id}`,
        this.#pairs[i].choices[this.#focus[i]].id,
      );
    } catch {
      // (a private window: for this visit only)
    }
  }

  #go(): void {
    this.#hooks.step();
    const choice: Record<string, string> = {};
    this.#pairs.forEach((p, i) => (choice[p.id] = p.choices[this.#focus[i]].id));
    this.#hooks.ride(choice);
  }

  #key(e: KeyboardEvent): void {
    if (!this.isOpen) return;
    if (e.code === 'ArrowUp' || e.code === 'ArrowLeft' || e.code === 'KeyW' || e.code === 'KeyA')
      this.move(-1);
    else if (
      e.code === 'ArrowDown' ||
      e.code === 'ArrowRight' ||
      e.code === 'KeyS' ||
      e.code === 'KeyD'
    )
      this.move(1);
    else if (e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter') this.accept();
    else if (e.code === 'Escape' || e.code === 'Backspace') this.back();
    else return;
    e.preventDefault();
  }

  #padLoop(): void {
    if (!this.isOpen) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.#padAt) / 1000);
    this.#padAt = now;
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    const pad = Array.from(pads).find((p) => p !== null && p.connected);
    if (pad) {
      const y = pad.axes[1] ?? 0;
      const up = (pad.buttons[12]?.pressed ?? false) || y < -STICK;
      const down = (pad.buttons[13]?.pressed ?? false) || y > STICK;
      if (up || down) {
        if (this.#padHeld <= 0) this.move(up ? -1 : 1);
        this.#padHeld = this.#padHeld <= 0 ? REPEAT : this.#padHeld - dt;
      } else this.#padHeld = 0;
      const was = this.#padButtons;
      const pressed = pad.buttons.map((b) => b.pressed);
      if (pressed[0] && !was[0]) this.accept();
      if (pressed[1] && !was[1]) this.back();
      this.#padButtons = pressed;
    }
    requestAnimationFrame(() => {
      this.#padLoop();
    });
  }
}
