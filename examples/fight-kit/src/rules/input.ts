// What a player pressed this frame, and the last half second of it (Fight Lab's input): presses are remembered for a
// few frames (a button pressed slightly early still comes out), double taps make dashes.
import type { Btn } from './moves';

export interface InputFrame {
  /** -1 left, 0, +1 right (on screen) */
  x: number;
  /** -1 down (crouch), 0, +1 up (jump) */
  y: number;
  /** 3D: +1 into the ring (away from the camera), -1 out of it; 0 here (the fight is on its line) */
  z: number;
  P: boolean;
  K: boolean;
  B: boolean;
  S: boolean;
  /** the power button held: a punch or a kick pressed with it is its power version (moves.ts POWER) */
  power?: boolean;
  /** the up key as pressed (up and kick is still the head kick) */
  up?: boolean;
}

export function emptyInput(): InputFrame {
  return { x: 0, y: 0, z: 0, P: false, K: false, B: false, S: false, power: false };
}

const BTNS: Btn[] = ['P', 'K', 'B', 'S'];
const N = 32;

export class InputBuffer {
  private readonly frames: InputFrame[] = Array.from({ length: N }, emptyInput);
  private head = 0;
  /** the frame count */
  t = 0;
  /** when each button was last pressed (not held), and whether that press was used */
  private readonly pressedAt: Record<Btn, number> = { P: -99, K: -99, B: -99, S: -99 };
  private readonly used: Record<Btn, boolean> = { P: true, K: true, B: true, S: true };
  /** the frame each button was last pressed on: the direction held with the press (a string's link reads it) */
  private readonly pressFrame: Record<Btn, InputFrame> = { P: emptyInput(), K: emptyInput(), B: emptyInput(), S: emptyInput() };
  /** the power button held with each press: on the frame of the press or the one before, or at any time since */
  private readonly strong: Record<Btn, boolean> = { P: false, K: false, B: false, S: false };
  /** the press taken last came with the power button, and the frame it was taken on */
  private takenPower = false;
  private takenAt = -1;
  /** the last taps of each screen direction, for dashes */
  private readonly taps: { dir: number; t: number }[] = [];

  get cur(): InputFrame {
    return this.frames[this.head];
  }
  get last(): InputFrame {
    return this.frames[(this.head + N - 1) % N];
  }

  push(f: InputFrame): void {
    const prev = this.cur;
    this.head = (this.head + 1) % N;
    const slot = this.frames[this.head];
    Object.assign(slot, f);
    // (a frame without it says it is not held: the slot's own from the last time round must not stay)
    slot.power = !!f.power;
    this.t++;
    for (const b of BTNS) {
      if (f[b] && !prev[b]) {
        this.pressedAt[b] = this.t;
        this.used[b] = false;
        Object.assign(this.pressFrame[b], f);
        this.strong[b] = !!(f.power || prev.power);
      } else if (f.power && !this.used[b]) this.strong[b] = true;
    }
    if (f.x !== 0 && f.x !== prev.x) {
      this.taps.push({ dir: f.x, t: this.t });
      if (this.taps.length > 4) this.taps.shift();
    }
  }

  /** a press of b within the last `window` frames, not used yet: use it */
  take(b: Btn, window = 8): boolean {
    if (this.used[b] || this.t - this.pressedAt[b] > window) return false;
    this.used[b] = true;
    this.takenPower = this.strong[b];
    this.takenAt = this.t;
    return true;
  }

  /** the press taken this frame came with the power button (once: it is used up) */
  takePower(): boolean {
    const p = this.takenPower && this.takenAt === this.t;
    this.takenPower = false;
    return p;
  }

  /** the press of b waiting came with the power button (a string's power key; taking it is what plays the power version) */
  powered(b: Btn): boolean {
    return this.strong[b];
  }

  /** a press waiting, without using it */
  peek(b: Btn, window = 8): boolean {
    return !this.used[b] && this.t - this.pressedAt[b] <= window;
  }

  /** the frame b was last pressed on (its direction held with it) */
  pressedWith(b: Btn): InputFrame {
    return this.pressFrame[b];
  }

  /** two taps the same way within 14 frames: +1 or -1 (screen direction), else 0; used once */
  dash(): number {
    const n = this.taps.length;
    if (n < 2) return 0;
    const a = this.taps[n - 2];
    const b = this.taps[n - 1];
    if (a.dir === b.dir && b.t - a.t <= 14 && this.t - b.t <= 2) {
      this.taps.length = 0;
      return b.dir;
    }
    return 0;
  }

  clear(): void {
    for (const b of BTNS) this.used[b] = true;
    this.taps.length = 0;
  }
}
