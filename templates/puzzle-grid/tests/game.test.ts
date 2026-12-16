import { createGuest, Transform, type RayHit } from 'gameable';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  createMockHost,
  endFrame,
  press,
  release,
  pressMouse,
  releaseMouse,
} from 'gameable/test';
import { describe, expect, it } from 'vitest';
import game from '../src/game';
import { toggle } from '../src/rules';

function boot() {
  let hit: RayHit | null = null;
  const host = createMockHost({ assets: game.assets, raycast: () => hit });
  const guest = createGuest(host, game);
  guest.init(createGameConfig({ seed: 42n }));
  const input = createInputState();
  input.mouse.locked = false;
  let frame = 0;
  let hud: { text: Record<string, string | number>; message: string };
  function step(start = false) {
    const out = guest.tick(
      createFrameInput({
        frame: frame++,
        input,
        events: start ? [{ tag: 'start', val: { reason: 'playtest' } }] : [],
      }),
    );
    if (out.hud) hud = JSON.parse(out.hud) as typeof hud;
    endFrame(input);
    return structuredClone(out);
  }
  const initial = step();
  const bodies = initial.commands.filter((c) => c.tag === 'add-body').map((c) => c.val);
  function key(key: string) {
    press(input, key);
    step();
    release(input, key);
    step();
  }
  function pick(slot: number, tap = false) {
    const b = bodies[slot];
    hit = {
      body: b.body,
      entity: b.entity,
      point: b.position,
      normal: { x: 0, y: 1, z: 0 },
      distance: 10,
    };
    if (!tap) {
      pressMouse(input, 0);
      step();
      releaseMouse(input, 0);
    }
    press(input, 'Tap');
    step();
    release(input, 'Tap');
    step();
  }
  return { host, guest, input, initial, bodies, step, key, pick, hud: () => hud! };
}

describe('the puzzle guest through real input lanes', () => {
  it('gates gameplay on start, then counts toggles and undo from keys', () => {
    const h = boot();
    h.key('Space');
    expect(h.hud().text.moves).toBe(0);
    h.step(true);
    h.key('ArrowRight');
    expect(h.hud().text.column).toBe(2);
    h.key('Space');
    expect(h.hud().text.moves).toBe(1);
    h.key('U');
    expect(h.hud().text.moves).toBe(0);
    h.key('N');
    expect(h.hud().text.size).toBe(3);
    expect(h.host.warnings()).toEqual([]);
  });
  it('clicks and taps colliders, ignores hidden cells, and supports touch undo', () => {
    const h = boot();
    h.step(true);
    h.pick(0);
    expect(h.hud().text.moves).toBe(1);
    h.pick(36, true);
    expect(h.hud().text.moves).toBe(0);
    h.pick(7, true);
    expect(h.hud().text.moves).toBe(1);
    expect(h.hud().text.row).toBe(2);
    expect(h.hud().text.column).toBe(2);
    h.pick(5);
    expect(h.hud().text.moves).toBe(1);
  });
  it('drives a gamepad cursor and action buttons', () => {
    const h = boot();
    h.step(true);
    const pad = {
      index: 0,
      connected: true,
      axes: new Float32Array(4),
      buttons: 0,
      pressed: 1 << 15,
      released: 0,
    };
    h.input.gamepads.push(pad);
    h.step();
    expect(h.hud().text.column).toBe(2);
    pad.pressed = 1;
    h.step();
    expect(h.hud().text.moves).toBe(1);
    pad.pressed = 2;
    h.step();
    expect(h.hud().text.moves).toBe(0);
  });
  it('solves through clicks, freezes on win, undoes victory and advances to a bigger board', () => {
    const h = boot();
    h.step(true);
    // Read the visible mint meshes at known board positions, then solve the 3×3 independently.
    const cells = new Uint8Array(9);
    const mint = h.host.handleOf('cube-mint');
    for (const cmd of h.initial.commands) {
      if (cmd.tag !== 'spawn' || cmd.val.asset !== mint) continue;
      const e = cmd.val.entity;
      const row = Math.round(Transform.z[e] / 1.2),
        col = Math.round(Transform.x[e] / 1.2);
      if (row < 3 && col < 3 && Transform.y[e] > -1) cells[row * 3 + col] = 1;
    }
    let solution = -1;
    for (let mask = 0; mask < 512; mask++) {
      const trial = cells.slice();
      for (let i = 0; i < 9; i++) if (mask & (1 << i)) toggle(trial, 3, i);
      if (trial.every((v) => v === 0)) {
        solution = mask;
        break;
      }
    }
    expect(solution).toBeGreaterThan(0);
    for (let i = 0; i < 9; i++) if (solution & (1 << i)) h.pick(Math.floor(i / 3) * 6 + (i % 3));
    expect(h.hud().message).toBe('All lights off!');
    const moves = h.hud().text.moves;
    h.key('Space');
    expect(h.hud().text.moves).toBe(moves);
    h.key('U');
    expect(h.hud().message).toBe('');
    h.key('Space'); // cursor stays on the last clicked cell, replaying the undone move
    expect(h.hud().message).toBe('All lights off!');
    h.pick(37, true);
    expect(h.hud().text.size).toBe(4);
    expect(h.hud().text.moves).toBe(0);
  });
});
