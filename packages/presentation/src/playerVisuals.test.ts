// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { Group, Mesh, BoxGeometry, MeshStandardNodeMaterial } from 'three/webgpu';
import fixture from './fixtures/race.json';
import { parseSettings } from './settings';
import { installPlayerVisuals } from './playerVisuals';
import { arrivalScale, contactFloor } from './courseVisualModel';
import { model } from './testing';
import { mockCanvas, visualHost } from './visualTesting';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});
it('bounds the arrival bounce and selects the highest support below the feet', () => {
  const { gameplay } = parseSettings(fixture);
  expect(contactFloor(gameplay!.floors, 0, 3.15, -2)).toBe(2);
  expect(contactFloor(gameplay!.floors, 100, 3.15, -2)).toBe(-Infinity);
  expect([0, 120, 200].map((age) => arrivalScale(age, 200))).toEqual([0.8, 1.05, 1]);
  expect(arrivalScale(0, 0)).toBe(1);
});
it.each([false, true])(
  'owns labels, stand-in tint and discs; cleans up after finish and rejoin (reduced motion %s)',
  (reduced) => {
    mockCanvas();
    vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
    const { engine, graph, scene, frame, listeners } = visualHost();
    const settings = parseSettings(fixture);
    const root = new Group();
    root.position.set(0, 3.15, -2);
    const original = new MeshStandardNodeMaterial();
    const bean = new Mesh(new BoxGeometry(), original);
    bean.name = 'aos:placeholder';
    root.add(bean);
    graph.set(7, root);
    scene.add(root);
    const mount = document.createElement('div');
    document.body.append(mount);
    const state = model();
    let time = 0;
    let loaded = false;
    const dispose = installPlayerVisuals(
      engine,
      { entryOf: () => (loaded ? { ready: true } : null) },
      () => state,
      settings.gameplay!,
      settings.ui!.players!,
      mount,
      () => time,
    );
    frame();
    expect(root.scale.x).toBe(1);
    loaded = true;
    frame();
    expect(bean.material).not.toBe(original);
    expect(mount.textContent).toContain('Solo');
    expect(root.scale.x).toBe(reduced ? 1 : 0.8);
    expect(scene.children.some((object) => object instanceof Mesh && object.visible)).toBe(true);
    time = 200;
    frame();
    expect(root.scale.x).toBe(1);
    state.phase = 'results';
    state.roster = [];
    frame();
    expect([...mount.children].every((el) => (el as HTMLElement).hidden)).toBe(true);
    dispose();
    dispose();
    expect(bean.material).toBe(original);
    expect(mount.children).toHaveLength(0);
    expect(scene.children).toEqual([root]);
    expect(listeners.size).toBe(0);
  },
);
