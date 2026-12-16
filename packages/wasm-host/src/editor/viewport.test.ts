import { describe, expect, it, vi } from 'vitest';
import { Vector3 } from 'three/webgpu';
import { createEditor, type EditorEvent } from './editor';
import { page } from './editor.testHelpers';
import type { CaptureResult, View } from '../view/types';

async function editing(component = false) {
  const test = page({ component });
  const editor = createEditor();
  editor.attach(test.host);
  await editor.enter();
  return { ...test, editor, actor: editor.actors()[0] };
}

describe('editor viewport navigation', () => {
  it('frames selection, entity boxes and all renderables, moving the orbit target', async () => {
    const { editor, controls, actor, host } = await editing(true);
    editor.select(actor.id);
    const bounds = editor.focusBounds();
    expect(bounds?.max[0]).toBeCloseTo(1.5);
    expect(editor.focus()).toBe(true);
    expect(controls.orbit.target.toArray()).toEqual(bounds?.center);
    expect(editor.focus({ min: [10, 2, -3], max: [12, 4, -1] })).toBe(true);
    expect(controls.orbit.target.toArray()).toEqual([11, 3, -2]);
    expect(editor.cameraCut()).toBe(true);
    expect(editor.frameAll()).toBe(true);
    expect(controls.orbit.target.toArray()).toEqual(editor.worldBounds()?.center);
    expect(() => editor.focus({ min: [2, 0, 0], max: [1, 0, 0] })).toThrow('bounds');
    host.engine.camera.updateMatrixWorld(true);
    for (const object of host.engine.graph.root.children) {
      const point = object.getWorldPosition(new Vector3()).project(host.engine.camera);
      expect(Math.abs(point.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(point.y)).toBeLessThanOrEqual(1);
    }
    editor.exit();
  });

  it.each(['top', 'bottom', 'front', 'back', 'left', 'right'] as const)(
    'uses real %s orthographic projection and restores perspective identity',
    async (axis) => {
      const { editor, host } = await editing();
      const camera = host.engine.camera;
      const initial = editor.camera.get();
      const originalProjection = camera.projectionMatrix.clone();
      editor.orthoView(axis, 12);
      expect(editor.camera.get().view).toBe(axis);
      expect((camera as unknown as { isOrthographicCamera: boolean }).isOrthographicCamera).toBe(
        true,
      );
      expect(camera.projectionMatrix.elements[15]).toBe(1);
      expect(editor.camera.unitsPerPixel()).toBeCloseTo(0.12);
      editor.camera.set({ zoom: 2, near: 0.2, far: 250 });
      expect(editor.camera.unitsPerPixel()).toBeCloseTo(0.06);
      editor.clipToSelectionOnFocus = true;
      editor.select(editor.actors()[0].id);
      editor.focus();
      expect(editor.camera.get().far).toBeGreaterThan(editor.camera.get().near);
      editor.orthoView('perspective');
      expect(editor.camera.get().position).toEqual(initial.position);
      expect(camera.projectionMatrix.equals(originalProjection)).toBe(true);
      editor.exit();
      expect(camera.isPerspectiveCamera).toBe(true);
      expect(Object.hasOwn(camera, 'isOrthographicCamera')).toBe(false);
      expect(Object.hasOwn(camera, 'updateProjectionMatrix')).toBe(false);
    },
  );

  it('keeps editor lenses across adapter writes and restores game lenses on exit', async () => {
    const { editor, host } = await editing();
    const camera = host.engine.camera;
    const initial = editor.camera.get();
    editor.camera.set({ fov: 42, near: 0.4, far: 500 });
    editor.holdCamera();
    camera.fov = 90;
    camera.near = 1;
    camera.far = 10;
    editor.update();
    expect([camera.fov, camera.near, camera.far]).toEqual([42, 0.4, 500]);
    expect(() => {
      editor.camera.set({ near: 600 });
    }).toThrow('lens');
    expect(editor.camera.constrainAspectRatio).toBe(false);
    editor.camera.reset();
    expect(editor.camera.get().fov).toBe(initial.fov);
    editor.camera.set({ fov: 35, zoom: 2 });
    editor.exit();
    expect([camera.fov, camera.near, camera.far, camera.zoom]).toEqual([
      initial.fov,
      initial.near,
      initial.far,
      initial.zoom,
    ]);
  });

  it('pilots component poses through transform events and ejects to the previous view', async () => {
    const { editor, actor, part, host, writes, meshes } = await editing(true);
    const events: EditorEvent[] = [];
    editor.on((event) => events.push(event));
    const before = editor.camera.get();
    editor.pilot(actor.id, part);
    expect(editor.piloted).toBe(actor.id);
    expect(editor.camera.get().position).toEqual([1, 0, 0]);
    editor.update();
    expect(writes).not.toHaveBeenCalled();
    host.engine.camera.position.x += 3;
    editor.update();
    expect(meshes.get(actor.entity)?.position.x).toBeCloseTo(3);
    expect(meshes.get(part)?.position.x).toBeCloseTo(4);
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'changed', id: actor.id, what: ['position', 'rotation'] }),
    );
    editor.setTransform(actor.id, { position: [8, 0, 0] });
    expect(editor.camera.get().position[0]).toBeCloseTo(9);
    const edited = writes.mock.calls.length;
    editor.update();
    expect(writes).toHaveBeenCalledTimes(edited);
    editor.eject();
    expect(editor.piloted).toBeNull();
    expect(editor.camera.get().position).toEqual(before.position);
    expect(events.filter((event) => event.type === 'piloted')).toEqual([
      { type: 'piloted', id: actor.id },
      { type: 'piloted', id: null },
    ]);
    editor.exit();
    expect(meshes.get(actor.entity)?.position.x).toBe(0);
    expect(meshes.get(part)?.position.x).toBe(1);
  });

  it('stores copied bookmarks including projection and compacts/clears slots', async () => {
    const { editor } = await editing();
    editor.orthoView('top', 40);
    editor.bookmarks.set(3, 'Top');
    const saved = editor.camera.get();
    saved.position[0] = 900;
    editor.orthoView('front', 8);
    editor.bookmarks.set(7);
    expect(editor.bookmarks.jump(3)).toBe(true);
    expect(editor.camera.get().view).toBe('top');
    expect(editor.camera.get().width).toBe(40);
    expect(editor.camera.get().position[0]).not.toBe(900);
    editor.bookmarks.compact();
    expect(editor.bookmarks.list().map((bookmark) => bookmark.slot)).toEqual([0, 1]);
    editor.bookmarks.clear(0);
    expect(editor.bookmarks.jump(0)).toBe(false);
    expect(() => {
      editor.bookmarks.set(10);
    }).toThrow('0–9');
    editor.bookmarks.clearAll();
    expect(editor.bookmarks.list()).toEqual([]);
    editor.exit();
  });

  it('uses configured fly speed and emits navigation begin/end', async () => {
    const { editor, host } = await editing();
    const events: EditorEvent[] = [];
    editor.on((event) => events.push(event));
    editor.cameraSpeed.set({ speed: 3, scalar: 2, distanceBased: false });
    expect(editor.cameraSpeed.get()).toEqual({ speed: 3, scalar: 2, distanceBased: false });
    expect(() => {
      editor.cameraSpeed.set({ scalar: 0 });
    }).toThrow('speed');
    const before = host.engine.camera.position.clone();
    const canvas = host.engine.renderer.domElement;
    canvas.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyW' }));
    editor.update(0.5);
    expect(host.engine.camera.position.distanceTo(before)).toBeCloseTo(3);
    expect(editor.fly.moving).toBe(true);
    canvas.dispatchEvent(Object.assign(new Event('keyup'), { code: 'KeyW' }));
    editor.update(0.5);
    expect(editor.fly.moving).toBe(false);
    expect(events.filter((event) => event.type === 'navigation')).toEqual([
      { type: 'navigation', moving: true },
      { type: 'navigation', moving: false },
    ]);
    editor.exit();
  });

  it('routes requested screenshot resolution and editor pose to page capture', async () => {
    const { editor } = await editing();
    const holder = globalThis as { __gameable?: { view?: View } };
    const previous = holder.__gameable;
    const capture = vi.fn<(options?: Parameters<View['capture']>[0]) => Promise<CaptureResult>>();
    capture.mockResolvedValue({
      dataUrl: 'data:image/jpeg;base64,',
      width: 3840,
      height: 2160,
      camera: { position: [0, 0, 0], target: [0, 0, -1], fovYDeg: 70, up: [0, 1, 0] },
    });
    holder.__gameable = { view: { capture } as unknown as View };
    try {
      await editor.screenshot({ width: 3840, height: 2160 });
      expect(capture).toHaveBeenCalledWith(
        expect.objectContaining({
          width: 3840,
          height: 2160,
          from: editor.camera.get().position,
          fovYDeg: editor.camera.get().fov,
        }),
      );
      editor.orthoView('top');
      expect(() => editor.screenshot()).toThrow('orthographic');
    } finally {
      holder.__gameable = previous;
      editor.exit();
    }
  });
});

