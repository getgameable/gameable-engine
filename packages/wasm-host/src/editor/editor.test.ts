import { describe, expect, it } from 'vitest';
import { TRANSFORM_FLAGS } from '@gameable/sdk';
import { Vector3 } from 'three/webgpu';
import { createEditor, type EditorControls, type EditorEvent } from './editor';
import { editorOf, publishEditor } from './page';
import { page, fakeControls } from './editor.testHelpers';

describe('the page editor', () => {
  it('pauses the game, suspends input, lists the guest actors with their sources, and exits clean', async () => {
    const { host, input, time } = page();
    const editor = createEditor();
    const events: EditorEvent[] = [];
    editor.on((e) => events.push(e));
    expect(() => editor.enter()).toThrow('no host loop');
    editor.attach(host);
    await editor.enter();
    expect(editor.active).toBe(true);
    expect(time.timeScale).toBe(0);
    expect(input.suspend).toHaveBeenCalledTimes(1);

    const actors = editor.actors();
    expect(actors.map((a) => [a.class, a.name, a.editable, a.source])).toEqual([
      ['Door', 'exit', true, { level: 'main', entry: 0 }],
      ['PlayerStart', 'PlayerStart1', true, { level: 'main', entry: 1 }],
    ]);
    expect(actors[0].yaw).toBe(90);
    expect(actors[0].position).toEqual([0, 0, 0]);
    expect(editor.classes()).toEqual(['Door', 'PlayerStart']);
    expect(editor.levels()).toEqual({ names: ['main'], current: 'main', place: 'env.arena' });

    editor.exit();
    expect(editor.active).toBe(false);
    expect(time.timeScale).toBe(1);
    expect(input.resume).toHaveBeenCalledTimes(1);
    expect(events.map((e) => e.type)).toEqual(['entered', 'exited']);
  });

  it('picks the actor under a point, moves it through the adapter, and puts it back on exit', async () => {
    const { host, controls, writes, bodies, meshes } = page();
    const editor = createEditor();
    editor.attach(host);
    await editor.enter();
    const events: EditorEvent[] = [];
    editor.on((e) => events.push(e));

    const door = editor.actors()[0];
    expect(editor.pick(0, 0)?.id).toBe(door.id);
    expect(editor.pick(0.9, 0.9)).toBeNull();

    editor.select(door.id);
    expect(editor.selected).toBe(door.id);
    const mesh = meshes.get(door.entity);
    if (!mesh) throw new Error('no mesh');
    // The gizmo holds the editor's handle, stood where the door is.
    const handle = controls.gizmo.object;
    if (!handle) throw new Error('no handle');
    expect(handle).not.toBe(mesh);
    expect(handle.position.toArray()).toEqual([0, 0, 0]);
    expect(handle.quaternion.y).toBeCloseTo(Math.SQRT1_2, 5);

    // The gizmo moved the handle: the door's object, the store and the body hear of it, as a teleport.
    handle.position.set(3, 1.2, -10.5);
    controls.listeners.get('objectChange')?.({});
    expect(mesh.position.toArray()).toEqual([3, 1.2, -10.5]);
    expect(writes).toHaveBeenCalledWith(
      door.entity,
      TRANSFORM_FLAGS.POSITION |
        TRANSFORM_FLAGS.ROTATION |
        TRANSFORM_FLAGS.SCALE |
        TRANSFORM_FLAGS.TELEPORT,
      [3, 1.2, -10.5],
      [0, expect.closeTo(Math.SQRT1_2, 5), 0, expect.closeTo(Math.SQRT1_2, 5)],
      [1, 1, 1],
    );
    expect(bodies).toHaveBeenCalledWith(
      7,
      { x: 3, y: 1.2, z: -10.5 },
      {
        x: 0,
        y: expect.closeTo(Math.SQRT1_2, 5) as number,
        z: 0,
        w: expect.closeTo(Math.SQRT1_2, 5) as number,
      },
      true,
    );
    const changed = events.find((e) => e.type === 'changed');
    expect(changed).toMatchObject({
      id: door.id,
      what: ['position'],
      position: [3, 1.2, -10.5],
      yaw: expect.closeTo(90, 3) as number,
    });
    expect(editor.actors()[0].position).toEqual([3, 1.2, -10.5]);

    // The inspector turns it: the event says only the rotation moved.
    editor.setTransform(door.id, { yaw: -90 });
    expect(events.at(-1)).toMatchObject({ type: 'changed', what: ['rotation'] });
    expect(editor.actors()[0].yaw).toBeCloseTo(-90, 3);
    expect(editor.actors()[0].rotation[1]).toBeCloseTo(-Math.SQRT1_2, 5);

    // Nothing but a level actor moves.
    editor.select(null);
    expect(editor.selected).toBeNull();

    editor.exit();
    expect(mesh.position.toArray()).toEqual([0, 0, 0]);
    expect(writes).toHaveBeenLastCalledWith(
      door.entity,
      expect.any(Number),
      [0, 0, 0],
      [0, expect.closeTo(Math.SQRT1_2, 5), 0, expect.closeTo(Math.SQRT1_2, 5)],
      [1, 1, 1],
    );
  });

  it("moves an actor's drawn components with its root, and puts them back on exit", async () => {
    const { host, controls, meshes, part } = page({ component: true });
    const editor = createEditor();
    editor.attach(host);
    await editor.enter();
    const door = editor.actors()[0];
    const root = meshes.get(door.entity);
    const partMesh = meshes.get(part);
    if (!root || !partMesh) throw new Error('no meshes');
    editor.select(door.id);
    const handle = controls.gizmo.object;
    if (!handle) throw new Error('no handle');

    // Moved: the part keeps its metre to the root's +X.
    handle.position.set(3, 0, 0);
    controls.listeners.get('objectChange')?.({});
    expect(root.position.toArray()).toEqual([3, 0, 0]);
    expect(partMesh.position.x).toBeCloseTo(4, 5);
    expect(partMesh.position.z).toBeCloseTo(0, 5);

    // Turned to face +Z (the door faced +X): the part swings round with it.
    editor.setTransform(door.id, { yaw: 0 });
    expect(partMesh.position.x).toBeCloseTo(3, 5);
    expect(partMesh.position.z).toBeCloseTo(1, 5);
    expect(handle.quaternion.y).toBeCloseTo(0, 5);

    editor.exit();
    expect(root.position.toArray()).toEqual([0, 0, 0]);
    expect(partMesh.position.toArray()).toEqual([1, 0, 0]);
    expect(host.engine.scene.children).not.toContain(handle);
  });

  it('holds the orbit camera across the adapter frame write, and stands down when exit comes while entering', async () => {
    const { host, controls, time, input } = page();
    const editor = createEditor();
    editor.attach(host);
    await editor.enter();
    const camera = host.engine.camera;
    camera.position.set(1, 2, 3);
    editor.holdCamera();
    camera.position.set(9, 9, 9); // the adapter's own camera write
    editor.update();
    expect(camera.position.toArray()).toEqual([1, 2, 3]);
    expect(controls.orbit.update).toHaveBeenCalled();
    editor.exit();

    // exit() during enter(): the loaded controls are thrown away and the game is not paused.
    let give: (controls: EditorControls) => void = () => undefined;
    const late = fakeControls();
    host.controls = () =>
      new Promise<EditorControls>((resolve) => {
        give = resolve;
      });
    const entering = editor.enter();
    editor.exit();
    give(late);
    await entering;
    expect(editor.active).toBe(false);
    expect(time.timeScale).toBe(1);
    expect(late.gizmo.dispose).toHaveBeenCalled();
    expect(late.orbit.dispose).toHaveBeenCalled();
    expect(input.suspend).toHaveBeenCalledTimes(1);

    // And an enter after that still works.
    host.controls = () => Promise.resolve(fakeControls());
    await editor.enter();
    expect(editor.active).toBe(true);
    editor.exit();
  });

  it("waits for the level's actors to reach the page before pausing, a frame at a time", async () => {
    const { host, time, doorEntity, transforms } = page({ unplaced: true });
    const editor = createEditor();
    editor.attach(host);
    let entered = false;
    const entering = editor.enter().then(() => {
      entered = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(entered).toBe(false);
    expect(time.timeScale).toBe(1);
    // Two frames with nothing placed yet: still waiting.
    editor.update();
    await new Promise((resolve) => setTimeout(resolve, 0));
    editor.update();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(entered).toBe(false);
    // The first step lands the door's transform: the next frame lets the enter through.
    transforms.setPosition(doorEntity, 1, 1.25, -10.5);
    transforms.snap(doorEntity);
    editor.update();
    await entering;
    expect(entered).toBe(true);
    expect(time.timeScale).toBe(0);
    expect(editor.actors()[0].position).toEqual([1, 1.25, -10.5]);
    editor.exit();

    // An exit during the wait cancels it on the next frame.
    const { host: again, time: time2 } = page({ unplaced: true });
    const other = createEditor();
    other.attach(again);
    const waiting = other.enter();
    await new Promise((resolve) => setTimeout(resolve, 0));
    other.exit();
    other.update();
    await waiting;
    expect(other.active).toBe(false);
    expect(time2.timeScale).toBe(1);
  });

  it('leaves input suspended on exit when it was suspended before entering', async () => {
    const { host, input } = page();
    input.suspended = true;
    const editor = createEditor();
    editor.attach(host);
    await editor.enter();
    expect(input.suspend).not.toHaveBeenCalled();
    editor.exit();
    expect(input.resume).not.toHaveBeenCalled();
  });

  it('flies the orbit camera with WASD, the arrow keys, Q and E, and faster with Shift', async () => {
    const { host, controls } = page();
    const editor = createEditor();
    editor.attach(host);
    await editor.enter();
    const camera = host.engine.camera;
    const canvas = host.engine.renderer.domElement;
    const key = (type: 'keydown' | 'keyup', code: string, shiftKey = false) =>
      canvas.dispatchEvent(Object.assign(new Event(type), { code, shiftKey }));
    const before = camera.position.clone();
    const target = controls.orbit.target.clone();
    const forward = target.clone().sub(before).normalize();
    // W: forward, the orbit's distance (4 m) per second, camera and target together.
    key('keydown', 'KeyW');
    editor.update(0.5);
    expect(camera.position.distanceTo(before.clone().addScaledVector(forward, 2))).toBeLessThan(
      1e-6,
    );
    expect(
      controls.orbit.target.distanceTo(target.clone().addScaledVector(forward, 2)),
    ).toBeLessThan(1e-6);
    key('keyup', 'KeyW');
    editor.update(0.5);
    expect(camera.position.distanceTo(before.clone().addScaledVector(forward, 2))).toBeLessThan(
      1e-6,
    );
    // Shift + the left arrow: to the camera's left, four times as fast.
    const from = camera.position.clone();
    key('keydown', 'ArrowLeft', true);
    editor.update(0.25);
    const right = forward
      .clone()
      .cross(new Vector3(0, 1, 0))
      .normalize();
    expect(camera.position.distanceTo(from.clone().addScaledVector(right, -4))).toBeLessThan(1e-6);
    key('keyup', 'ArrowLeft');
    // E: up in the world.
    const low = camera.position.y;
    key('keydown', 'KeyE');
    editor.update(0.5);
    expect(camera.position.y).toBeCloseTo(low + 2, 5);
    // The window losing focus forgets the keys held: no keyup comes for them.
    key('keyup', 'KeyE');
    key('keydown', 'KeyW');
    canvas.dispatchEvent(new Event('blur'));
    const blurred = camera.position.clone();
    editor.update(0.5);
    expect(camera.position.distanceTo(blurred)).toBeLessThan(1e-9);
    // Exit forgets the keys held: the next enter starts still.
    editor.exit();
    await editor.enter();
    const still = host.engine.camera.position.clone();
    editor.update(0.5);
    expect(host.engine.camera.position.distanceTo(still)).toBeLessThan(1e-9);
    editor.exit();
  });

  it('says what a click hit when it is no actor, and nothing for the sky', async () => {
    const { host } = page();
    const editor = createEditor();
    editor.attach(host);
    await editor.enter();
    const events: EditorEvent[] = [];
    editor.on((e) => events.push(e));
    const canvas = host.engine.renderer.domElement;
    const click = (clientX: number, clientY: number) => {
      for (const type of ['pointerdown', 'pointerup'] as const)
        canvas.dispatchEvent(Object.assign(new Event(type), { clientX, clientY, button: 0 }));
    };
    // The mesh at x = 6 belongs to an entity that is no actor.
    host.engine.graph.root.updateMatrixWorld(true);
    const ndc = new Vector3(6, 0, 0).project(host.engine.camera);
    const at = { x: ((ndc.x + 1) / 2) * 100, y: ((1 - ndc.y) / 2) * 100 };
    click(at.x, at.y);
    const missed = events.at(-1) as { type: string; entity: number; x: number; y: number };
    expect(missed.type).toBe('missed');
    expect(missed.entity).toBeGreaterThan(0);
    expect(missed).toMatchObject({ x: at.x, y: at.y });
    // The sky: nothing selected, nothing said.
    events.length = 0;
    click(95, 5);
    expect(events.some((e) => e.type === 'missed')).toBe(false);
    editor.exit();
  });

  it('finds the ground on the y = 0 plane without physics, and asks for a level', async () => {
    const { host } = page();
    const editor = createEditor();
    editor.attach(host);
    await editor.enter();
    const ground = editor.groundPoint(0, 0);
    expect(ground).not.toBeNull();
    expect(ground?.[1]).toBe(0);
    expect(Math.abs(ground?.[0] ?? 1)).toBeLessThan(1e-6);
    const asked: string[] = [];
    editor.on((e) => {
      if (e.type === 'levelRequested') asked.push(e.name);
    });
    editor.loadLevel('cave');
    expect(asked).toEqual(['cave']);
    editor.exit();
  });

  it('is published on the page', () => {
    const editor = createEditor();
    publishEditor(editor);
    expect(editorOf()).toBe(editor);
    expect((globalThis as { __gameable?: { editor?: unknown } }).__gameable?.editor).toBe(editor);
  });
});

it('changes transform mode and applies documented snap sizes', async () => {
  const { host, controls } = page();
  const editor = createEditor();
  editor.attach(host);
  await editor.enter();
  try {
    editor.setTransformMode('rotate');
    expect(editor.transformMode).toBe('rotate');
    expect(controls.gizmo.setMode).toHaveBeenLastCalledWith('rotate');
    editor.snap(true);
    expect(controls.gizmo.setTranslationSnap).toHaveBeenLastCalledWith(0.25);
    expect(controls.gizmo.setRotationSnap).toHaveBeenLastCalledWith(Math.PI / 12);
    expect(controls.gizmo.setScaleSnap).toHaveBeenLastCalledWith(0.1);
    editor.snap(false);
    expect(controls.gizmo.setTranslationSnap).toHaveBeenLastCalledWith(null);
    expect(controls.gizmo.setRotationSnap).toHaveBeenLastCalledWith(null);
    expect(controls.gizmo.setScaleSnap).toHaveBeenLastCalledWith(null);
  } finally {
    editor.exit();
  }
});
