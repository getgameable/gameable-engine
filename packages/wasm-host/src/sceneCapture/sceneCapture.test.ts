import { describe, expect, it, vi } from 'vitest';
import {
  ClippingGroup,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
} from 'three/webgpu';
import type { MaterialValue } from '@gameable/sdk';
import { SceneCaptures } from './index';
import { CaptureRender } from './render';
import { captureHarness } from './testSupport';

function setup() {
  const h = captureHarness();
  const captures = new SceneCaptures(h.engine, h.resolve);
  const param = (entity: number, name: string, value: number | boolean): void => {
    const wire: MaterialValue =
      typeof value === 'number' ? { tag: 'scalar', val: value } : { tag: 'boolean', val: value };
    captures.parameter(entity, 'sceneCapture.' + name, wire);
  };
  param(1, 'enabled', true);
  param(1, 'everyFrame', false);
  param(1, 'onMovement', false);
  return { ...h, captures, param };
}

describe('scene capture scheduling', () => {
  it('renders only demanded captures, coalesces once requests and restores material bindings', () => {
    const h = setup();
    const original = h.screen.material;
    h.captures.update();
    expect(h.render).not.toHaveBeenCalled();
    h.param(2, 'bind.0', 1);
    h.captures.update();
    expect(h.render).toHaveBeenCalledTimes(1);
    expect(h.screen.material).not.toBe(original);
    expect((h.screen.material as MeshStandardMaterial).map).not.toBeNull();
    h.captures.update();
    expect(h.render).toHaveBeenCalledTimes(1);
    h.param(1, 'request', 2);
    h.param(1, 'request', 3);
    h.captures.update();
    expect(h.render).toHaveBeenCalledTimes(2);
    h.param(2, 'bind.0', 0);
    expect(h.screen.material).toBe(original);
    h.param(1, 'request', 4);
    h.captures.update();
    expect(h.render).toHaveBeenCalledTimes(2);
    h.captures.dispose();
  });

  it('schedules every-frame and parent movement while paused captures retain pending requests', () => {
    const h = setup();
    h.param(2, 'bind.0', 1);
    h.captures.update();
    h.param(1, 'onMovement', true);
    h.captures.update();
    const baseline = h.render.mock.calls.length;
    h.captures.update();
    expect(h.render).toHaveBeenCalledTimes(baseline);
    const parent = new Object3D();
    h.scene.add(parent);
    parent.add(h.owner);
    parent.position.x = 2;
    h.captures.update();
    expect(h.render).toHaveBeenCalledTimes(baseline + 1);
    h.param(1, 'everyFrame', true);
    h.captures.update();
    h.captures.update();
    expect(h.render).toHaveBeenCalledTimes(baseline + 3);
    h.param(1, 'enabled', false);
    h.param(1, 'request', 9);
    h.captures.update();
    expect(h.render).toHaveBeenCalledTimes(baseline + 3);
    h.param(1, 'enabled', true);
    h.captures.update();
    expect(h.render).toHaveBeenCalledTimes(baseline + 4);
    h.captures.dispose();
  });

  it('honours explicit empty show-only, hidden filters and priority, without GPU feedback', () => {
    const h = setup();
    h.param(2, 'bind.0', 1);
    h.param(1, 'primitiveRenderMode', 1);
    h.render.mockImplementation(() => {
      expect(h.subject.visible).toBe(false);
      expect(h.screen.visible).toBe(false);
      expect(h.hidden.visible).toBe(false);
    });
    h.captures.update();
    expect(h.subject.visible).toBe(true);
    expect(h.hidden.visible).toBe(false);
    h.param(1, 'showOnlyComponents.3', true);
    h.param(1, 'hiddenComponents.3', true);
    h.captures.update();
    expect(h.subject.visible).toBe(true);
    const other = new Mesh();
    other.position.x = 99;
    h.scene.add(other);
    h.objects.set(5, other);
    h.param(5, 'enabled', true);
    h.param(5, 'priority', 10);
    h.param(3, 'bind.0', 5);
    h.param(1, 'request', 11);
    h.render.mockImplementation(() => {});
    h.captures.update();
    expect(h.render.mock.calls.at(-2)?.[1].position.x).toBe(99);
    expect(h.render.mock.calls.at(-1)?.[1].position.x).toBe(0);
    h.captures.dispose();
  });

  it('ignores ordinary uniforms and survives old-host-style field replay and capture destruction', () => {
    const h = setup();
    expect(h.captures.parameter(3, 'color', { tag: 'scalar', val: 1 })).toBe(false);
    h.param(2, 'bind.0', 1);
    h.captures.update();
    const bound = h.screen.material;
    h.param(1, 'destroy', true);
    expect(h.screen.material).not.toBe(bound);
    h.param(1, 'enabled', true); // stale persisted uniforms cannot resurrect a tombstone
    h.param(2, 'bind.0', 1);
    h.captures.update();
    expect(h.render).toHaveBeenCalledTimes(1);
    h.param(1, 'destroy', false);
    h.param(1, 'enabled', true);
    h.captures.update();
    expect(h.render).toHaveBeenCalledTimes(2);
    h.captures.dispose();
  });
});

