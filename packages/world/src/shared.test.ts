import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Texture,
  type Object3D,
} from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { sharedModels } from './shared.js';

/**
 * A model like a loaded file: a group holding a lid and a box, the box with a picture.
 *
 * @returns The model.
 */
function crate(): Group {
  const root = new Group();
  root.name = 'crate';
  const box = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ map: new Texture() }));
  box.name = 'box';
  const lid = new Mesh(new BoxGeometry(1, 0.1, 1), new MeshStandardMaterial());
  lid.name = 'lid';
  lid.position.y = 0.55;
  root.add(box, lid);
  return root;
}

describe('sharedModels', () => {
  it('loads a file once for every thing made from it', async () => {
    const shared = sharedModels(() => undefined);
    let loads = 0;
    const load = async (): Promise<Object3D> => {
      loads += 1;
      await Promise.resolve();
      return crate();
    };
    const copies = await Promise.all(
      Array.from({ length: 69 }, () =>
        shared.take('mesh-lite:things/wooden-crate/thing.lite.glb', load),
      ),
    );
    expect(loads).toBe(1);
    expect(shared.counts).toEqual({ loaded: 1, given: 69 });
    expect(new Set(copies).size).toBe(69);
  });

  it("gives each thing its own objects and materials that share the first one's geometry and pictures", async () => {
    const shared = sharedModels(() => undefined);
    const load = (): Promise<Object3D> => Promise.resolve(crate());
    const a = await shared.take('k', load);
    const b = await shared.take('k', load);
    const boxA = a.getObjectByName('box') as Mesh;
    const boxB = b.getObjectByName('box') as Mesh;
    expect(boxA).not.toBe(boxB);
    expect(boxA.geometry).toBe(boxB.geometry);
    expect(boxA.material).not.toBe(boxB.material);
    expect((boxA.material as MeshStandardMaterial).map).toBe(
      (boxB.material as MeshStandardMaterial).map,
    );
    // (a copy's own place, parts and flags are its own)
    a.position.set(5, 0, 0);
    const lidA = a.getObjectByName('lid') as Mesh;
    const lidB = b.getObjectByName('lid') as Mesh;
    lidA.removeFromParent();
    lidB.castShadow = true;
    expect(b.position.x).toBe(0);
    expect(b.getObjectByName('lid')).toBe(lidB);
    expect(lidA.castShadow).toBe(false);
    expect(lidB.position.y).toBeCloseTo(0.55, 9);
  });

  it('tints one of two things made from one file and leaves the other as it was', async () => {
    const shared = sharedModels(() => undefined);
    const load = (): Promise<Object3D> => Promise.resolve(crate());
    const a = await shared.take('mesh-lite:things/wooden-crate/thing.lite.glb', load);
    const b = await shared.take('mesh-lite:things/wooden-crate/thing.lite.glb', load);
    const matA = (a.getObjectByName('box') as Mesh).material as MeshStandardMaterial;
    const matB = (b.getObjectByName('box') as Mesh).material as MeshStandardMaterial;
    const before = matB.color.getHex();
    // (a tint, a fade and a mark on the first thing alone)
    matA.color.set(0xff0000);
    matA.transparent = true;
    matA.opacity = 0.3;
    matA.emissive.set(0x00ff00);
    expect(matB.color.getHex()).toBe(before);
    expect(matB.transparent).toBe(false);
    expect(matB.opacity).toBe(1);
    expect(matB.emissive.getHex()).toBe(0x000000);
    // (and a third thing taken after the tint is as the file made it)
    const c = await shared.take('mesh-lite:things/wooden-crate/thing.lite.glb', load);
    expect(
      ((c.getObjectByName('box') as Mesh).material as MeshStandardMaterial).color.getHex(),
    ).toBe(before);
  });

  it('keeps different files apart', async () => {
    const shared = sharedModels(() => undefined);
    const a = await shared.take('mesh:a.glb', () => Promise.resolve(crate()));
    const b = await shared.take('mesh-lite:a.glb', () => Promise.resolve(crate()));
    expect((a.getObjectByName('box') as Mesh).geometry).not.toBe(
      (b.getObjectByName('box') as Mesh).geometry,
    );
    expect(shared.counts.loaded).toBe(2);
  });

  it('tries a failed load again for the next thing', async () => {
    const shared = sharedModels(() => undefined);
    let tries = 0;
    const load = (): Promise<Object3D> => {
      tries += 1;
      if (tries === 1) return Promise.reject(new Error('the file did not come'));
      return Promise.resolve(crate());
    };
    await expect(shared.take('k', load)).rejects.toThrow('the file did not come');
    await Promise.resolve();
    const model = await shared.take('k', load);
    expect(model.getObjectByName('box')).toBeDefined();
    expect(tries).toBe(2);
  });

  it('frees each loaded original once when the world goes', async () => {
    const freed: Object3D[] = [];
    const shared = sharedModels((root) => freed.push(root));
    await shared.take('a', () => Promise.resolve(crate()));
    await shared.take('a', () => Promise.resolve(crate()));
    await shared.take('b', () => Promise.resolve(crate()));
    shared.dispose();
    shared.dispose();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(freed.length).toBe(2);
  });
});
