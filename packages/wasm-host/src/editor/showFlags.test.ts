import { expect, it, vi } from 'vitest';
import {
  AmbientLight,
  HemisphereLight,
  SpotLight,
  Sprite,
  PerspectiveCamera,
  MeshStandardMaterial,
  Texture,
} from 'three/webgpu';
import { createEditor } from './editor';
import { page } from './editor.testHelpers';

it('composes material map switches with diagnostics and restores shared material identities', async () => {
  const { host, meshes, doorEntity } = page();
  const root = meshes.get(doorEntity);
  if (!root) throw new Error('missing root');
  const normalMap = new Texture();
  const aoMap = new Texture();
  const source = new MeshStandardMaterial({ normalMap, aoMap });
  const original = [source, source];
  root.material = original;
  const editor = createEditor();
  editor.attach(host);
  await editor.enter();
  const snapshot = host.snapshot();
  editor.showFlags.set('materialNormal', false);
  const material = (root.material as MeshStandardMaterial[])[0];
  expect(material.normalMap).toBeNull();
  expect(material.aoMap).toBe(aoMap);
  expect((root.material as MeshStandardMaterial[])[1]).toBe(material);
  const disposed = vi.spyOn(material, 'dispose');
  editor.showFlags.set('materialAmbientOcclusion', false);
  expect(disposed).toHaveBeenCalledOnce();
  expect((root.material as MeshStandardMaterial[])[0].aoMap).toBeNull();
  editor.viewMode.set('detailLighting');
  expect((root.material as MeshStandardMaterial[])[0].normalMap).toBeNull();
  editor.viewMode.set('lit');
  editor.showFlags.reset();
  expect(root.material).toBe(original);
  expect(source.normalMap).toBe(normalMap);
  expect(source.aoMap).toBe(aoMap);
  editor.showFlags.set('materials', false);
  expect(editor.viewMode.get()).toBe('clay');
  editor.showFlags.set('materials', true);
  expect(root.material).toBe(original);
  editor.showFlags.set('materialNormal', false);
  expect(host.snapshot()).toEqual(snapshot);
  editor.exit();
  expect(root.material).toBe(original);
  await editor.enter();
  expect(editor.showFlags.get('materialNormal')).toBe(true);
  editor.exit();
}, 20_000); // builds many materials; the default 5 s is too tight under a loaded full run

it('filters spot lights, sprites and sky lighting without disabling game cameras', async () => {
  const { host } = page();
  const spot = new SpotLight();
  const hidden = new Sprite();
  hidden.visible = false;
  const sprite = new Sprite();
  const ambient = new AmbientLight();
  const hemisphere = new HemisphereLight();
  const camera = new PerspectiveCamera();
  const environment = new Texture();
  host.engine.scene.environment = environment;
  host.engine.scene.add(spot, hidden, sprite, ambient, hemisphere, camera);
  const editor = createEditor();
  editor.attach(host);
  await editor.enter();
  editor.showFlags.set('spotLights', false);
  expect(spot.visible).toBe(false);
  editor.showFlags.set('spotLights', true);
  editor.showFlags.set('directLighting', false);
  expect(spot.visible).toBe(false);
  editor.showFlags.set('directLighting', true);
  expect(spot.visible).toBe(true);
  editor.showFlags.set('billboardSprites', false);
  expect(sprite.visible).toBe(false);
  editor.showFlags.set('billboardSprites', true);
  expect(sprite.visible).toBe(true);
  expect(hidden.visible).toBe(false);
  editor.showFlags.set('skyLighting', false);
  expect(ambient.visible).toBe(false);
  expect(hemisphere.visible).toBe(false);
  expect(host.engine.scene.environment).toBeNull();
  editor.showFlags.set('cameraFrustums', true);
  editor.showFlags.set('cameras', true);
  expect(camera.visible).toBe(true);
  expect(host.engine.scene.getObjectByProperty('type', 'CameraHelper')).toBeDefined();
  editor.showFlags.set('game', true);
  expect(host.engine.scene.getObjectByProperty('type', 'CameraHelper')).toBeUndefined();
  editor.showFlags.set('game', false);
  expect(host.engine.scene.getObjectByProperty('type', 'CameraHelper')).toBeDefined();
  editor.showFlags.set('pivot', true);
  expect(editor.showFlags.get('pivots')).toBe(true);
  editor.showFlags.set('pivots', false);
  expect(editor.showFlags.get('pivot')).toBe(false);
  editor.exit();
  expect(host.engine.scene.getObjectByProperty('type', 'CameraHelper')).toBeUndefined();
  expect(host.engine.scene.environment).toBe(environment);
  expect(ambient.visible).toBe(true);
  expect(hemisphere.visible).toBe(true);
  expect(hidden.visible).toBe(false);
});

it.each([
  'detailLighting',
  'reflectionOverride',
  'clay',
  'frontBackFace',
  'randomColor',
  'vertexColors',
] as const)('queries the effective %s mode rather than stale flag state', async (flag) => {
  const { host } = page();
  const editor = createEditor();
  editor.attach(host);
  await editor.enter();
  editor.showFlags.set(flag, true);
  expect(editor.viewMode.get()).toBe(flag);
  expect(editor.showFlags.get(flag)).toBe(true);
  editor.viewMode.set('lit');
  expect(editor.showFlags.get(flag)).toBe(false);
  editor.showFlags.set(flag, true);
  editor.showFlags.set(flag, false);
  expect(editor.viewMode.get()).toBe('lit');
  editor.exit();
});