describe('scene capture render transaction', () => {
  it('owns target size and source materials and restores every shared state after failure', () => {
    const h = captureHarness();
    const capture = new CaptureRender(1);
    const c = capture.parameters.config;
    c.width = 320;
    c.height = 180;
    c.source = 'normal';
    c.clipPlane.enabled = true;
    capture.prepare(h.engine, h.owner);
    const originalChildren = h.scene.children;
    const previous = h.state.target;
    const override = h.scene.overrideMaterial;
    h.render.mockImplementation((_scene, camera) => {
      expect(camera).not.toBe(h.engine.camera);
      expect(h.state.target?.width).toBe(320);
      expect(h.scene.overrideMaterial).not.toBe(override);
      expect(h.scene.children[0]).toBeInstanceOf(ClippingGroup);
      throw new Error('render failure');
    });
    expect(() => {
      capture.render(h.engine, h.resolve);
    }).toThrow('render failure');
    expect(h.scene.children).toBe(originalChildren);
    expect(h.scene.overrideMaterial).toBe(override);
    expect(h.state.target).toBe(previous);
    expect(h.state.viewport.toArray()).toEqual([1, 2, 3, 4]);
    expect(h.state.scissor.toArray()).toEqual([5, 6, 7, 8]);
    expect(h.state.scissorTest).toBe(true);
    expect(h.renderer.autoClear).toBe(false);
    expect(h.hidden.visible).toBe(false);
    const target = capture.target;
    const disposed = vi.fn<() => void>();
    target?.addEventListener('dispose', disposed);
    capture.dispose();
    expect(disposed).toHaveBeenCalledOnce();
  });

  it('uses source materials, independent orthographic/custom projection and viewport target sizing', () => {
    const h = captureHarness();
    const capture = new CaptureRender(1);
    const c = capture.parameters.config;
    c.useViewportSize = true;
    c.fullResolution = true;
    c.divisorX = 2;
    c.divisorY = 3;
    c.projection = 'orthographic';
    c.orthoWidth = 20;
    const original = h.subject.material;
    for (const source of ['depth', 'normal', 'baseColor', 'sceneColor', 'finalColor'] as const) {
      c.source = source;
      capture.prepare(h.engine, h.owner);
      h.render.mockImplementation(() => {
        if (source === 'depth' || source === 'normal')
          expect(h.scene.overrideMaterial).not.toBeNull();
        if (source === 'baseColor') expect(h.subject.material).not.toBe(original);
      });
      capture.render(h.engine, h.resolve);
      expect(h.subject.material).toBe(original);
      expect(capture.target?.width).toBe(800);
      expect(capture.target?.height).toBe(400);
    }
    c.projection = 'perspective';
    c.useCustomProjection = true;
    c.projectionMatrix = new PerspectiveCamera(42, 2, 0.2, 70).projectionMatrix.toArray();
    capture.prepare(h.engine, h.owner);
    expect(capture.lens.camera.projectionMatrix.elements).toEqual(c.projectionMatrix);
    capture.dispose();
  });
});

it('assembles orthographic tiles with one scene render per frame and resets accumulation on request', () => {
  const h = captureHarness();
  const capture = new CaptureRender(1);
  const c = capture.parameters.config;
  c.projection = 'orthographic';
  c.everyFrame = false;
  c.onMovement = false;
  c.width = 9;
  c.height = 7;
  c.tiling = { enabled: true, columns: 2, rows: 2 };
  const viewports: number[][] = [];
  const clears: boolean[] = [];
  h.render.mockImplementation(() => {
    viewports.push(capture.target?.viewport.toArray() ?? []);
    clears.push(h.renderer.autoClear);
  });
  for (let i = 0; i < 5; i++) {
    capture.prepare(h.engine, h.owner);
    if (capture.needsRender(1)) capture.render(h.engine, h.resolve);
  }
  expect(h.render).toHaveBeenCalledTimes(4);
  expect(viewports).toEqual([
    [0, 4, 4, 3],
    [4, 4, 5, 3],
    [0, 0, 4, 4],
    [4, 0, 5, 4],
  ]);
  expect(clears).toEqual([false, false, false, false]);
  expect(h.renderer.clear).toHaveBeenCalledOnce();
  capture.parameters.requested = true;
  capture.prepare(h.engine, h.owner);
  capture.render(h.engine, h.resolve);
  expect(viewports.at(-1)).toEqual(viewports[0]);
  capture.dispose();
});
