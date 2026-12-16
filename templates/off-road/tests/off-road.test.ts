import { afterEach, describe, expect, it } from 'vitest';
import { BODY_STRIDE, createGuest, RigidBody } from 'gameable';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  createMockHost,
  press,
  release,
} from 'gameable/test';
import { TOUCH_PAD_INDEX } from 'gameable/input';
import game, { trial } from '../src/game';
import level from '../src/level.json';

let guest: ReturnType<typeof createGuest>;
afterEach(() => guest?.shutdown());
function boot() {
  guest = createGuest(createMockHost({ assets: ['cube-muted', 'char.p0'] }), game);
  guest.init(createGameConfig({ seed: 7n }));
  const input = createInputState();
  let frame = 0;
  let hud!: {
    offroad: { phase: string; time: number; best: number };
    text: Record<string, string | number>;
  };
  function tick(elapsed = frame / 60, position?: readonly number[], start = false) {
    const entity = trial.progress(1)!.entity;
    const bodies = new Float32Array(position ? BODY_STRIDE : 0);
    if (position) bodies.set([RigidBody.handle[entity], ...position, 0, 0, 0, 1]);
    const out = structuredClone(
      guest.tick(
        createFrameInput({
          frame: frame++,
          elapsed,
          input,
          bodies,
          events: start ? [{ tag: 'start', val: { reason: 'playtest' } }] : [],
        }),
      ),
    );
    if (out.hud) hud = JSON.parse(out.hud) as typeof hud;
    input.keys.pressed.fill(0);
    input.keys.released.fill(0);
    return out;
  }
  return { input, tick, hud: () => hud };
}
function driving() {
  const t = boot();
  t.tick(0, undefined, true);
  t.tick(3);
  return t;
}
function finish(t: ReturnType<typeof boot>, time = 10, offset = 0) {
  // Real swept body positions; no direct crossGate calls.
  t.tick(4 + offset, [0, 2, 37]);
  t.tick(5 + offset, [0, 2, 41]);
  t.tick(6 + offset, [-38, 2, 40]);
  t.tick(7 + offset, [-42, 2, 40]);
  t.tick(8 + offset, [-40, 1, -2]);
  t.tick(9 + offset, [-40, 1, -6]);
  t.tick(time + offset, [-12, 2, 0]);
  t.tick(time + offset + 1, [-8, 2, 0]);
}
describe('off-road time trial', () => {
  it('boots locked, accepts the start contract and drives through keyboard input after countdown', () => {
    const t = boot();
    press(t.input, 'W');
    expect(
      t.tick(0).commands.find((c) => c.tag === 'set-vehicle-input')?.val.controls.throttle,
    ).toBe(0);
    t.tick(1, undefined, true);
    expect(t.hud().offroad.phase).toBe('countdown');
    expect(
      t.tick(3.9).commands.find((c) => c.tag === 'set-vehicle-input')?.val.controls.throttle,
    ).toBe(0);
    t.tick(4);
    const out = t.tick(4.1);
    expect(out.commands.find((c) => c.tag === 'set-vehicle-input')?.val.controls.throttle).toBe(1);
    expect(t.hud().offroad).toMatchObject({ phase: 'driving', gate: 1, total: 4 });
  });
  it('rejects skipped gates and backward crossings', () => {
    const t = driving();
    t.tick(4, [-38, 2, 40]);
    t.tick(5, [-42, 2, 40]);
    expect(trial.progress(1)?.nextGate).toBe(1);
    t.tick(6, [0, 2, 41]);
    t.tick(7, [0, 2, 37]);
    expect(trial.progress(1)?.nextGate).toBe(1);
  });
  it('finishes only after the ordered gates, freezes the timer and records a session best', () => {
    const t = driving();
    finish(t);
    expect(trial.progress(1)?.finishPlace).toBe(1);
    expect(t.hud().offroad.phase).toBe('finished');
    expect(t.hud().offroad).toMatchObject({ gate: 4, total: 4 });
    const time = t.hud().offroad.time;
    expect(time).toBeGreaterThan(7);
    expect(t.hud().offroad.best).toBe(time);
    t.tick(15);
    expect(t.hud().offroad.time).toBe(time);
    press(t.input, 'R');
    t.tick(16);
    release(t.input, 'R');
    expect(trial.progress(1)).toMatchObject({ nextGate: 1, completedLaps: 0, finishPlace: 0 });
    expect(t.hud().offroad).toMatchObject({ phase: 'countdown', best: time, time: 0 });
    t.tick(19);
    finish(t, 30, 16);
    expect(t.hud().offroad.phase).toBe('finished');
    expect(t.hud().offroad.time).toBeGreaterThan(time);
    expect(t.hud().offroad.best).toBe(time);
  });
  it('recovers at the last accepted gate without resetting the clock or progression', () => {
    const t = driving();
    t.tick(4, [0, 2, 37]);
    t.tick(5, [0, 2, 41]);
    press(t.input, 'R');
    const out = t.tick(6);
    expect(out.commands.some((c) => c.tag === 'reset-vehicle' && c.val.position.z === 42)).toBe(
      true,
    );
    expect(trial.progress(1)?.nextGate).toBe(2);
    expect(t.hud().offroad.time).toBe(3);
    release(t.input, 'R');
    expect(t.tick(7, [0, -10, 42]).commands.some((c) => c.tag === 'reset-vehicle')).toBe(true);
  });
  it('times out without awarding a best and retries from the start', () => {
    const t = driving();
    t.tick(183);
    expect(t.hud().offroad).toMatchObject({ phase: 'timeout', time: 180, best: 0 });
    press(t.input, 'R');
    const out = t.tick(184);
    expect(out.commands.some((c) => c.tag === 'reset-vehicle' && c.val.position.x === -7)).toBe(
      true,
    );
    expect(t.hud().offroad.phase).toBe('countdown');
  });
  it('does not award a best for a finish crossing after the deadline', () => {
    const t = driving();
    t.tick(4, [0, 2, 37]);
    t.tick(5, [0, 2, 41]);
    t.tick(6, [-38, 2, 40]);
    t.tick(7, [-42, 2, 40]);
    t.tick(8, [-40, 1, -2]);
    t.tick(9, [-40, 1, -6]);
    t.tick(182, [-12, 2, 0]);
    t.tick(184, [-8, 2, 0]);
    expect(trial.progress(1)?.finishPlace).toBe(1);
    expect(t.hud().offroad).toMatchObject({ phase: 'timeout', time: 180, best: 0 });
  });
  it.each([0, TOUCH_PAD_INDEX])('drives and recovers using physical/touch pad %s', (index) => {
    const t = driving();
    // The touch overlay uses the same axes as the physical left stick.
    t.input.gamepads.push({
      index,
      connected: true,
      axes: [0.5, -1, 0, 0],
      buttons: 0,
      pressed: 0,
      released: 0,
    });
    const out = t.tick(4);
    expect(
      out.commands.find((c) => c.tag === 'set-vehicle-input')?.val.controls.throttle,
    ).toBeGreaterThan(0);
    if (index === TOUCH_PAD_INDEX) press(t.input, 'TouchButton0');
    else t.input.gamepads[0].pressed = t.input.gamepads[0].buttons = 2;
    expect(t.tick(5).commands.some((c) => c.tag === 'reset-vehicle')).toBe(true);
  });
  it('publishes all required readouts and controls in the default HUD', () => {
    const t = driving();
    expect(t.hud().text).toHaveProperty('km/h');
    expect(t.hud().text).toHaveProperty('Time (s)');
    expect(t.hud().text.controls).toContain('Gamepad');
    expect(t.hud().text.controls).toContain('Touch');
    expect(t.hud().text.controls).toContain('R:');
  });
  it('authors all-wheel drive, long suspension and loose soil', () => {
    const car = level.actors.find((a) => a.name === '4x4')!;
    expect(car.props.wheels?.every((w) => w.driven && w.travel > 0.3 && w.springHz < 2)).toBe(true);
    expect(level.actors.filter((a) => a.class === 'VehicleGripVolume')).toHaveLength(2);
    expect(level.actors.some((a) => a.name === 'hill-climb' && a.rotation)).toBe(true);
    expect(level.actors.some((a) => a.name === 'ditch-north-bank')).toBe(true);
  });
});
