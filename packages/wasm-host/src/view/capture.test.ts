import { BoxGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Scene, Texture } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { frameCamera } from './framing';
import { filterVisibility, viewMaterials } from './captureState';
import type { Bounds } from './types';

const bounds: Bounds = { min: [-1, -2, -2], max: [1, 2, 2], center: [0, 0, 0], size: [2, 4, 4] };

describe('view capture', () => {
  it('frames a bounding sphere using radius, fov and distanceScale', () => {
    const camera = frameCamera(bounds, { fovYDeg: 60 });
    expect(camera.position[2]).toBeCloseTo(3 / Math.tan(Math.PI / 6) * 1.6);
    expect(camera.target).toEqual([0, 0, 0]);
    expect(frameCamera(bounds, { fovYDeg: 30 }).position[2]).toBeGreaterThan(camera.position[2]);
    expect(frameCamera(bounds, { width: 256, height: 512 }).position[2]).toBeGreaterThan(camera.position[2]);
  });

  it('honours from and uses direction as a view direction only without from', () => {
    expect(frameCamera(bounds, { from: [10, 20, 30], direction: [1, 0, 0] }).position).toEqual([10, 20, 30]);
    const pose = frameCamera(bounds, { direction: [1, 0, 0] });
    expect(pose.position[0]).toBeLessThan(0);
    expect(pose.position[2]).toBe(0);
    expect(frameCamera(null, { target: [3, 4, 5], from: [0, 0, 0] }).target).toEqual([3, 4, 5]);
  });

  it('restores visibility exactly, including hidden ancestors and excluded page worlds', () => {
    const scene = new Scene();
    const parent = new Group();
    const child = new Mesh(new BoxGeometry());
    const other = new Mesh(new BoxGeometry());
    const world = new Mesh(new BoxGeometry());
    parent.visible = false;
    child.visible = true;
    other.visible = false;
    parent.add(child);
    scene.add(parent, other, world);
    const restore = filterVisibility(scene, [child], [other]);
    expect(parent.visible).toBe(false);
    expect(child.visible).toBe(true);
    expect(other.visible).toBe(false);
    expect(world.visible).toBe(false);
    restore();
    expect([parent.visible, child.visible, other.visible, world.visible]).toEqual([false, true, false, true]);
  });

  it.each(['wireframe', 'normal', 'depth', 'unlit', 'basecolor'] as const)('restores %s materials including arrays and the scene override', (mode) => {
    const scene = new Scene();
    const map = new Texture();
    const original = new MeshStandardMaterial({ color: 0x123456, map });
    const materials = [original, original];
    const mesh: Mesh = new Mesh(new BoxGeometry(), materials);
    const override = new MeshBasicMaterial();
    scene.overrideMaterial = override;
    scene.add(mesh);
    const restore = viewMaterials(scene, mode);
    if (mode === 'unlit' || mode === 'basecolor') {
      const swapped = mesh.material as MeshBasicMaterial[];
      expect(swapped).not.toBe(materials);
      expect(swapped[0]?.map).toBe(map);
      expect(swapped[0]?.color.getHex()).toBe(0x123456);
      expect(swapped[0]).toBe(swapped[1]);
    } else expect(scene.overrideMaterial).not.toBe(override);
    restore();
    expect(mesh.material).toBe(materials);
    expect(scene.overrideMaterial).toBe(override);
  });
});
