import {
  BoxGeometry,
  DirectionalLight,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  Scene,
  SkinnedMesh,
  Skeleton,
  Vector3,
} from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { castingSun, SUN_SHADOW, SunShadows, type SplatShadowReceiver } from './sunShadows.js';

/** A sun made casting, with a depth texture as three would have after its first draw. */
function sun(withMap = true): DirectionalLight {
  const light = castingSun(new DirectionalLight(0xffffff, 1));
  if (withMap) (light.shadow as { map: unknown }).map = { depthTexture: { id: 'depth' } };
  return light;
}

/** A splat of the fork class: it records what it was given. */
function receiver(): SplatShadowReceiver & { given: unknown[] } {
  const given: unknown[] = [];
  return {
    given,
    setShadowReceiver(options) {
      given.push(options);
    },
  };
}

/** A scene with a world group holding `holders`. */
function scene(...holders: Object3D[]): Scene {
  const s = new Scene();
  const world = new Group();
  world.name = 'world';
  for (const h of holders) world.add(h);
  s.add(world);
  s.updateMatrixWorld(true);
  return s;
}

describe('castingSun', () => {
  it("sets the sun's map, its camera's square and depth, before it joins the scene", () => {
    const light = sun(false);
    expect(light.castShadow).toBe(true);
    expect(light.shadow.mapSize.x).toBe(SUN_SHADOW.mapSize);
    const cam = light.shadow.camera;
    expect(cam.right - cam.left).toBe(2 * SUN_SHADOW.reach);
    expect(cam.far).toBeGreaterThan(cam.near);
    expect(() => new SunShadows(new DirectionalLight())).toThrow(/castingSun/);
  });
});

describe('SunShadows', () => {
  it("keeps the map's square on the viewed point in whole texels, the light up the sun's line", () => {
    const light = sun();
    const shadows = new SunShadows(light);
    const direction = new Vector3(0.3, 1, 0.2).normalize();
    shadows.follow(new Vector3(10.123, 2, -7.456), direction);
    // The target is the point moved only across the light's frame: along the light it is the point's own.
    const target = light.target.position;
    expect(target.dot(direction)).toBeCloseTo(new Vector3(10.123, 2, -7.456).dot(direction), 6);
    const texel = (2 * SUN_SHADOW.reach) / SUN_SHADOW.mapSize;
    const right = new Vector3().crossVectors(new Vector3(0, 1, 0), direction).normalize();
    expect((target.dot(right) / texel) % 1).toBeCloseTo(0, 6);
    expect(light.position.distanceTo(target)).toBeCloseTo(SUN_SHADOW.reach + 10, 6);
    // Again from a point a hair away: the same target (no crawl).
    shadows.follow(new Vector3(10.124, 2, -7.457), direction);
    expect(light.target.position.dot(right)).toBeCloseTo(target.dot(right), 6);
  });

  it('feeds the map to the receivers it is given and finds the rest in the scene, once the map exists', () => {
    const light = sun(false);
    const shadows = new SunShadows(light);
    const given = receiver();
    const found = receiver();
    const s = scene(found as unknown as Object3D);
    shadows.frame(s, [given], []);
    expect(given.given).toHaveLength(0);
    expect(shadows.info().waiting).toBe(1);
    (light.shadow as { map: unknown }).map = { depthTexture: { id: 'depth' } };
    shadows.frame(s, [given], []);
    expect(given.given).toHaveLength(1);
    const options = given.given[0] as { size: number; matrix: Matrix4; taps: number[] };
    expect(options.size).toBe(SUN_SHADOW.mapSize);
    expect(options.taps).toHaveLength(27);
    expect(shadows.info()).toMatchObject({ mapIn: true, receivers: 1, waiting: 0 });
    // The map made anew by three: every receiver is given it again.
    (light.shadow as { map: unknown }).map = { depthTexture: { id: 'depth 2' } };
    shadows.frame(s, [given], []);
    expect(given.given).toHaveLength(2);
    expect(shadows.info().rebinds).toBe(1);
  });

  it('marks what casts and what takes: a basic mesh relit, a wide flat one a ground, a named holder casting, a body a caster', () => {
    const light = sun();
    const machine = new Group();
    machine.name = 'thing:bike-1';
    const part = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
    machine.add(part);
    const statue = new Group();
    statue.name = 'thing:statue';
    const stone = new Mesh(new BoxGeometry(1, 3, 1), new MeshBasicMaterial({ color: 0x808080 }));
    statue.add(stone);
    const ground = new Mesh(new BoxGeometry(60, 0.2, 60), new MeshStandardMaterial());
    ground.name = 'lawn';
    const sky = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    sky.name = 'sky';
    const rig = new Group();
    const body = new SkinnedMesh(new BoxGeometry(0.5, 1.8, 0.3), new MeshStandardMaterial());
    body.name = 'body';
    body.bind(new Skeleton([]));
    rig.add(body);
    const s = scene(machine, statue, ground, sky, rig);
    const shadows = new SunShadows(light, {
      casters: (holder) => holder.name.startsWith('thing:bike-'),
    });
    // The marking happens on the second frame and every thirtieth after.
    shadows.frame(s, [], [rig]);
    shadows.frame(s, [], [rig]);
    expect(part.castShadow).toBe(true);
    expect(part.receiveShadow).toBe(true);
    expect((stone.material as { isMeshStandardMaterial?: boolean }).isMeshStandardMaterial).toBe(
      true,
    );
    expect(stone.castShadow).toBe(true);
    expect(stone.receiveShadow).toBe(true);
    expect(ground.receiveShadow).toBe(true);
    expect(ground.castShadow).toBe(false);
    expect(sky.castShadow).toBe(false);
    expect(sky.receiveShadow).toBe(false);
    const proxy = rig.getObjectByName('shadow-body') as SkinnedMesh;
    expect(proxy.isSkinnedMesh).toBe(true);
    expect(proxy.castShadow).toBe(true);
    expect(shadows.info()).toMatchObject({ machines: 1, bodies: 1, relit: 1 });
  });
});
