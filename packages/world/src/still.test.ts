import {
  BoxGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { freezeStill, isStillThing, placeStill } from './still.js';

/** A holder with a fitted model under it, as the world hangs a thing. */
function thing(): { holder: Group; fitted: Group; mesh: Mesh } {
  const holder = new Group();
  holder.matrixAutoUpdate = false;
  const fitted = new Group();
  fitted.scale.setScalar(0.5);
  fitted.position.set(0, -0.25, 0);
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
  mesh.position.set(0.2, 0, 0);
  holder.add(fitted);
  fitted.add(mesh);
  return { holder, fitted, mesh };
}

describe('isStillThing', () => {
  it('keeps nothing still unless the game asks', () => {
    const plain = { parts: [], rider: [], vehicle: null };
    expect(isStillThing(plain, false)).toBe(false);
    expect(isStillThing(plain, true)).toBe(true);
  });

  it('never keeps still a thing with moving parts, a seat or a vehicle', () => {
    expect(isStillThing({ parts: [{}], rider: [], vehicle: null }, true)).toBe(false);
    expect(isStillThing({ parts: [], rider: [{}], vehicle: null }, true)).toBe(false);
    expect(isStillThing({ parts: [], rider: [], vehicle: {} }, true)).toBe(false);
  });
});

describe('placeStill', () => {
  it('works the matrix out only when the place changes', () => {
    const { holder } = thing();
    const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.3);
    expect(placeStill(holder, 1, 2, 3, q)).toBe(true);
    const m = holder.matrix.clone();
    expect(m.equals(new Matrix4().compose(new Vector3(1, 2, 3), q, new Vector3(1, 1, 1)))).toBe(
      true,
    );
    holder.updateMatrixWorld(true);
    expect(placeStill(holder, 1, 2, 3, q)).toBe(false);
    expect(holder.matrixWorldNeedsUpdate).toBe(false);
    expect(placeStill(holder, 1, 2, 3.5, q)).toBe(true);
    expect(holder.matrix.elements[14]).toBeCloseTo(3.5, 9);
  });
});

describe('freezeStill', () => {
  it("keeps each object's matrix and the world place follows the holder", () => {
    const { holder, fitted, mesh } = thing();
    const root = new Group();
    root.add(holder);
    placeStill(holder, 10, 0, 0, new Quaternion());
    expect(freezeStill(fitted)).toBe(2);
    expect(fitted.matrixAutoUpdate).toBe(false);
    expect(mesh.matrixAutoUpdate).toBe(false);
    root.updateMatrixWorld();
    const at = new Vector3().setFromMatrixPosition(mesh.matrixWorld);
    expect(at.x).toBeCloseTo(10 + 0.1, 9);
    expect(at.y).toBeCloseTo(-0.25, 9);
    // (the holder moves: the frozen model is carried with it)
    placeStill(holder, 20, 1, 0, new Quaternion());
    root.updateMatrixWorld();
    at.setFromMatrixPosition(mesh.matrixWorld);
    expect(at.x).toBeCloseTo(20.1, 9);
    expect(at.y).toBeCloseTo(0.75, 9);
  });

  it('leaves an object kept by hand (a joint) as it is', () => {
    const { fitted, mesh } = thing();
    mesh.matrixAutoUpdate = false;
    mesh.matrix.makeTranslation(5, 0, 0);
    expect(freezeStill(fitted)).toBe(1);
    expect(mesh.matrix.elements[12]).toBe(5);
  });
});
