import { describe, expect, it } from 'vitest';
import { createTopDownCamera, topDownEye, topDownForward } from './index';
import { cameraFixture } from './testSupport';
import { keyIndex, TOUCH_PAD_INDEX, writeKeyBit } from '../../keycodes';
import { runScene } from '../../actors/premade/scene/testSupport';
import { prefab } from '../../prefab';
import { Transform } from '../../ecs';

const out = { x: 0, y: 0, z: 0 };

describe('top-down camera', () => {
  it('computes the eye at yaw zero, quarter-turn and straight down', () => {
    const rig = createTopDownCamera({ pitch: Math.PI / 6, distance: 10 });
    rig.focusOn({ x: 1, y: 2, z: 3 });
    expect(topDownEye(rig.state, out)).toBe(out);
    expect(out.x).toBe(1);
    expect(out.y).toBeCloseTo(7);
    expect(out.z).toBeCloseTo(3 + 5 * Math.sqrt(3));
    rig.rotate(Math.PI / 2);
    topDownEye(rig.state, out);
    expect(out.x).toBeCloseTo(1 + 5 * Math.sqrt(3));
    expect(out.z).toBeCloseTo(3);
    rig.state.pitch = Math.PI / 2;
    topDownEye(rig.state, out);
    expect(out.x).toBeCloseTo(1);
    expect(out.y).toBeCloseTo(12);
    expect(out.z).toBeCloseTo(3);
  });

  it('provides unit forward and pans along yaw-relative right/forward', () => {
    for (const yaw of [0, Math.PI / 2, Math.PI, -0.4]) {
      const rig = createTopDownCamera();
      rig.rotate(yaw);
      expect(topDownForward(yaw, out)).toBe(out);
      expect(Math.hypot(out.x, out.z)).toBeCloseTo(1);
      expect(out.y).toBe(0);
      rig.pan(0, 2);
      expect(rig.state.focus.x).toBeCloseTo(out.x * 2);
      expect(rig.state.focus.z).toBeCloseTo(out.z * 2);
      rig.focusOn({ x: 0, y: 0, z: 0 });
      rig.pan(3, 0);
      expect(rig.state.focus.x).toBeCloseTo(Math.cos(yaw) * 3);
      expect(rig.state.focus.z).toBeCloseTo(-Math.sin(yaw) * 3);
    }
    topDownForward(0, out);
    expect(out.z).toBe(-1);
  });

  it('uses defaults, clamps zoom, focus jumps and pans to bounds', () => {
    const rig = createTopDownCamera({ bounds: { min: [-2, -3], max: [4, 5] } });
    expect(rig.state.pitch).toBeCloseTo((55 * Math.PI) / 180);
    expect(rig.state.distance).toBe(14);
    expect(rig.state.fovYDeg).toBe(45);
    rig.zoom(0.01);
    expect(rig.state.distance).toBe(6);
    rig.zoom(100);
    expect(rig.state.distance).toBe(40);
    rig.focusOn({ x: 99, y: 2, z: -99 });
    expect(rig.state.focus).toEqual({ x: 4, y: 2, z: -3 });
    rig.pan(-100, -100);
    expect(rig.state.focus).toEqual({ x: -2, y: 2, z: 5 });
  });

  it('writes the eye, target and fov with reusable camera storage', () => {
    const { ctx, output } = cameraFixture();
    const rig = createTopDownCamera();
    rig.update(ctx, 1 / 60);
    const position = output.position,
      target = output.target;
    topDownEye(rig.state, out);
    expect(output.position.x).toBeCloseTo(out.x);
    expect(output.position.y).toBeCloseTo(out.y);
    expect(output.position.z).toBeCloseTo(out.z);
    expect(output.target).toEqual(rig.state.focus);
    expect(output.fovYDeg).toBe(45);
    rig.pan(1, 2);
    rig.update(ctx, 1 / 60);
    expect(output.position).toBe(position);
    expect(output.target).toBe(target);
  });

  it('reads keys/arrows, rotates, and scales pan with distance and dt', () => {
    const { ctx, lanes } = cameraFixture();
    const rig = createTopDownCamera({ distance: 10 });
    writeKeyBit(lanes.keysDown, keyIndex('ArrowUp'), true);
    rig.update(ctx, 0.5);
    expect(rig.state.focus.z).toBe(-5);
    writeKeyBit(lanes.keysDown, keyIndex('E'), true);
    rig.update(ctx, 1);
    expect(rig.state.yaw).toBeCloseTo(Math.PI / 2);
    expect(rig.state.focus.x).toBeCloseTo(-10);
    lanes.focused = false;
    rig.update(ctx, 1);
    expect(rig.state.focus.x).toBeCloseTo(-10);
  });

  it('supports rebound keys, middle drag, wheel and touch drag/pinch', () => {
    const { ctx, lanes } = cameraFixture();
    const rig = createTopDownCamera({ keys: { up: 'I' } });
    writeKeyBit(lanes.keysDown, keyIndex('W'), true);
    rig.update(ctx, 1);
    expect(rig.state.focus.z).toBe(0);
    writeKeyBit(lanes.keysDown, keyIndex('I'), true);
    rig.update(ctx, 1);
    expect(rig.state.focus.z).toBe(-14);
    lanes.keysDown.fill(0);
    lanes.mouse.buttons = 4;
    lanes.mouse.dx = 20;
    lanes.mouse.dy = 10;
    lanes.mouse.wheel = 1;
    rig.update(ctx, 0);
    expect(rig.state.focus.x).toBeLessThan(0);
    expect(rig.state.focus.z).toBeLessThan(-14);
    expect(rig.state.distance).toBeCloseTo(15.4);
    lanes.gamepadCount = 1;
    lanes.gamepads[0].connected = true;
    lanes.gamepads[0].index = TOUCH_PAD_INDEX;
    lanes.gamepads[0].axes[4] = 1;
    lanes.mouse.buttons = 1;
    lanes.mouse.wheel = 0;
    const x = rig.state.focus.x;
    rig.update(ctx, 0);
    expect(rig.state.focus.x).toBeLessThan(x);
    expect(rig.state.distance).toBeCloseTo(7.7);
  });

  it('edge pans only when enabled and uses viewport resize events', () => {
    const { ctx, lanes } = cameraFixture();
    lanes.mouse.locked = false;
    lanes.mouse.x = 990;
    lanes.mouse.y = 300;
    const rig = createTopDownCamera({ edgePan: true });
    (ctx.events as unknown[]).push({
      tag: 'resized',
      val: { width: 1000, height: 600, devicePixelRatio: 1 },
    });
    rig.update(ctx, 1);
    expect(rig.state.focus.x).toBe(14);
    createTopDownCamera().update(ctx, 1);
    lanes.mouse.x = -1;
    rig.update(ctx, 1);
    expect(rig.state.focus.x).toBe(14);
  });

  it('follows Transform, restores follow from JSON and breaks on pan input', () => {
    const rig = createTopDownCamera();
    runScene({
      init(ctx) {
        const entity = ctx.spawn(prefab({}), { x: 2, y: 3, z: 4 });
        rig.follow(entity);
        const saved = JSON.parse(JSON.stringify(rig.state)) as typeof rig.state;
        rig.follow(0);
        Object.assign(rig.state, saved);
        const { ctx: controls, lanes } = cameraFixture();
        rig.update(controls, 0);
        expect(rig.state.focus).toEqual({ x: 2, y: 3, z: 4 });
        Transform.x[entity] = 7;
        rig.update(controls, 0);
        expect(rig.state.focus.x).toBe(7);
        writeKeyBit(lanes.keysDown, keyIndex('D'), true);
        rig.update(controls, 1);
        Transform.x[entity] = 100;
        lanes.keysDown.fill(0);
        rig.update(controls, 0);
        expect(rig.state.focus.x).toBe(21);
        rig.follow(entity);
        rig.follow(0);
        rig.update(controls, 0);
        expect(rig.state.focus.x).toBe(21);
      },
    });
  });

  it('rejects invalid settings', () => {
    for (const options of [
      { pitch: 0 },
      { pitch: 2 },
      { minDistance: 0 },
      { maxDistance: 1 },
      { distance: NaN },
      { fovYDeg: 180 },
      { bounds: { min: [2, 0] as [number, number], max: [1, 2] as [number, number] } },
    ])
      expect(() => createTopDownCamera(options)).toThrow();
  });
});
