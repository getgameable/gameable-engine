import { expect, it } from 'vitest';
import {
  AmbientLight,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Mesh,
  NoToneMapping,
  Object3D,
  PointLight,
  Points,
  Sprite,
  SpotLight,
  Texture,
  MeshStandardMaterial,
  ACESFilmicToneMapping,
} from 'three/webgpu';
import type { SceneCaptureShowFlag, MaterialValue } from '@gameable/sdk';
import { CaptureShowFlags } from './showFlags';
import { CaptureParameters } from './parameters';
import { CaptureRender } from './render';
import { captureHarness } from './testSupport';

it('filters each supported primitive and light flag locally and restores visibility', () => {
  const h = captureHarness();
  const flags = new CaptureShowFlags();
  const cases: [SceneCaptureShowFlag, Object3D][] = [
    ['staticMeshes', new Mesh()],
    ['characters', Object.assign(new Object3D(), { name: 'character:guest' })],
    ['skeletalMeshes', Object.assign(new Object3D(), { isSkinnedMesh: true })],
    ['splats', Object.assign(new Object3D(), { isGaussianSplat: true })],
    ['particles', new Points()],
    ['billboardSprites', new Sprite()],
    ['translucency', new Mesh(undefined, new MeshStandardMaterial({ transparent: true }))],
    ['directionalLights', new DirectionalLight()],
    ['pointLights', new PointLight()],
    ['spotLights', new SpotLight()],
    ['directLighting', new DirectionalLight()],
    ['skyLighting', new AmbientLight()],
    ['skyLighting', new HemisphereLight()],
  ];
  for (const [name, object] of cases) {
    h.scene.add(object);
    flags.apply(h.scene, h.engine.renderer, { [name]: false });
    expect(object.visible, name).toBe(false);
    flags.restore(h.scene, h.engine.renderer);
    expect(object.visible, name).toBe(true);
    object.visible = false;
    flags.apply(h.scene, h.engine.renderer, {});
    flags.restore(h.scene, h.engine.renderer);
    expect(object.visible).toBe(false);
    object.removeFromParent();
  }
});

it('scopes fog, sky, environment, tonemapping, shadows and unlit materials even on failure', () => {
  const h = captureHarness();
  const capture = new CaptureRender(1);
  const fog = new Fog(0x112233, 1, 20);
  const sky = new Color(0x234567);
  const environment = new Texture();
  h.scene.fog = fog;
  h.scene.background = sky;
  h.scene.environment = environment;
  h.subject.castShadow = true;
  h.subject.receiveShadow = true;
  h.engine.renderer.toneMapping = ACESFilmicToneMapping;
  capture.parameters.config.showFlags = {
    fog: false,
    sky: false,
    skyLighting: false,
    tonemapper: false,
    shadows: false,
    lighting: false,
  };
  const material = h.subject.material;
  h.render.mockImplementation(() => {
    expect(h.scene.fog).toBeNull();
    expect(h.scene.background).toBeNull();
    expect(h.scene.environment).toBeNull();
    expect(h.engine.renderer.toneMapping).toBe(NoToneMapping);
    expect(h.subject.castShadow).toBe(false);
    expect(h.subject.receiveShadow).toBe(false);
    expect(h.subject.material).not.toBe(material);
    throw new Error('draw failed');
  });
  capture.prepare(h.engine, h.owner);
  expect(() => {
    capture.render(h.engine, h.resolve);
  }).toThrow('draw failed');
  expect(h.scene.fog).toBe(fog);
  expect(h.scene.background).toBe(sky);
  expect(h.scene.environment).toBe(environment);
  expect(h.engine.renderer.toneMapping).toBe(ACESFilmicToneMapping);
  expect(h.subject.castShadow).toBe(true);
  expect(h.subject.receiveShadow).toBe(true);
  expect(h.subject.material).toBe(material);
  capture.dispose();
});

it('defaults old transport to 2D and replaces show flags without accepting unknown settings', () => {
  const parameters = new CaptureParameters();
  expect(parameters.config.kind).toBe('2d');
  expect(parameters.config.captureRotation).toBe(false);
  expect(parameters.config.showFlags).toEqual({});
  const off: MaterialValue = { tag: 'boolean', val: false };
  parameters.apply('showFlags.fog', off);
  parameters.apply('showFlags.grid', off);
  expect(parameters.config.showFlags).toEqual({ fog: false });
  parameters.apply('showFlags.fog', { tag: 'boolean', val: true });
  expect(parameters.config.showFlags).toEqual({ fog: true });
  parameters.apply('kind', { tag: 'scalar', val: 1 });
  parameters.apply('captureRotation', { tag: 'boolean', val: true });
  expect(parameters.config.kind).toBe('cube');
  expect(parameters.config.captureRotation).toBe(true);
});

it('preserves the phase 2 clear background unless sky is explicitly enabled', () => {
  const h = captureHarness();
  const capture = new CaptureRender(1);
  const sky = new Color(0x123456);
  h.scene.background = sky;
  h.render.mockImplementation(() => {
    expect(h.scene.background).toBe(capture.parameters.config.showFlags.sky === true ? sky : null);
  });
  capture.prepare(h.engine, h.owner);
  capture.render(h.engine, h.resolve);
  capture.parameters.config.showFlags = { sky: true };
  capture.render(h.engine, h.resolve);
  expect(h.scene.background).toBe(sky);
  capture.dispose();
});
