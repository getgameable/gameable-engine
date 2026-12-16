import { expect, it } from 'vitest';
import { Group, PerspectiveCamera, SpotLight } from 'three/webgpu';
import { SpotLights } from './SpotLights';

it('parents the beam to the camera, applies settings, reparents and removes it', () => {
  const camera = new PerspectiveCamera(),
    root = new Group(),
    scene = new Group(),
    bridge = new SpotLights(camera, scene);
  const c = {
    entity: 1,
    color: { x: 1, y: 0.5, z: 0.2 },
    intensity: 30,
    radius: 14,
    angle: 30,
    penumbra: 0.4,
    cameraAttached: true,
    enabled: true,
  };
  bridge.set(c, root);
  const light = camera.children[0] as SpotLight;
  expect(light).toBeInstanceOf(SpotLight);
  expect(scene.getObjectById(light.id)).toBe(light);
  expect(light.target.position.z).toBe(-1);
  expect(light.distance).toBe(14);
  expect(light.angle).toBeCloseTo(Math.PI / 6);
  camera.rotation.y = 1;
  camera.rotation.x = 0.5;
  camera.updateMatrixWorld(true);
  expect(light.parent).toBe(camera);
  c.cameraAttached = false;
  c.enabled = false;
  bridge.set(c, root);
  expect(light.parent).toBe(root);
  expect(light.visible).toBe(false);
  bridge.remove(1);
  expect(root.children).toHaveLength(0);
});
