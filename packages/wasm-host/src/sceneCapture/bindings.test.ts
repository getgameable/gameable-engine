import { expect, it } from 'vitest';
import { Mesh, MeshStandardMaterial, Texture } from 'three/webgpu';
import { CaptureBindings } from './bindings';
import { captureHarness } from './testSupport';
import { MainViewFilters } from './viewFilters';
import { CaptureLod } from './lod';
import { LOD, PerspectiveCamera, Scene } from 'three/webgpu';

it('binds multiple material slots independently and restores exact arrays on unbind and destroy', () => {
  const h = captureHarness();
  const original = [new MeshStandardMaterial(), new MeshStandardMaterial()];
  h.screen.material = original;
  const bindings = new CaptureBindings();
  const textures = new Map([
    [1, new Texture()],
    [2, new Texture()],
  ]);
  const texture = (id: number) => textures.get(id);
  bindings.set(2, 0, 1);
  bindings.set(2, 1, 2);
  bindings.update(h.resolve, texture);
  const material = h.screen.material as MeshStandardMaterial[];
  expect(material[0].map).toBe(textures.get(1));
  expect(material[1].map).toBe(textures.get(2));
  bindings.update(h.resolve, texture);
  expect(h.screen.material).toBe(material);
  bindings.set(2, 0, 0);
  bindings.update(h.resolve, texture);
  expect((h.screen.material as MeshStandardMaterial[])[0]).toBe(original[0]);
  expect((h.screen.material as MeshStandardMaterial[])[1].map).toBe(textures.get(2));
  bindings.remove(2);
  expect(h.screen.material).toBe(original);
});

it('rebinds late/replaced visuals and skips invisible readers', () => {
  const h = captureHarness();
  const bindings = new CaptureBindings();
  const texture = new Texture();
  const resolveTexture = () => texture;
  bindings.set(5, 0, 1);
  bindings.update(h.resolve, resolveTexture);
  expect(bindings.readers(1)).toBe(0);
  const mesh = new Mesh(undefined, new MeshStandardMaterial());
  h.scene.add(mesh);
  h.objects.set(5, mesh);
  bindings.update(h.resolve, resolveTexture);
  expect(bindings.readers(1)).toBe(1);
  mesh.visible = false;
  expect(bindings.readers(1)).toBe(0);
  const replacement = new Mesh(undefined, new MeshStandardMaterial());
  h.objects.set(5, replacement);
  h.scene.add(replacement);
  bindings.update(h.resolve, resolveTexture);
  expect(replacement.material.map).toBe(texture);
  bindings.dispose();
});

it('scopes per-seat view filters and restores initially hidden primitives', () => {
  const h = captureHarness();
  let local = 0;
  const filters = new MainViewFilters(h.engine, h.resolve, () => local);
  filters.parameter(10, 'seat', { tag: 'scalar', val: 1 });
  filters.parameter(10, 'hidden.3', { tag: 'boolean', val: true });
  filters.begin();
  expect(h.subject.visible).toBe(true);
  filters.end();
  local = 1;
  filters.begin();
  expect(h.subject.visible).toBe(false);
  filters.end();
  expect(h.subject.visible).toBe(true);
  expect(h.hidden.visible).toBe(false);
  filters.parameter(10, 'showOnly', { tag: 'boolean', val: true });
  filters.begin();
  expect(h.screen.visible).toBe(false);
  filters.end();
  filters.dispose();
});

it('scales capture LOD without changing main-view bookkeeping or visibility', () => {
  const scene = new Scene();
  const lod = new LOD();
  const near = new Mesh();
  const far = new Mesh();
  lod.addLevel(near, 0);
  lod.addLevel(far, 10);
  near.visible = true;
  far.visible = false;
  scene.add(lod);
  const camera = new PerspectiveCamera();
  camera.position.z = 6;
  camera.updateMatrixWorld();
  const captureLod = new CaptureLod();
  captureLod.apply(scene, camera, 2);
  expect(far.visible).toBe(true);
  expect(lod.getCurrentLevel()).toBe(0);
  captureLod.restore();
  expect(near.visible).toBe(true);
  expect(far.visible).toBe(false);
  expect(lod.autoUpdate).toBe(true);
});
