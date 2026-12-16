import { describe, expect, it, vi } from 'vitest';
import { BufferAttribute, BufferGeometry, Scene, Sphere, Vector3 } from 'three/webgpu';
import type { Engine } from '@gameable/core';

import { installSceneLighting, pageLighting } from './installLighting.js';
import { createSplatObject, type SplatAsset } from './static.js';
import type { AnimatedGaussianSplat } from './three-fork/AnimatedGaussianSplat.js';

/**
 * A one-gaussian asset, as the splat module loads one.
 *
 * @param url Where it was loaded from.
 * @param extra More of the asset (a bake).
 * @returns The asset.
 */
function asset(url: string, extra: Partial<SplatAsset> = {}): SplatAsset {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0]), 3));
  geometry.setAttribute(
    'covariance',
    new BufferAttribute(new Float32Array([1, 0, 0, 0.001, 0, 1]), 6),
  );
  geometry.setAttribute('color', new BufferAttribute(new Uint8Array(4).fill(200), 4, true));
  return {
    geometry,
    count: 1,
    shDegree: 0,
    boundingSphere: new Sphere(new Vector3(), 1),
    format: 'splat',
    url,
    ...extra,
  };
}

/**
 * An engine with two splats added, as the splat service adds them: a place, and a prop drawn
 * with its bake. The place's asset was loaded again since (`loaded` holds a new one).
 *
 * @returns The engine, the two objects and the frame listeners.
 */
function fakeEngine() {
  const arena = asset('arena.spz');
  const statue = asset('statue.spz', { bakedLighting: {} as never });
  const make = (from: SplatAsset): AnimatedGaussianSplat =>
    createSplatObject(from, { receiveShadows: true, bakedLighting: null }) as AnimatedGaussianSplat;
  const place = make(arena);
  const prop = make(statue);
  const relit: unknown[] = [];
  for (const object of [place, prop]) {
    object.setLightingWeights = () => undefined;
    object.setEnvironmentLighting = () => {
      relit.push(object === place ? 'place' : 'prop');
    };
  }
  const frames: (() => void)[] = [];
  // In the scene, as the splat service puts them.
  const scene = new Scene();
  scene.add(place, prop);
  const added = [place, prop];
  const engine = {
    scene,
    ctx: { time: { elapsed: 1 } },
    events: {
      on: (_name: string, listener: () => void) => {
        frames.push(listener);
        return () => frames.splice(frames.indexOf(listener), 1);
      },
    },
    get: () => ({
      loaded: new Map([
        ['env.arena', asset('arena.spz')],
        ['prop.statue', statue],
      ]),
      added,
    }),
  } as unknown as Engine;
  return { engine, relit, frames, prop, added, make, arena };
}

describe('installSceneLighting', () => {
  it('relights the places, leaves a baked prop as it was lit, and places lamps again on a world', () => {
    const { engine, relit, frames, prop } = fakeEngine();
    let notice: ((n: { kind: string }) => void) | undefined;
    const things = {
      find: () => null,
      onNotice: (listener: (n: { kind: string }) => void) => {
        notice = listener;
        return () => undefined;
      },
    };
    const { lighting, dispose } = installSceneLighting(
      engine,
      {
        style: 'night',
        lamps: [{ near: 'centre', flicker: true }],
        shadows: { casters: ['prop.statue'] },
      },
      things,
    );
    expect(relit).toEqual(['place']);
    const relocate = vi.spyOn(lighting, 'relocate');
    notice?.({ kind: 'loaded' });
    expect(relocate).toHaveBeenCalled();
    // The flicker runs from the frame.
    const before = lighting.lamps[0].intensity;
    frames[0]();
    expect(lighting.lamps[0].intensity).not.toBe(before);
    // Casters are found by the asset they were made from.
    const addCaster = vi.fn();
    lighting.lightCharacters({
      shadows: {
        setQuality: () => undefined,
        setKeyLight: () => undefined,
        addCaster,
        removeCaster: () => undefined,
        addPlace: () => undefined,
        removePlace: () => undefined,
      },
    });
    expect(addCaster).toHaveBeenCalledWith(prop);
    dispose();
    expect(frames).toHaveLength(0);
  });

  it('lights a place added later, as the scene says so, and forgets one taken out', async () => {
    const { engine, relit, added, make, arena } = fakeEngine();
    // A lamp that flickers keeps the places lit live: each is relit at once, in order.
    const settings = { style: 'night' as const, lamps: [{ near: 'centre', flicker: true }] };
    const { lighting, dispose } = installSceneLighting(engine, settings, null);
    expect(relit).toEqual(['place']);
    // A level switch: a second place comes, the way the splat service adds one.
    const second = make({ ...arena, url: 'cellar.spz' });
    second.setLightingWeights = () => undefined;
    second.setEnvironmentLighting = () => relit.push('second');
    engine.scene.add(second);
    added.push(second);
    // Lit once `add` has returned (the module makes the meshes' probe light after scene.add).
    expect(lighting.modeOf(second)).toBeNull();
    await Promise.resolve();
    expect(lighting.modeOf(second)).toBe('live');
    expect(relit).toContain('second');
    // A mesh, a light: not places.
    engine.scene.add(new Scene());
    second.removeFromParent();
    expect(lighting.modeOf(second)).toBeNull();
    dispose();
    // Gone with the lighting: a place added after dispose is left alone.
    const third = make({ ...arena, url: 'attic.spz' });
    engine.scene.add(third);
    await Promise.resolve();
    expect(lighting.modeOf(third)).toBeNull();
  });

  it('publishes the page lighting for its tools, tries a block live, and takes it away', () => {
    const { engine } = fakeEngine();
    const { dispose } = installSceneLighting(engine, { style: 'daylight' }, null);
    const page = pageLighting();
    expect(page?.settings).toEqual({ style: 'daylight' });
    expect(page?.styles).toContain('golden-hour');
    expect(page?.colors.warm).toBe('#ffbd78');
    page?.preview({ style: 'noir' });
    expect(page?.resolved.style).toBe('noir');
    expect(page?.modes().length).toBeGreaterThan(0);
    dispose();
    expect(pageLighting()).toBeNull();
  });

  it("publishes the game's own block beside a level's, null when it has none, absent when not told", () => {
    const { engine } = fakeEngine();
    const game = { style: 'daylight' as const, sun: { elevation: 40 } };
    const first = installSceneLighting(engine, { style: 'night' }, null, { game });
    const page = pageLighting();
    expect(page?.settings).toEqual({ style: 'night' });
    expect(page?.gameSettings).toEqual(game);
    // A copy: what the page tells its tools is not the game's own object.
    game.sun.elevation = 10;
    expect(page?.gameSettings).toEqual({ style: 'daylight', sun: { elevation: 40 } });
    // Previewing it lights the page as the game would, with the level's block still in force.
    page?.preview(page.gameSettings!);
    expect(page?.resolved.style).toBe('daylight');
    first.dispose();
    const unlit = installSceneLighting(engine, { style: 'night' }, null, { game: null });
    expect(pageLighting()?.gameSettings).toBeNull();
    unlit.dispose();
    const untold = installSceneLighting(engine, { style: 'night' }, null);
    expect(pageLighting()).not.toHaveProperty('gameSettings');
    untold.dispose();
  });
});
