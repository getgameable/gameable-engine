// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { Group, Mesh } from 'three/webgpu';
import fixture from './fixtures/race.json';
import { parseSettings } from './settings';
import { installCourseScene } from './courseScene';
import { arrowPositions, slabSpecs } from './courseVisualModel';
import { mockCanvas, visualHost } from './visualTesting';
import { createMatchHud } from './matchHud';
const referencePath = '../../../templates/race/src/pageHud';
const { createRaceHud } = (await import(referencePath)) as {
  createRaceHud(ready: () => void): { set(json: string): boolean; dispose(): void };
};
import { model } from './testing';

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLElement.prototype, 'animate');
});
it('preserves exact overlapping slabs and keeps complete arrows inside each slab', () => {
  const { gameplay: g, scene } = parseSettings(fixture);
  const slabs = slabSpecs(g!.floors);
  expect(slabs).toHaveLength(9);
  for (const slab of slabs) {
    expect(slab.box).toBe(g!.floors[slab.index]);
    for (const z of arrowPositions(slab, scene!.arrows))
      expect(
        Math.abs(z - slab.box[2]) + scene!.arrows.halfLength + scene!.arrows.margin,
      ).toBeLessThanOrEqual(slab.box[5]);
  }
});
it('follows replicated movers and restores placeholders, sky, fog, shadows and resources on rejoin', () => {
  mockCanvas();
  const { engine, scene, listeners, frame } = visualHost();
  const settings = parseSettings(fixture);
  const mover = new Group();
  mover.name = settings.gameplay!.movers[0].id;
  const placeholder = new Group();
  placeholder.name = 'aos:placeholder';
  mover.add(placeholder);
  scene.add(mover);
  const dispose = installCourseScene(engine, settings.gameplay!, settings.scene!);
  const background = scene.background;
  expect(background).not.toBeNull();
  const geometries = new Set<import('three/webgpu').BufferGeometry>();
  scene.traverse((object) => {
    if (object instanceof Mesh) geometries.add((object as Mesh).geometry);
  });
  const spies = [...geometries].map((geometry) => vi.spyOn(geometry, 'dispose'));
  frame();
  expect(placeholder.visible).toBe(false);
  expect(mover.children).toHaveLength(2);
  mover.position.x = 4;
  frame();
  expect(mover.children[1].getWorldPosition(mover.position.clone()).x).toBe(4);
  dispose();
  dispose();
  expect(listeners.size).toBe(0);
  expect(scene.children).toEqual([mover]);
  expect(placeholder.visible).toBe(true);
  expect(scene.background).toBeNull();
  expect(scene.fog).toBeNull();
  expect(engine.renderer.shadowMap.enabled).toBe(false);
  for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
  installCourseScene(engine, settings.gameplay!, settings.scene!)();
  expect(scene.children).toEqual([mover]);
});

it('matches frozen reference text, roster structure and banners in all five phases', () => {
  Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, value: vi.fn() });
  const settings = parseSettings(fixture);
  if (!settings.ui?.hud) throw new Error('Missing fixture HUD');
  const state = { ...model(), roster: [...model().roster], sfx: { sequence: 0, events: [] } };
  const hud = createMatchHud({
    mount: document.body,
    hud: settings.ui.hud,
    theme: 'raceCandy',
    loadingSeconds: 20,
    ready() {},
    character: () => 'ready',
  });
  const reference = createRaceHud(() => {});
  try {
    for (const phase of ['lobby', 'loading', 'countdown', 'racing', 'results'] as const) {
      state.phase = phase;
      state.seconds = phase === 'countdown' ? 1 : 8;
      state.revision++;
      const json = JSON.stringify({ race: state });
      hud.set(json);
      reference.set(json);
      expect(document.querySelector('.gm-match-rows')?.textContent).toBe(
        document.querySelector('.race-rows')?.textContent,
      );
      expect(document.querySelector('.gm-match-banner')?.textContent).toBe(
        document.querySelector('.race-banner')?.textContent,
      );
    }
  } finally {
    void hud.dispose();
    reference.dispose();
  }
});