it('exposes viewport rays, rotation resets and camera creation requests without game edits', async () => {
  const { editor, writes, host } = await editing();
  const events: EditorEvent[] = [];
  editor.on((event) => events.push(event));
  editor.camera.set({ rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2] });
  expect(editor.camera.forward()[0]).toBeCloseTo(-1);
  editor.camera.removeRotation({ yaw: true, pitch: true, roll: true });
  const forward = editor.camera.forward();
  expect(forward[0]).toBeCloseTo(0);
  expect(forward[1]).toBeCloseTo(0);
  expect(forward[2]).toBeCloseTo(-1);
  expect(editor.cursorRay(0, 0).origin).toEqual(host.engine.camera.position.toArray());
  editor.createCamera();
  expect(events.at(-1)).toEqual({ type: 'cameraRequested', camera: editor.camera.get() });
  expect(writes).not.toHaveBeenCalled();
  editor.orthoView('front');
  const left = editor.cursorRay(-0.5, 0);
  const right = editor.cursorRay(0.5, 0);
  expect(left.direction).toEqual(right.direction);
  expect(left.origin).not.toEqual(right.origin);
  editor.exit();
});

it('keeps independent perspective and orthographic diagnostic selections', async () => {
  const { editor } = await editing();
  editor.viewMode.set('wireframe');
  editor.orthoView('top');
  expect(editor.viewMode.get()).toBe('lit');
  editor.viewMode.buffer('depth');
  expect(editor.viewMode.buffer()).toBe('depth');
  expect(editor.showFlags.get('buffer')).toBe(true);
  editor.orthoView('perspective');
  expect(editor.viewMode.get()).toBe('wireframe');
  expect(editor.viewMode.get('orthographic')).toBe('depth');
  editor.exit();
});
