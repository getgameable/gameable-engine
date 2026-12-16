import { expect, it, vi } from 'vitest';
import { CubeRenderTarget, MeshStandardMaterial, PerspectiveCamera, Vector3 } from 'three/webgpu';
import { SceneCaptures } from './index';
import { CaptureRender } from './render';
import { captureHarness } from './testSupport';

it('renders all six WebGPU cube faces with local grading and optional owner rotation', () => {
  const h = captureHarness();
  const capture = new CaptureRender(1);
  Object.assign(capture.parameters.config, {
    kind: 'cube',
    captureRotation: false,
    width: 64,
    height: 64,
    postProcessSettings: { exposure: 3 },
    postProcessBlendWeight: 0.5,
  });
  h.owner.position.set(2, 3, 4);
  h.owner.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
  h.renderer.xr.enabled = true;
  h.state.face = 3;
  h.state.mip = 2;
  const previousTarget = h.state.target;
  const directions: Vector3[] = [];
  const faces: number[] = [];
  h.render.mockImplementation((root, camera) => {
    if (root === h.scene) {
      expect(camera).toBeInstanceOf(PerspectiveCamera);
      expect((camera as PerspectiveCamera).aspect).toBe(1);
      expect(camera.getWorldPosition(new Vector3())).toEqual(new Vector3(2, 3, 4));
      directions.push(camera.getWorldDirection(new Vector3()));
      expect(h.renderer.xr.enabled).toBe(false);
    } else {
      expect(h.state.target).toBeInstanceOf(CubeRenderTarget);
      faces.push(h.state.face);
    }
  });
  capture.prepare(h.engine, h.owner);
  capture.render(h.engine, h.resolve);
  expect(faces).toEqual([0, 1, 2, 3, 4, 5]);
  expect(directions).toHaveLength(6);
  for (let i = 0; i < 6; i += 2) expect(directions[i].dot(directions[i + 1])).toBeCloseTo(-1);
  expect(capture.composite.look.exposure).toBe(2);
  expect(capture.target?.width).toBe(64);
  const cube = capture.ensureTarget() as CubeRenderTarget;
  const images = cube.texture.images as { width: number; height: number }[];
  expect(images.map((image) => [image.width, image.height])).toEqual(
    Array.from({ length: 6 }, () => [64, 64]),
  );
  expect(h.state.target).toBe(previousTarget);
  expect(h.state.face).toBe(3);
  expect(h.state.mip).toBe(2);
  expect(h.renderer.xr.enabled).toBe(true);
  const first = directions[0].clone();
  directions.length = 0;
  capture.parameters.config.captureRotation = true;
  capture.prepare(h.engine, h.owner);
  capture.render(h.engine, h.resolve);
  const rotated = first.applyQuaternion(h.owner.quaternion);
  expect(directions[0].distanceTo(rotated)).toBeLessThan(0.00001);
  const dispose = vi.spyOn(capture.ensureTarget(), 'dispose');
  capture.dispose();
  expect(dispose).toHaveBeenCalledOnce();
});

it('schedules cube demand, movement and requests and restores reflection material slots', () => {
  const h = captureHarness();
  const captures = new SceneCaptures(h.engine, h.resolve);
  const param = (id: number, field: string, value: number | boolean): void => {
    captures.parameter(
      id,
      `sceneCapture.${field}`,
      typeof value === 'number' ? { tag: 'scalar', val: value } : { tag: 'boolean', val: value },
    );
  };
  param(1, 'kind', 1);
  param(1, 'everyFrame', false);
  const original = h.screen.material;
  captures.update();
  expect(h.render).not.toHaveBeenCalled();
  param(2, 'bind.0', 1);
  let scenes = 0;
  h.render.mockImplementation((root) => {
    if (root === h.scene) {
      scenes++;
      expect(h.screen.visible).toBe(false);
    }
  });
  captures.update();
  expect(scenes).toBe(6);
  const material = h.screen.material as MeshStandardMaterial;
  expect(material.envMap).not.toBeNull();
  expect(material.map).toBeNull();
  captures.update();
  expect(scenes).toBe(6);
  h.owner.position.x = 2;
  captures.update();
  expect(scenes).toBe(12);
  param(1, 'enabled', false);
  param(1, 'request', 8);
  captures.update();
  expect(scenes).toBe(12);
  param(1, 'enabled', true);
  captures.update();
  expect(scenes).toBe(18);
  param(1, 'everyFrame', true);
  captures.update();
  expect(scenes).toBe(24);
  param(1, 'width', 64);
  param(1, 'height', 64);
  captures.update();
  expect((h.screen.material as MeshStandardMaterial).envMap).not.toBe(material.envMap);
  param(1, 'kind', 0);
  captures.update();
  expect((h.screen.material as MeshStandardMaterial).envMap).toBeNull();
  expect((h.screen.material as MeshStandardMaterial).map).not.toBeNull();
  param(1, 'destroy', true);
  expect(h.screen.material).toBe(original);
  captures.dispose();
});

it('retries a failed cube transaction and restores face, lists, show flags and lens state', () => {
  const h = captureHarness();
  const capture = new CaptureRender(1);
  Object.assign(capture.parameters.config, {
    kind: 'cube',
    showFlags: { shadows: false },
    primitiveRenderMode: 'showOnlyList',
    showOnlyComponents: [3],
    hiddenComponents: [4],
  });
  h.subject.castShadow = true;
  const original = h.subject.material;
  const target = h.state.target;
  capture.prepare(h.engine, h.owner);
  const lens = capture.lens.camera;
  let attempts = 0;
  h.render.mockImplementation((root) => {
    if (root !== h.scene) return;
    expect(h.subject.visible).toBe(true);
    expect(h.hidden.visible).toBe(false);
    expect(h.subject.castShadow).toBe(false);
    if (++attempts === 3) throw new Error('face failure');
  });
  expect(() => {
    capture.render(h.engine, h.resolve);
  }).toThrow('face failure');
  expect(capture.lens.camera).toBe(lens);
  expect(h.state.target).toBe(target);
  expect(h.subject.material).toBe(original);
  expect(h.subject.castShadow).toBe(true);
  expect(h.hidden.visible).toBe(false);
  expect(capture.parameters.requested).toBe(true);
  h.render.mockReset();
  capture.render(h.engine, h.resolve);
  expect(capture.parameters.requested).toBe(false);
  capture.dispose();
});
