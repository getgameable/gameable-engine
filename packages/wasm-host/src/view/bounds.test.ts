import { Box3, BoxGeometry, BoxHelper, Group, Mesh, Object3D, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { boundsOf } from './bounds';

describe('view bounds', () => {
  it('includes renderables with nested transforms and excludes placeholders and helpers', () => {
    const parent = new Group();
    parent.position.set(10, 0, 0);
    const root = new Group();
    root.scale.set(2, 2, 2);
    parent.add(root);
    const nested = new Group();
    nested.position.set(1, 0, 0);
    root.add(nested);
    nested.add(new Mesh(new BoxGeometry(2, 2, 2)));
    const placeholder = new Mesh(new BoxGeometry(100, 100, 100));
    placeholder.name = 'aos:placeholder';
    root.add(placeholder, new BoxHelper(placeholder));
    expect(boundsOf(root)).toEqual({ min: [10, -2, -2], max: [14, 2, 2], center: [12, 0, 0], size: [4, 4, 4] });
  });

  it('returns null when nothing renderable has bounds', () => {
    expect(boundsOf(new Group())).toBeNull();
    const placeholder = new Mesh(new BoxGeometry());
    placeholder.name = 'aos:placeholder';
    expect(boundsOf(placeholder)).toBeNull();
  });

  it('uses an exposed splat bounding box in world space', () => {
    const splat = Object.assign(new Object3D(), { isGaussianSplat: true,
      boundingBox: new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1)) });
    splat.position.y = 4;
    expect(boundsOf(splat)?.center).toEqual([0, 4, 0]);
  });
});
