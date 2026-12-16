/**
 * A rider select of tall panels (the racing kit, from Roadkill): tall panels
 * across the screen, one rider each, seated on its machine in its own place (a picture rendered once, served with the
 * page), the picked one wider and in full colour, the others narrower and darker; the rider's name at the bottom of
 * each panel, the machine's name under the picked one; Ride. A click or a tap on a panel picks it; the arrows or
 * A / D move the pick; Enter or Space rides; Escape or the back button goes back; a pad's stick or arrows, A and B do
 * the same. Nothing loads when the pick changes: every picture is in before the screen opens, so the switch is the
 * panels' own slide and no more.
 *
 * It never names a rider or a machine: the game hands it its riders, their pictures and its elements (the screen,
 * the row the panels go in, the Ride and back buttons); the game's own stylesheet draws the classes it sets (`panel`
 * with `on`, `p-words`, `p-name`, `p-machine`) and the colour it puts on the screen (`--c`).
 */

/** One rider on the select. */
export interface PanelRider {
  readonly id: string;
  /** The rider's name, and the machine's. */
  readonly name: string;
  readonly machine: string;
  readonly colour: string;
  /** The panel's picture (a tall still of the rider on the machine). */
  readonly picture: string;
}

/** What the select tells the game. */
export interface PanelHooks {
  /** The pick changed (remembered; its files load next). */
  focus(id: string): void;
  /** Ride: the rider chosen. */
  ride(id: string): void;
  /** Back to the title. */
  back(): void;
}

export interface PanelSelectElements {
  /** The screen (hidden by the `hidden` class). */
  screen: HTMLElement;
  /** The row the panels go into. */
  row: HTMLElement;
  ride: HTMLElement;
  back: HTMLElement;
}

/** A pad's stick past this moves the pick; held, it moves again after `REPEAT` seconds. */
const STICK = 0.6;
const REPEAT = 0.42;

export class PanelSelect {
  #open = false;
  #focus = 0;
  readonly #defs: readonly PanelRider[];
  readonly #hooks: PanelHooks;
  readonly #screen: HTMLElement;
  readonly #panels: HTMLElement[] = [];
  #padHeld = 0;
  #padButtons: boolean[] = [];
  #padAt = 0;
  /** When the screen was asked to open, and when its first frame drew (ms, for the measures). */
  opening = 0;
  openedIn = -1;
  /** The last pick's moment and when the panels had slid (ms, for the measures). */
  pickedAt = 0;
  pickedIn = -1;

  constructor(defs: readonly PanelRider[], hooks: PanelHooks, elements: PanelSelectElements) {
    this.#defs = defs;
    this.#hooks = hooks;
    this.#screen = elements.screen;
    const doc = this.#screen.ownerDocument;
    const row = elements.row;
    row.innerHTML = '';
    defs.forEach((d, i) => {
      const p = doc.createElement('div');
      p.className = 'panel';
      p.style.backgroundImage = `url("${d.picture}")`;
      p.style.setProperty('--c', d.colour);
      p.setAttribute('role', 'button');
      p.setAttribute('aria-label', d.name);
      const words = doc.createElement('div');
      words.className = 'p-words';
      const name = doc.createElement('div');
      name.className = 'p-name';
      name.textContent = d.name;
      const machine = doc.createElement('div');
      machine.className = 'p-machine';
      machine.textContent = d.machine;
      words.append(name, machine);
      p.appendChild(words);
      p.addEventListener('click', () => {
        this.pick(i);
      });
      p.addEventListener('transitionend', (e) => {
        if (e.propertyName === 'flex-grow' && this.pickedIn < 0 && this.pickedAt > 0) {
          this.pickedIn = performance.now() - this.pickedAt;
        }
      });
      row.appendChild(p);
      this.#panels.push(p);
    });
    // (every picture fetched now, so the first open draws them all at once)
    for (const d of defs) new Image().src = d.picture;
    elements.ride.addEventListener('click', () => {
      this.ride();
    });
    elements.back.addEventListener('click', () => {
      this.back();
    });
    doc.defaultView?.addEventListener('keydown', (e) => {
      this.#key(e);
    });
  }

  get isOpen(): boolean {
    return this.#open;
  }

  /** The rider picked. */
  get rider(): string {
    return this.#defs[this.#focus].id;
  }

  /**
   * Open on a rider (the last one chosen).
   *
   * @param id The rider's id.
   */
  open(id: string): void {
    this.opening = performance.now();
    this.openedIn = -1;
    this.#focus = Math.max(
      0,
      this.#defs.findIndex((d) => d.id === id),
    );
    this.#open = true;
    this.#show(false);
    this.#screen.classList.remove('hidden');
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (this.openedIn < 0) this.openedIn = performance.now() - this.opening;
      });
    });
    this.#padAt = performance.now();
    requestAnimationFrame(() => {
      this.#padLoop();
    });
  }

  close(): void {
    this.#open = false;
    this.#screen.classList.add('hidden');
  }

  /**
   * Pick a panel by its place (wrapping round).
   *
   * @param i The panel.
   */
  pick(i: number): void {
    if (!this.#open) return;
    const n = this.#defs.length;
    const k = ((i % n) + n) % n;
    if (k === this.#focus) return;
    this.#focus = k;
    this.#show(true);
  }

  /** Ride the rider picked. */
  ride(): void {
    if (!this.#open) return;
    this.#hooks.ride(this.rider);
  }

  /** Back to the title. */
  back(): void {
    if (!this.#open) return;
    this.#hooks.back();
  }

  #show(moved: boolean): void {
    this.#panels.forEach((p, i) => p.classList.toggle('on', i === this.#focus));
    const d = this.#defs[this.#focus];
    this.#screen.style.setProperty('--c', d.colour);
    if (moved) {
      this.pickedAt = performance.now();
      this.pickedIn = -1;
    }
    this.#hooks.focus(d.id);
  }

  #key(e: KeyboardEvent): void {
    if (!this.#open) return;
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') this.pick(this.#focus - 1);
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') this.pick(this.#focus + 1);
    else if (e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter') this.ride();
    else if (e.code === 'Escape' || e.code === 'Backspace') this.back();
    else return;
    e.preventDefault();
  }

  /** A pad while the screen is open: the stick or the pad's arrows move the pick, A rides, B goes back. */
  #padLoop(): void {
    if (!this.#open) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.#padAt) / 1000);
    this.#padAt = now;
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    const pad = Array.from(pads).find((p) => p !== null && p.connected);
    if (pad) {
      const x = pad.axes[0] ?? 0;
      const left = (pad.buttons[14]?.pressed ?? false) || x < -STICK;
      const right = (pad.buttons[15]?.pressed ?? false) || x > STICK;
      if (left || right) {
        if (this.#padHeld <= 0) this.pick(this.#focus + (left ? -1 : 1));
        this.#padHeld = this.#padHeld <= 0 ? REPEAT : this.#padHeld - dt;
      } else this.#padHeld = 0;
      const was = this.#padButtons;
      const pressed = pad.buttons.map((b) => b.pressed);
      if (pressed[0] && !was[0]) this.ride();
      if (pressed[1] && !was[1]) this.back();
      this.#padButtons = pressed;
    }
    requestAnimationFrame(() => {
      this.#padLoop();
    });
  }
}
