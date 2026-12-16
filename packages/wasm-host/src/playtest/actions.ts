/**
 * A person's input folded into action classes, and the agent's classes
 * written back as input.
 *
 * Both directions go through the one input block the guest reads, so a game
 * plays the same whether a person or the agent is at the keys. The agent
 * holds `W` `A` `S` `D`, `Space`, `Shift`, `E` (the templates' interact key)
 * and the left mouse button, and turns with the mouse, which is what the
 * templates bind; a game bound to other keys is still recorded (the person's
 * input is kept whole for replay), but the agent only plays what those keys do.
 */
import { KEY_WORDS, keyIndex, readKeyBit } from '@gameable/sdk/keycodes';

import { ACTION_SIZE, HEAD, MOVE_NONE, TURN_EASE, TURN_EDGES, TURN_NONE, TURN_PIXELS } from './schema';

/**
 * The input block, as the page's host loop hands it to the guest. Only the
 * parts the playtest reads or writes are named.
 */
export interface PlaytestInput {
  /** Keys held. */
  down: Uint32Array;
  /** Keys that went down this step. */
  pressed: Uint32Array;
  /** Keys that came up this step. */
  released: Uint32Array;
  /** Modifier keys. */
  mods: { shift: boolean };
  /** The mouse. */
  mouse: {
    dx: number;
    dy: number;
    wheel: number;
    buttons: number;
    pressed: number;
    released: number;
    locked: boolean;
  };
  /** Gamepads, the touch pad among them. */
  gamepads?: readonly { readonly connected: boolean; readonly axes: ArrayLike<number> }[];
  /** The page-decided move axes of a room's client, when there are any. */
  control?: { moveX: number; moveY: number };
  /** Whether the page has focus. */
  focused: boolean;
}

const KEY_W = keyIndex('KeyW');
const KEY_A = keyIndex('KeyA');
const KEY_S = keyIndex('KeyS');
const KEY_D = keyIndex('KeyD');
const KEY_UP = keyIndex('ArrowUp');
const KEY_DOWN = keyIndex('ArrowDown');
const KEY_LEFT = keyIndex('ArrowLeft');
const KEY_RIGHT = keyIndex('ArrowRight');
const KEY_SPACE = keyIndex('Space');
const KEY_SHIFT = keyIndex('ShiftLeft');
const KEY_SHIFT_R = keyIndex('ShiftRight');
const KEY_E = keyIndex('KeyE');

/** Stick deflection that counts as a direction. */
const STICK = 0.35;

/** Mouse pixels a full right-stick deflection is worth, a step. */
const STICK_TURN = 15;

/**
 * @param value An axis value.
 * @returns -1, 0 or 1.
 */
function sign3(value: number): number {
  return value > STICK ? 1 : value < -STICK ? -1 : 0;
}

/**
 * @param x Right, -1..1.
 * @param y Forward, -1..1.
 * @returns The `move` class.
 */
export function moveClass(x: number, y: number): number {
  return (sign3(x) + 1) * 3 + (sign3(y) + 1);
}

/**
 * @param move A `move` class.
 * @returns Right, -1..1.
 */
export function moveX(move: number): number {
  return Math.floor(move / 3) - 1;
}

/**
 * @param move A `move` class.
 * @returns Forward, -1..1.
 */
export function moveY(move: number): number {
  return (move % 3) - 1;
}

/**
 * @param pixels Mouse pixels this step.
 * @returns The `turn` class.
 */
export function turnClass(pixels: number): number {
  let index = 0;
  while (index < TURN_EDGES.length && pixels > (TURN_EDGES[index] ?? 0)) index += 1;
  return index;
}

/**
 * Fold a person's input into one action, one class per head.
 *
 * @param input This step's input.
 * @param out Where the classes go, {@link ACTION_SIZE} long, at `offset`.
 * @param offset The first byte.
 */
export function foldInput(input: PlaytestInput, out: Uint8Array, offset = 0): void {
  const down = input.down;
  let x = 0;
  let y = 0;
  if (readKeyBit(down, KEY_D) || readKeyBit(down, KEY_RIGHT)) x += 1;
  if (readKeyBit(down, KEY_A) || readKeyBit(down, KEY_LEFT)) x -= 1;
  if (readKeyBit(down, KEY_W) || readKeyBit(down, KEY_UP)) y += 1;
  if (readKeyBit(down, KEY_S) || readKeyBit(down, KEY_DOWN)) y -= 1;
  let turn = input.mouse.dx;
  const pads = input.gamepads;
  if (pads !== undefined) {
    for (const pad of pads) {
      if (!pad.connected) continue;
      const axes = pad.axes;
      // Standard mapping: left stick 0, 1 (down is +1), right stick 2, 3.
      const count = axes.length;
      if (x === 0 && count > 0) x = sign3(axes[0]);
      if (y === 0 && count > 1) y = -sign3(axes[1]);
      if (count > 2) turn += axes[2] * STICK_TURN;
    }
  }
  const control = input.control;
  if (control !== undefined && x === 0 && y === 0) {
    x = control.moveX;
    y = control.moveY;
  }
  out[offset + HEAD.move] = moveClass(x, y);
  out[offset + HEAD.turn] = turnClass(turn);
  out[offset + HEAD.jump] = readKeyBit(down, KEY_SPACE) ? 1 : 0;
  out[offset + HEAD.primary] = (input.mouse.buttons & 1) !== 0 ? 1 : 0;
  out[offset + HEAD.sprint] =
    readKeyBit(down, KEY_SHIFT) || readKeyBit(down, KEY_SHIFT_R) || input.mods.shift ? 1 : 0;
  out[offset + HEAD.use] = readKeyBit(down, KEY_E) ? 1 : 0;
}

