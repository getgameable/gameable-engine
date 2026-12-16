import { expect, it, vi } from 'vitest';
import {
  AdditiveBlending,
  Mesh,
  DoubleSide,
  MeshBasicMaterial,
  MeshBasicNodeMaterial,
  MeshStandardMaterial,
  Texture,
  Float32BufferAttribute,
} from 'three/webgpu';
import { createEditor } from './editor';
import { page } from './editor.testHelpers';

it('draws honest material diagnostics and stable colours for actor components', async () => {
  const { host, meshes, doorEntity, part } = page({ component: true });
  const root = meshes.get(doorEntity);
  const component = meshes.get(part);
  if (!root || !component) throw new Error('missing meshes');
  const normalMap = new Texture();
  const source = new MeshStandardMaterial({ normalMap, metalness: 0.7, roughness: 0.8 });
  source.normalScale.set(0.3, 0.6);
  root.material = source;
  const editor = createEditor();
  editor.attach(host);
  await editor.enter();
  editor.viewMode.set('detailLighting');
  const detail = root.material as MeshStandardMaterial;
  expect(detail.normalMap).toBe(normalMap);
  expect(detail.normalScale.toArray()).toEqual([0.3, 0.6]);
  const disposed = vi.spyOn(detail, 'dispose');
  editor.viewMode.set('reflectionOverride');
  expect(disposed).toHaveBeenCalledOnce();
  expect((root.material as MeshStandardMaterial).metalness).toBe(1);
  expect((root.material as MeshStandardMaterial).roughness).toBe(0);
  editor.viewMode.set('clay');
  expect(root.material).toBeInstanceOf(MeshStandardMaterial);
  expect((root.material as MeshStandardMaterial).normalMap).toBeNull();
  editor.viewMode.set('frontBackFace');
  expect(root.material).toBeInstanceOf(MeshBasicNodeMaterial);
  expect((root.material as MeshBasicNodeMaterial).colorNode).not.toBeNull();
  expect((root.material as MeshBasicNodeMaterial).side).toBe(DoubleSide);
  editor.viewMode.randomColor(true);
  const actorColor = (root.material as MeshBasicMaterial).color.getHex();
  expect((component.material as MeshBasicMaterial).color.getHex()).toBe(actorColor);
  expect(editor.viewMode.randomColor()).toBe(true);
  expect(editor.viewMode.displayName()).toBe('Actor colours');
  expect(editor.showFlags.get('randomColor')).toBe(true);
  editor.viewMode.set('lit');
  editor.viewMode.randomColor(true);
  expect((root.material as MeshBasicMaterial).color.getHex()).toBe(actorColor);
  editor.viewMode.set('overdraw');
  const overdraw = root.material as MeshBasicMaterial;
  expect(overdraw.blending).toBe(AdditiveBlending);
  expect(overdraw.transparent).toBe(true);
  expect(overdraw.depthTest).toBe(false);
  expect(overdraw.depthWrite).toBe(false);
  expect(overdraw.opacity).toBe(0.12);
  expect(overdraw.toneMapped).toBe(false);
  root.geometry.setAttribute('color', new Float32BufferAttribute(new Float32Array(72), 3));
  editor.viewMode.set('vertexColors');
  expect((root.material as MeshBasicMaterial).vertexColors).toBe(true);
  editor.exit();
  expect(root.material).toBe(source);
  expect(source.normalMap).toBe(normalMap);
});

it('rejects unsupported renderer diagnostics without changing the current mode', async () => {
  const { host } = page();
  const editor = createEditor();
  editor.attach(host);
  await editor.enter();
  editor.viewMode.set('detailLighting');
  for (const mode of [
    'lightComplexity',
    'shaderComplexity',
    'quadOverdraw',
    'lightmapDensity',
    'lodColoration',
    'hlod',
    'pathTracing',
    'rayTracingDebug',
  ]) {
    expect(editor.viewMode.supports(mode)).toBe(false);
  }
  expect(() => {
    editor.viewMode.set('pathTracing' as 'lit');
  }).toThrow('unsupported');
  expect(editor.viewMode.get()).toBe('detailLighting');
  editor.exit();
});

it('leaves native splat materials intact in the new mesh diagnostics', async () => {
  const { host, meshes, doorEntity } = page();
  const root = meshes.get(doorEntity);
  if (!root) throw new Error('missing root');
  const material = new MeshBasicMaterial();
  const splat = Object.assign(new Mesh(root.geometry, material), { isGaussianSplat: true });
  host.engine.scene.add(splat);
  const editor = createEditor();
  editor.attach(host);
  await editor.enter();
  editor.showFlags.set('materialNormal', false);
  for (const mode of [
    'detailLighting',
    'reflectionOverride',
    'clay',
    'frontBackFace',
    'randomColor',
    'vertexColors',
    'overdraw',
  ] as const) {
    editor.viewMode.set(mode);
    expect(splat.material).toBe(material);
  }
  editor.exit();
  expect(splat.material).toBe(material);
});
