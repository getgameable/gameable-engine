/**
 * One loaded copy of a model shared by every thing made from the same file.
 *
 * A world often stands many things made from one file: a stable yard's 69 crates and 38 tyres, a
 * ballroom's 234 chairs. Loaded once a thing, each copy parsed the file again, decoded its
 * pictures again and sent them to the card again, and held its own geometry: on a phone the page
 * spent up to a fifth of a frame doing that while riding, and its memory grew with every chair.
 * Here the file is loaded the first time a thing asks for it; every thing then draws its own copy
 * of the objects (its own place, parts and flags) and its own materials, sharing the first one's
 * geometry and pictures: a game that tints, fades or marks one thing's material changes that thing
 * alone. A world shares this way only when its game asks (`shareModels` in `WorldLoadOptions`).
 */
import type { Material, Mesh, Object3D } from 'three/webgpu';

/** One loaded copy a file, given out as copies sharing what the card holds. */
export interface SharedModels {
  /**
   * A copy of the model `key` names: loaded by `load` the first time the key is asked (later asks
   * wait for that same load), then copied for each ask. Every copy shares the loaded one's
   * geometry and pictures; its objects and its materials are its own.
   *
   * @param key What names the file (its path, and which copy of it).
   * @param load Loads the model, the first time only.
   * @returns A copy of the model.
   */
  take(key: string, load: () => Promise<Object3D>): Promise<Object3D>;
  /** How many files were loaded, and how many copies were given out. */
  readonly counts: { readonly loaded: number; readonly given: number };
  /**
   * Free the loaded originals (`free` is given each one): the world is going and its copies with it.
   *
   * @returns Nothing.
   */
  dispose(): void;
}

/**
 * Shared models for one world.
 *
 * @param free Frees an original's geometry, materials and pictures when the world goes.
 * @returns The shared models.
 */
export function sharedModels(free: (root: Object3D) => void): SharedModels {
  const loads = new Map<string, Promise<Object3D>>();
  const counts = { loaded: 0, given: 0 };
  let disposed = false;
  return {
    async take(key, load) {
      let original = loads.get(key);
      if (original === undefined) {
        original = load();
        loads.set(key, original);
        counts.loaded += 1;
        // (a failed load is not kept: the next thing asking tries again)
        original.catch(() => {
          if (loads.get(key) === original) loads.delete(key);
        });
      }
      const model = await original;
      counts.given += 1;
      // (objects copied, geometry and pictures shared by reference; each material its own copy,
      // which keeps the pictures it names: a write to one thing's material reaches no other)
      const copy = model.clone(true);
      copy.traverse((node) => {
        const mesh = node as Mesh;
        if (!(mesh as { isMesh?: boolean }).isMesh) return;
        mesh.material = Array.isArray(mesh.material)
          ? mesh.material.map((m: Material) => m.clone())
          : mesh.material.clone();
      });
      return copy;
    },
    get counts() {
      return counts;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const original of loads.values()) void original.then(free, () => undefined);
      loads.clear();
    },
  };
}