/**
 * Writes an action into the input block as keys and a mouse, with the edges
 * (`pressed`, `released`) a person's keyboard would have made. It owns its
 * bitsets: the input module's are never written.
 *
 * @example
 * ```ts
 * const writer = new InputWriter();
 * writer.write(new Uint8Array([7, 2, 1, 0, 0]), snapshot); // forward and jump
 * ```
 */
export class InputWriter {
  private readonly down = new Uint32Array(KEY_WORDS);
  private readonly pressed = new Uint32Array(KEY_WORDS);
  private readonly released = new Uint32Array(KEY_WORDS);
  private readonly previous = new Uint32Array(KEY_WORDS);
  private buttons = 0;
  /** The mouse's x movement last step, which the next eases from. */
  private dx = 0;

  /** Let every key and button go, and the mouse come to rest. */
  reset(): void {
    this.down.fill(0);
    this.previous.fill(0);
    this.buttons = 0;
    this.dx = 0;
  }

  /**
   * Write one action over this step's input.
   *
   * @param action One class per head.
   * @param input The input block, repointed at this writer's bitsets.
   * @param offset The action's first byte.
   */
  write(action: Uint8Array, input: PlaytestInput, offset = 0): void {
    const move = action[offset + HEAD.move] ?? MOVE_NONE;
    const x = moveX(move);
    const y = moveY(move);
    const down = this.down;
    down.fill(0);
    if (x > 0) setBit(down, KEY_D);
    if (x < 0) setBit(down, KEY_A);
    if (y > 0) setBit(down, KEY_W);
    if (y < 0) setBit(down, KEY_S);
    if (action[offset + HEAD.jump] === 1) setBit(down, KEY_SPACE);
    const sprint = action[offset + HEAD.sprint] === 1;
    if (sprint) setBit(down, KEY_SHIFT);
    if (action[offset + HEAD.use] === 1) setBit(down, KEY_E);
    this.edges(input);
    const buttons = action[offset + HEAD.primary] === 1 ? 1 : 0;
    const mouse = input.mouse;
    mouse.pressed = buttons & ~this.buttons;
    mouse.released = this.buttons & ~buttons;
    mouse.buttons = buttons;
    this.buttons = buttons;
    // Eased towards the class's pixels: a turn builds up over a few steps, and
    // a class that flips for one step is a nudge, not a jerk of the camera.
    const dx = this.dx + ((TURN_PIXELS[action[offset + HEAD.turn] ?? TURN_NONE] ?? 0) - this.dx) * TURN_EASE;
    this.dx = Math.abs(dx) < 0.01 ? 0 : dx;
    mouse.dx = this.dx;
    mouse.dy = 0;
    mouse.wheel = 0;
    // Games that turn only while the pointer is locked would not turn at all.
    mouse.locked = true;
    input.mods.shift = sprint;
    input.focused = true;
    if (input.gamepads !== undefined) input.gamepads = NO_PADS;
    if (input.control !== undefined) {
      input.control.moveX = x;
      input.control.moveY = y;
    }
  }

  /**
   * Write recorded keys and a recorded mouse back, as they were.
   *
   * @param keys The recorded `down` bitset, {@link KEY_WORDS} long.
   * @param dx Recorded mouse x movement.
   * @param dy Recorded mouse y movement.
   * @param buttons Recorded mouse buttons.
   * @param input The input block, repointed at this writer's bitsets.
   */
  replay(keys: Uint32Array, dx: number, dy: number, buttons: number, input: PlaytestInput): void {
    this.down.set(keys);
    this.edges(input);
    const mouse = input.mouse;
    mouse.pressed = buttons & ~this.buttons;
    mouse.released = this.buttons & ~buttons;
    mouse.buttons = buttons;
    this.buttons = buttons;
    mouse.dx = dx;
    mouse.dy = dy;
    mouse.wheel = 0;
    mouse.locked = true;
    input.mods.shift = readKeyBit(keys, KEY_SHIFT) || readKeyBit(keys, KEY_SHIFT_R);
    input.focused = true;
    if (input.gamepads !== undefined) input.gamepads = NO_PADS;
  }

  /**
   * Derive this step's edges from the last one's keys, and point the input at
   * this writer's bitsets.
   *
   * @param input The input block.
   */
  private edges(input: PlaytestInput): void {
    const { down, pressed, released, previous } = this;
    for (let w = 0; w < KEY_WORDS; w += 1) {
      const now = down[w] ?? 0;
      const before = previous[w] ?? 0;
      pressed[w] = now & ~before;
      released[w] = before & ~now;
      previous[w] = now;
    }
    input.down = down;
    input.pressed = pressed;
    input.released = released;
  }
}

/** No gamepads: a person's pad must not steer while the agent plays. */
const NO_PADS: readonly never[] = Object.freeze([]);

/**
 * @param words A bitset.
 * @param index A key index.
 */
function setBit(words: Uint32Array, index: number): void {
  if (index < 0) return;
  const w = index >>> 5;
  words[w] = (words[w] ?? 0) | (1 << (index & 31));
}

/** Bytes per action; re-exported for the trace. */
export { ACTION_SIZE };
