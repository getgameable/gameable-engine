/**
 * The shadow system's settings and behaviour, against a stand-in renderer: which level a device
 * gets, what each level draws, which source chooses the light, that the light never flickers
 * and turns in smoothly, and that switching levels or removing things leaves nothing behind.
 * The pictures themselves are checked in a real browser (see the hello world's `?shadowinfo=1`).
 */
import {
  Bone,
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicNodeMaterial,
  Object3D,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
  Vector4,
  type WebGPURenderer,
} from 'three/webgpu';
import { createGaussianSplatGeometry } from 'three/addons/utils/GaussianSplatUtils.js';
import { describe, expect, it, vi } from 'vitest';

import { directionFromAngles, type KeyLightEstimate } from './keyLight.js';
import {
  clusterShadowCasters,
  createSplatShadows,
  defaultShadowQuality,
  parseShadowQuality,
  SHADOW_QUALITIES,
  shadowQualityPreset,
} from './shadows.js';
import type { SplatShadowSource } from './shadowSources.js';
import {
  AnimatedGaussianSplat,
  type SplatShadowSourceReceiver,
} from './three-fork/AnimatedGaussianSplat.js';

/** A renderer that records its draws; `webgpu: false` is the WebGL fallback. */
function stubRenderer(webgpu = true): WebGPURenderer & { render: ReturnType<typeof vi.fn> } {
  let target: unknown = null;
  return {
    backend: { isWebGPUBackend: webgpu },
    coordinateSystem: 2001,
    getRenderTarget: () => target,
    setRenderTarget: (next: unknown) => {
      target = next;
    },
    render: vi.fn(),
  } as unknown as WebGPURenderer & { render: ReturnType<typeof vi.fn> };
}

/** A two-bone body (root, head) with feet, four vertices: two body, two head. */
function rig(): { rig: Group; holder: Group; mesh: SkinnedMesh } {
  const root = new Bone();
  root.name = 'root';
  const head = new Bone();
  head.name = 'c_head';
  head.position.y = 1.5;
  const footL = new Bone();
  footL.name = 'l_foot';
  footL.position.set(0.1, 0.08, 0);
  const footR = new Bone();
  footR.name = 'r_foot';
  footR.position.set(-0.1, 0.08, 0);
  root.add(head, footL, footR);
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new Float32BufferAttribute([0, 0.5, 0, 0, 1, 0, 0, 1.5, 0, 0, 1.7, 0], 3),
  );
  geometry.setAttribute(
    'skinIndex',
    new Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0], 4),
  );
  geometry.setAttribute(
    'skinWeight',
    new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0.5, 0.5, 0, 0], 4),
  );
  const mesh = new SkinnedMesh(geometry, new MeshBasicNodeMaterial());
  mesh.name = 'body';
  const group = new Group();
  group.add(root, mesh);
  group.updateMatrixWorld(true);
  mesh.bind(new Skeleton([root, head, footL, footR]));
  const holder = new Group();
  holder.add(group);
  return { rig: group, holder, mesh };
}

/** A light that a character's colours might carry, sure of itself. */
const CAPTURED: KeyLightEstimate = {
  direction: directionFromAngles(30, 45),
  azimuth: 30,
  elevation: 45,
  keyToFill: 2,
  shadowStrength: 0.5,
  confidence: 0.6,
};

/** A 6 x 3 x 6 m room of grey gaussians with one bright ceiling lamp at (1.5, 3, -1). */
function room(): AnimatedGaussianSplat {
  const centers: number[] = [];
  const colors: number[] = [];
  const add = (x: number, y: number, z: number, value: number): void => {
    centers.push(x, y, z);
    colors.push(value, value, value, 255);
  };
  for (let a = -3; a <= 3; a += 0.2) {
    for (let b = -3; b <= 3; b += 0.2) {
      add(a, 0, b, 90);
      add(a, 3, b, Math.abs(a - 1.5) < 0.5 && Math.abs(b + 1) < 0.5 ? 255 : 110);
    }
    for (let h = 0; h <= 3; h += 0.2) {
      add(a, h, -3, 100);
      add(a, h, 3, 100);
      add(-3, h, a, 100);
      add(3, h, a, 100);
    }
  }
  const count = centers.length / 3;
  const covariances = new Float32Array(count * 6);
  for (let i = 0; i < count; i += 1) covariances.set([4e-4, 0, 0, 4e-4, 0, 4e-4], i * 6);
  return new AnimatedGaussianSplat(
    createGaussianSplatGeometry(new Float32Array(centers), covariances, new Uint8Array(colors)),
  );
}

/**
 * A small splat dense enough to fill the cubes it is cast through.
 *
 * @param alpha Its gaussians' opacity, 0 to 255.
 * @returns The splat.
 */
function denseSplat(alpha = 255): AnimatedGaussianSplat {
  const centers: number[] = [];
  const colors: number[] = [];
  for (let x = 0; x < 0.5; x += 0.02)
    for (let y = 0; y < 0.5; y += 0.02) {
      centers.push(x, y, 0.1);
      colors.push(200, 200, 200, alpha);
    }
  const count = centers.length / 3;
  const covariances = new Float32Array(count * 6);
  for (let i = 0; i < count; i += 1) covariances.set([4e-4, 0, 0, 4e-4, 0, 4e-4], i * 6);
  return new AnimatedGaussianSplat(
    createGaussianSplatGeometry(new Float32Array(centers), covariances, new Uint8Array(colors)),
  );
}

/** Degrees between the system's light and a direction. */
function angleTo(
  info: { azimuth: number; elevation: number },
  direction: ArrayLike<number>,
): number {
  const d = new Vector3(...directionFromAngles(info.azimuth, info.elevation));
  return (d.angleTo(new Vector3(direction[0], direction[1], direction[2])) * 180) / Math.PI;
}

describe('shadow levels', () => {
  it('lists the four levels, lowest first', () => {
    expect(SHADOW_QUALITIES).toEqual(['off', 'contact', 'simple', 'soft']);
  });

  it('draws nothing when off, feet only for contact, one 1024 map and 9 taps for simple, two maps (2048) and 25 taps for soft', () => {
    expect(shadowQualityPreset('simple').characterMap).toBe(false);
    expect(shadowQualityPreset('soft').characterMap).toBe(true);
    expect(shadowQualityPreset('off')).toMatchObject({ mapSize: 0, contact: false });
    expect(shadowQualityPreset('contact')).toMatchObject({ mapSize: 0, contact: true });
    const simple = shadowQualityPreset('simple');
    const soft = shadowQualityPreset('soft');
    expect(simple.mapSize).toBe(1024);
    expect(simple.taps.length / 3).toBe(9);
    expect(soft.mapSize).toBe(2048);
    expect(soft.taps.length / 3).toBe(25);
    for (const { taps } of [simple, soft]) {
      let sum = 0;
      for (let t = 2; t < taps.length; t += 3) sum += taps[t];
      expect(sum).toBeCloseTo(1, 10);
    }
  });

  it('starts a computer at soft, a phone at simple and a small-memory phone at contact', () => {
    expect(defaultShadowQuality({ coarsePointer: false, shortSide: 1080, deviceMemory: 8 })).toBe(
      'soft',
    );
    expect(defaultShadowQuality({ coarsePointer: true, shortSide: 390 })).toBe('simple');
    expect(defaultShadowQuality({ coarsePointer: true, shortSide: 412, deviceMemory: 2 })).toBe(
      'contact',
    );
    // A tablet held either way is a computer-sized screen.
    expect(defaultShadowQuality({ coarsePointer: true, shortSide: 1024, deviceMemory: 8 })).toBe(
      'soft',
    );
  });

  it('reads a level from untrusted text', () => {
    expect(parseShadowQuality('soft')).toBe('soft');
    expect(parseShadowQuality('auto')).toBe('auto');
    expect(parseShadowQuality('ultra')).toBeNull();
    expect(parseShadowQuality(null)).toBeNull();
  });
});

describe('createSplatShadows', () => {
  it('is off, and stays off, on the WebGL fallback', () => {
    const renderer = stubRenderer(false);
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'soft' });
    expect(shadows.quality).toBe('off');
    shadows.setQuality('simple');
    expect(shadows.quality).toBe('off');
    const { rig: body, holder } = rig();
    shadows.addCharacter({}, { rig: body, holder });
    shadows.update(1 / 60);
    expect(renderer.render).not.toHaveBeenCalled();
    shadows.dispose();
  });

  it('draws two depth maps at soft, one at simple, none at contact, from its own casters', () => {
    const renderer = stubRenderer();
    const scene = new Object3D();
    const shadows = createSplatShadows(renderer, scene, { quality: 'soft' });
    const { rig: body, holder, mesh } = rig();
    scene.add(holder);
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    shadows.addCharacter({}, { rig: body, holder, splat, captured: CAPTURED });
    shadows.update(1 / 60);
    expect(renderer.render).toHaveBeenCalledTimes(2);
    // Its own small scene, never the page's: the casters are the rig's proxies, nothing else.
    const casterScene = renderer.render.mock.calls[0][0] as Object3D;
    expect(casterScene).not.toBe(scene);
    const proxies = casterScene.children.filter((c) => c instanceof SkinnedMesh);
    expect(proxies).toHaveLength(2);
    expect((proxies[0] as SkinnedMesh).geometry).toBe(mesh.geometry);
    expect((proxies[0] as SkinnedMesh).skeleton).toBe(mesh.skeleton);
    // The head is left out of the character's own shadow: its vertices carry 0.
    const cast = mesh.geometry.getAttribute('aosShadowCast');
    expect(Array.from(cast.array)).toEqual([1, 1, 0, 0.5]);
    // The character receives; with no place, a see-through ground shows the shadow.
    expect(
      (splat as unknown as { _buffers: { shadowReceiver: unknown } })._buffers.shadowReceiver,
    ).not.toBeNull();
    expect(shadows.info.ground).toBe(true);
    // Simple: one map, the characters onto the place or the ground; they do not receive.
    renderer.render.mockClear();
    shadows.setQuality('simple');
    shadows.update(1 / 60);
    expect(renderer.render).toHaveBeenCalledTimes(1);
    expect(
      (splat as unknown as { _buffers: { shadowReceiver: unknown } })._buffers.shadowReceiver,
    ).toBeNull();
    renderer.render.mockClear();
    shadows.setQuality('contact');
    shadows.update(1 / 60);
    expect(renderer.render).not.toHaveBeenCalled();
    expect(shadows.info.ground).toBe(true);
    expect(
      (splat as unknown as { _buffers: { shadowReceiver: unknown } })._buffers.shadowReceiver,
    ).toBeNull();
    shadows.setQuality('off');
    expect(shadows.info.ground).toBe(false);
    shadows.dispose();
    expect(scene.getObjectByName('gameable:shadow-ground')).toBeUndefined();
  });

  it('takes the light from the character when there is no place, turned by its facing', () => {
    const shadows = createSplatShadows(stubRenderer(), new Object3D(), { quality: 'simple' });
    const { rig: body, holder } = rig();
    holder.rotation.y = Math.PI / 2; // facing +x: the light turns 90 degrees with it
    shadows.addCharacter({}, { rig: body, holder, captured: CAPTURED });
    expect(shadows.info.route).toBe('character');
    expect(shadows.info.azimuth).toBeCloseTo(120, 3);
    expect(shadows.info.elevation).toBeCloseTo(45, 3);
    shadows.dispose();
  });

  it('uses the default light when the character carries no clear key', () => {
    const shadows = createSplatShadows(stubRenderer(), new Object3D(), { quality: 'simple' });
    const { rig: body, holder } = rig();
    shadows.addCharacter({}, { rig: body, holder, captured: { ...CAPTURED, confidence: 0.05 } });
    expect(shadows.info.route).toBe('default');
    shadows.dispose();
  });

  it('prefers a place that is sure of its light, and turns to it smoothly, never flickering', () => {
    const shadows = createSplatShadows(stubRenderer(), new Object3D(), {
      quality: 'simple',
      turnSeconds: 1,
    });
    const { rig: body, holder } = rig();
    holder.position.set(0, 0, 0);
    shadows.addCharacter({}, { rig: body, holder, captured: CAPTURED });
    shadows.update(1 / 60);
    const before = shadows.info;
    // The same frame again and again: the light does not move at all.
    for (let i = 0; i < 30; i += 1) shadows.update(1 / 60);
    expect(shadows.info.azimuth).toBe(before.azimuth);
    expect(shadows.info.elevation).toBe(before.elevation);
    // A place arrives: read from where the character stands (chest height), the lamp.
    const place = room();
    shadows.addPlace(place);
    shadows.update(1 / 60);
    const lamp = [1.5, 3 - 1.2, -1];
    expect(shadows.info.route).toBe('place gaussians');
    const first = angleTo(shadows.info, lamp);
    const start = angleTo(before, lamp);
    expect(first).toBeLessThan(start);
    expect(first).toBeGreaterThan(1); // one frame in: part of the way, not a jump
    for (let i = 0; i < 180; i += 1) shadows.update(1 / 60);
    expect(angleTo(shadows.info, lamp)).toBeLessThan(10);
    expect(
      (place as unknown as { _buffers: { shadowReceiver: unknown } })._buffers.shadowReceiver,
    ).not.toBeNull();
    expect(shadows.info.ground).toBe(false);
    shadows.removePlace(place);
    expect(
      (place as unknown as { _buffers: { shadowReceiver: unknown } })._buffers.shadowReceiver,
    ).toBeNull();
    expect(shadows.info.route).toBe('character');
    shadows.dispose();
  });

  it("lets a game's own light win, and hands back when it is cleared", () => {
    const shadows = createSplatShadows(stubRenderer(), new Object3D(), { quality: 'soft' });
    const { rig: body, holder } = rig();
    shadows.addCharacter({}, { rig: body, holder, captured: CAPTURED });
    const light = {
      ...CAPTURED,
      direction: directionFromAngles(-90, 60),
      azimuth: -90,
      elevation: 60,
    };
    shadows.setKeyLight(light);
    expect(shadows.info.route).toBe('game');
    shadows.setKeyLight(null);
    expect(shadows.info.route).toBe('character');
    shadows.dispose();
  });

  it('holds the shadow strength inside a readable range', () => {
    const shadows = createSplatShadows(stubRenderer(), new Object3D(), { quality: 'soft' });
    const { rig: body, holder } = rig();
    shadows.addCharacter(
      {},
      { rig: body, holder, captured: { ...CAPTURED, shadowStrength: 0.02 } },
    );
    expect(shadows.info.strength).toBeCloseTo(0.25, 6);
    shadows.setKeyLight({ ...CAPTURED, shadowStrength: 0.99 });
    expect(shadows.info.strength).toBeCloseTo(0.8, 6);
    shadows.dispose();
  });

  it("darkens the gaussians by a share of their files' colours with strengthOf 'file', and says the same strength", () => {
    for (const strengthOf of ['light', 'file'] as const) {
      const shadows = createSplatShadows(stubRenderer(), new Object3D(), {
        quality: 'soft',
        strengthOf,
      });
      const { rig: body, holder } = rig();
      const splat = new AnimatedGaussianSplat({ capacity: 4 });
      const place = room();
      shadows.addPlace(place);
      shadows.addCharacter({}, { rig: body, holder, splat });
      shadows.setKeyLight({ ...CAPTURED, shadowStrength: 0.45 });
      expect(shadows.info.strength).toBeCloseTo(0.45, 6);
      // what is left of a colour on screen: all of the linear light but the strength, encoded again
      const left = (1 - receiverValue(place, 'strength')) ** (1 / 2.2);
      expect(left).toBeCloseTo(strengthOf === 'file' ? 0.55 : 0.55 ** (1 / 2.2), 6);
      shadows.dispose();
    }
  });

  it('forgets a removed character: no casters, no receiver', () => {
    const renderer = stubRenderer();
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'simple' });
    const { rig: body, holder } = rig();
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    const key = {};
    shadows.addCharacter(key, { rig: body, holder, splat });
    shadows.removeCharacter(key);
    expect(shadows.info.characters).toBe(0);
    expect(
      (splat as unknown as { _buffers: { shadowReceiver: unknown } })._buffers.shadowReceiver,
    ).toBeNull();
    renderer.render.mockClear();
    shadows.update(1 / 60);
    expect(renderer.render).not.toHaveBeenCalled();
    shadows.dispose();
  });
});

/** A receiver's uniform as it would read at the next render. */
function receiverValue(
  splat: AnimatedGaussianSplat,
  name: 'bias' | 'strength' | 'tileCount',
): number {
  const receiver = (
    splat as unknown as {
      _buffers: { shadowReceiver: Record<string, { update(frame: object): void; value: number }> };
    }
  )._buffers.shadowReceiver;
  receiver[name].update({});
  return receiver[name].value;
}

describe('redraws', () => {
  it('keeps the maps while nothing moves, and draws again when a bone moves', () => {
    const renderer = stubRenderer();
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'soft' });
    const { rig: body, holder } = rig();
    shadows.addCharacter({}, { rig: body, holder, captured: CAPTURED });
    shadows.update(1 / 60);
    expect(renderer.render).toHaveBeenCalledTimes(2);
    expect(shadows.info.rendered).toBe(true);
    // A frozen pose: the same maps, frame after frame.
    renderer.render.mockClear();
    for (let i = 0; i < 10; i += 1) shadows.update(1 / 60);
    expect(renderer.render).not.toHaveBeenCalled();
    expect(shadows.info.rendered).toBe(false);
    expect(shadows.info.renders).toBe(1);
    // A clip moves one bone a little: both maps again, once.
    (body.getObjectByName('c_head') as Bone).rotation.x += 0.01;
    shadows.update(1 / 60);
    expect(renderer.render).toHaveBeenCalledTimes(2);
    expect(shadows.info.rendered).toBe(true);
    shadows.update(1 / 60);
    expect(renderer.render).toHaveBeenCalledTimes(2);
    // The whole character walks.
    holder.position.x += 0.5;
    shadows.update(1 / 60);
    expect(renderer.render).toHaveBeenCalledTimes(4);
    shadows.dispose();
  });

  it('draws again while the light turns, and stops once it has', () => {
    const renderer = stubRenderer();
    const shadows = createSplatShadows(renderer, new Object3D(), {
      quality: 'simple',
      turnSeconds: 0.1,
    });
    const { rig: body, holder } = rig();
    shadows.addCharacter({}, { rig: body, holder, captured: CAPTURED });
    shadows.update(1 / 60);
    shadows.update(1 / 60);
    expect(shadows.info.rendered).toBe(false);
    shadows.setKeyLight({
      ...CAPTURED,
      direction: directionFromAngles(-90, 60),
      azimuth: -90,
      elevation: 60,
    });
    shadows.update(1 / 60);
    expect(shadows.info.rendered).toBe(true);
    let frames = 0;
    while (shadows.info.rendered && frames < 600) {
      shadows.update(1 / 60);
      frames += 1;
    }
    expect(frames).toBeGreaterThan(1); // it turned over several frames, drawing each
    expect(frames).toBeLessThan(600); // and then stopped
    expect(shadows.info.azimuth).toBeCloseTo(-90, 2);
    shadows.dispose();
  });

  it('draws again when a character or a place comes or goes, or the level changes', () => {
    const renderer = stubRenderer();
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'simple' });
    const first = rig();
    shadows.addCharacter({}, { rig: first.rig, holder: first.holder });
    shadows.update(1 / 60);
    shadows.update(1 / 60);
    expect(shadows.info.rendered).toBe(false);
    const second = rig();
    second.holder.position.x = 0.6;
    const key = {};
    shadows.addCharacter(key, { rig: second.rig, holder: second.holder });
    shadows.update(1 / 60);
    expect(shadows.info.rendered).toBe(true);
    shadows.update(1 / 60);
    expect(shadows.info.rendered).toBe(false);
    shadows.removeCharacter(key);
    shadows.update(1 / 60);
    expect(shadows.info.rendered).toBe(true);
    const place = room();
    shadows.addPlace(place);
    shadows.update(1 / 60);
    expect(shadows.info.rendered).toBe(true);
    shadows.setQuality('soft');
    for (let i = 0; i < 300 && shadows.info.rendered; i += 1) shadows.update(1 / 60);
    shadows.setQuality('simple');
    shadows.update(1 / 60);
    expect(shadows.info.rendered).toBe(true);
    shadows.dispose();
  });

  it('draws again when a collider moves', () => {
    const renderer = stubRenderer();
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'soft' });
    const { rig: body, holder } = rig();
    shadows.addCharacter({}, { rig: body, holder });
    const collider = new Group();
    shadows.addPlace(new AnimatedGaussianSplat({ capacity: 4 }), { collider });
    for (let i = 0; i < 300; i += 1) shadows.update(1 / 60); // the place's light turns in
    shadows.update(1 / 60);
    expect(shadows.info.rendered).toBe(false);
    collider.position.y = 0.2;
    shadows.update(1 / 60);
    expect(shadows.info.rendered).toBe(true);
    shadows.dispose();
  });
});

/** A one-metre box mesh standing on the floor at the origin. */
function prop(): Mesh {
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicNodeMaterial());
  mesh.position.y = 0.5;
  mesh.updateMatrixWorld(true);
  return mesh;
}

/**
 * The shadow sources a place's receiver was last given.
 *
 * @param spy The place's `setShadowReceiver`, spied on.
 * @returns Its `sources`.
 */
function lastSources(spy: { mock: { calls: unknown[][] } }): SplatShadowSourceReceiver {
  const options = spy.mock.calls.at(-1)?.[0] as { sources?: SplatShadowSourceReceiver } | null;
  if (!options?.sources) throw new Error('no shadow sources were given to the place');
  return options.sources;
}

/**
 * Where a tile puts a world point: normalised device coordinates, and w.
 *
 * @param sources The receiver's sources.
 * @param tile The tile.
 * @param point The world point.
 * @returns `[x, y, z, w]`, x y z divided by w.
 */
function project(
  sources: SplatShadowSourceReceiver,
  tile: number,
  point: readonly [number, number, number],
): [number, number, number, number] {
  const clip = new Vector4(...point, 1).applyMatrix4(sources.tiles[tile]);
  return [clip.x / clip.w, clip.y / clip.w, clip.z / clip.w, clip.w];
}

describe('shadow sources', () => {
  const spot: SplatShadowSource = {
    type: 'spot',
    position: [0, 3, 0],
    direction: [0, -1, 0],
    angle: 0.6,
    range: 8,
    softness: 0.2,
    strength: 0.7,
  };

  it('shades a place from a spot, with only a mesh casting, and draws again only when it moves', () => {
    const renderer = stubRenderer();
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'soft' });
    const place = room();
    const receive = vi.spyOn(place, 'setShadowReceiver');
    shadows.addPlace(place, { sources: [spot] });
    const box = prop();
    shadows.addCaster(box);
    shadows.update(1 / 60);
    // No character: no key light maps, one atlas tile.
    expect(renderer.render).toHaveBeenCalledTimes(1);
    expect(shadows.info).toMatchObject({ shadowSources: 1, sourceTiles: 1, casters: 1 });
    const options = receive.mock.calls.at(-1)?.[0] as { map: unknown };
    expect(options.map).toBeNull();
    const sources = lastSources(receive);
    expect(sources.live).toEqual({ count: 1, grid: 1 });
    // The spot looks straight down: the floor under it is the tile's middle, in front of the camera.
    const [x, y, z, w] = project(sources, 0, [0, 0, 0]);
    expect(Math.abs(x)).toBeLessThan(1e-6);
    expect(Math.abs(y)).toBeLessThan(1e-6);
    expect(z).toBeGreaterThan(0);
    expect(z).toBeLessThan(1);
    expect(w).toBeGreaterThan(0);
    expect(sources.params[0].x).toBeCloseTo(0.7);
    expect(sources.at[0].toArray()).toEqual([0, 3, 0, 8]);
    expect(sources.cones[0].w).toBeCloseTo(Math.cos(0.6));
    // Nothing moves: the atlas stays; the box moves: once more; the box goes: once more.
    renderer.render.mockClear();
    shadows.update(1 / 60);
    expect(renderer.render).not.toHaveBeenCalled();
    box.position.x = 0.4;
    shadows.update(1 / 60);
    expect(renderer.render).toHaveBeenCalledTimes(1);
    shadows.removeCaster(box);
    shadows.update(1 / 60);
    expect(renderer.render).toHaveBeenCalledTimes(2);
    expect(shadows.info.casters).toBe(0);
    shadows.dispose();
  });

  it('gives a point six tiles, each looking along its own axis', () => {
    const renderer = stubRenderer();
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'simple' });
    const place = room();
    const receive = vi.spyOn(place, 'setShadowReceiver');
    shadows.addPlace(place, {
      sources: [{ type: 'point', position: [1, 2, -1], range: 6, softness: 0, strength: 0.5 }],
    });
    shadows.addCaster(prop());
    shadows.update(1 / 60);
    // All six are aimed, but only the faces that can see the prop draw (the first always does:
    // it clears the atlas).
    expect(shadows.info.sourceTiles).toBe(6);
    expect(renderer.render).toHaveBeenCalledTimes(4);
    const sources = lastSources(receive);
    expect(sources.live).toEqual({ count: 6, grid: 3 });
    const axes: [number, number, number][] = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    for (let face = 0; face < 6; face += 1) {
      expect(sources.params[face].w).toBe(face);
      const [dx, dy, dz] = axes[face];
      const [x, y, , w] = project(sources, face, [1 + dx, 2 + dy, -1 + dz]);
      expect(Math.abs(x)).toBeLessThan(1e-6);
      expect(Math.abs(y)).toBeLessThan(1e-6);
      expect(w).toBeGreaterThan(0);
    }
    shadows.dispose();
  });

  it('frames a sun over everything that casts, and needs something casting', () => {
    const renderer = stubRenderer();
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'simple' });
    const place = room();
    const receive = vi.spyOn(place, 'setShadowReceiver');
    const sun: SplatShadowSource = {
      type: 'sun',
      direction: [0.3, -1, 0.2],
      softness: 0.5,
      strength: 0.6,
    };
    shadows.addPlace(place, { sources: [sun] });
    shadows.update(1 / 60);
    // Nothing casts yet: a sun has nothing to frame.
    expect(renderer.render).not.toHaveBeenCalled();
    shadows.addCaster(prop());
    shadows.update(1 / 60);
    expect(renderer.render).toHaveBeenCalledTimes(1);
    const sources = lastSources(receive);
    expect(sources.at[0].w).toBe(0);
    for (const corner of [
      [0.5, 1, 0.5],
      [-0.5, 0, -0.5],
    ] as const) {
      const [x, y, z] = project(sources, 0, corner);
      expect(Math.abs(x)).toBeLessThanOrEqual(1);
      expect(Math.abs(y)).toBeLessThanOrEqual(1);
      expect(z).toBeGreaterThan(0);
      expect(z).toBeLessThan(1);
    }
    shadows.dispose();
  });

  it('lets a splat cast through a mesh built from its gaussians, and stops it receiving', () => {
    const renderer = stubRenderer();
    let drawn: Object3D[] = [];
    renderer.render.mockImplementation((scene: Object3D) => {
      drawn = [...scene.children];
    });
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'soft' });
    shadows.addPlace(room(), { sources: [spot] });
    const statue = denseSplat();
    const receive = vi.spyOn(statue, 'setShadowReceiver');
    shadows.addPlace(statue);
    shadows.addCaster(statue);
    shadows.update(1 / 60);
    expect(shadows.info.casters).toBe(1);
    // Its stand-in, not the splat's own one quad.
    const stand = drawn[0] as Mesh;
    expect(stand.geometry).not.toBe(statue.geometry);
    expect(stand.geometry.index?.count).toBeGreaterThan(6);
    // It would shade itself.
    expect(receive).toHaveBeenLastCalledWith(null);
    // The stand-in follows it.
    statue.position.x = 1;
    statue.updateMatrixWorld(true);
    shadows.update(1 / 60);
    expect(stand.matrix.elements[12]).toBe(1);
    // Taken back, it receives again.
    shadows.removeCaster(statue);
    expect(shadows.info.casters).toBe(0);
    expect(receive.mock.calls.at(-1)?.[0]).not.toBeNull();
    shadows.dispose();
  });

  it('warns and does not cast for a splat that would need too large a mesh', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const renderer = stubRenderer();
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'soft' });
    // Pairs of gaussians 20 cm apart: each pair a cube of its own, so 12 triangles a pair. They
    // sit well inside their 5 cm cubes (the one at the origin sets where the cubes start).
    const pairs = 90_000;
    const centers = new Float32Array(pairs * 6 + 3);
    for (let i = 0; i < pairs; i += 1) {
      const x = (i % 300) * 0.2 + 0.025;
      const z = Math.floor(i / 300) * 0.2 + 0.025;
      centers.set([x, 0.025, z, x + 0.002, 0.025, z], i * 6 + 3);
    }
    const covariances = new Float32Array(pairs * 12 + 6);
    const colors = new Uint8Array(pairs * 8 + 4).fill(255);
    const huge = new AnimatedGaussianSplat(
      createGaussianSplatGeometry(centers, covariances, colors),
    );
    shadows.addCaster(huge);
    expect(shadows.info.casters).toBe(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('casts no shadow'));
    warn.mockRestore();
    shadows.dispose();
  });

  it('casts nothing for a splat inside a group, and warns: its quad would cast a square', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const renderer = stubRenderer();
    const drawn: Object3D[] = [];
    renderer.render.mockImplementation((scene: Object3D) => {
      drawn.push(...scene.children);
    });
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'soft' });
    shadows.addPlace(room(), { sources: [spot] });
    const statue = denseSplat();
    const group = new Object3D();
    group.add(statue);
    shadows.addCaster(group);
    shadows.update(1 / 60);
    // Nothing draws its one quad.
    expect(drawn.some((object) => (object as Mesh).geometry === statue.geometry)).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('call addCaster on the splat itself'),
    );
    warn.mockRestore();
    shadows.dispose();
  });

  it('warns and does not cast for a splat with nothing opaque enough', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const shadows = createSplatShadows(stubRenderer(), new Object3D(), { quality: 'soft' });
    shadows.addCaster(denseSplat(40));
    expect(shadows.info.casters).toBe(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('opaque enough'));
    warn.mockRestore();
    shadows.dispose();
  });

  it('draws into a tile only what it can see, and shows everything again after', () => {
    const renderer = stubRenderer();
    const seen: number[] = [];
    let drawn: Object3D | null = null;
    renderer.render.mockImplementation((scene: Object3D) => {
      drawn = scene;
      seen.push(scene.children.filter((child) => child.visible).length);
    });
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'soft' });
    shadows.addPlace(room(), { sources: [spot] });
    const far = prop();
    far.position.x = 20;
    far.updateMatrixWorld(true);
    shadows.addCaster(prop());
    shadows.addCaster(far);
    shadows.update(1 / 60);
    expect(seen).toEqual([1]);
    const scene = drawn as Object3D | null;
    expect(scene?.children.every((child) => child.visible)).toBe(true);
    shadows.dispose();
  });

  it('leaves a character out of the tiles that cannot see it, and skips an empty tile', () => {
    const renderer = stubRenderer();
    const seen: number[] = [];
    renderer.render.mockImplementation((scene: Object3D) => {
      seen.push(scene.children.filter((child) => child.visible).length);
    });
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'soft' });
    const { rig: body, holder } = rig();
    shadows.addCharacter({}, { rig: body, holder, captured: CAPTURED });
    const away = (x: number): SplatShadowSource => ({ ...spot, position: [x, 3, 0] });
    shadows.addPlace(room(), { sources: [away(50), away(-50), spot] });
    shadows.update(1 / 60);
    expect(shadows.info.sourceTiles).toBe(3);
    // The characters' own map shows it; the first spot draws empty, to clear the atlas; the
    // second, as empty, is skipped; the third is over it.
    expect(seen).toEqual([2, 0, 2]);
    shadows.dispose();
  });

  it('gives a hidden place no tiles and no key map, until it shows again', () => {
    const renderer = stubRenderer();
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'soft' });
    const { rig: body, holder } = rig();
    shadows.addCharacter({}, { rig: body, holder, captured: CAPTURED });
    const authoredPlace = room();
    const plainPlace = room();
    const hiding = new Object3D();
    hiding.add(authoredPlace, plainPlace);
    shadows.addPlace(authoredPlace, { sources: [spot] });
    shadows.addPlace(plainPlace);
    hiding.visible = false;
    renderer.render.mockClear();
    shadows.update(1 / 60);
    expect(shadows.info.sourceTiles).toBe(0);
    // The characters' own map alone.
    expect(renderer.render).toHaveBeenCalledTimes(1);
    hiding.visible = true;
    renderer.render.mockClear();
    shadows.update(1 / 60);
    expect(shadows.info.sourceTiles).toBe(1);
    // That, the key map for the plain place, and the tile: nothing else moved, yet they draw.
    expect(renderer.render).toHaveBeenCalledTimes(3);
    shadows.dispose();
  });

  it("replaces the key light on the place, and aims the characters' own shadow from the first spot", () => {
    const renderer = stubRenderer();
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'soft' });
    const { rig: body, holder } = rig();
    shadows.addCharacter({}, { rig: body, holder, captured: CAPTURED });
    shadows.addPlace(room(), { sources: [spot] });
    renderer.render.mockClear();
    shadows.update(1 / 60);
    // The characters' own map and the atlas; no key map for the place.
    expect(renderer.render).toHaveBeenCalledTimes(2);
    expect(shadows.info.route).toBe('shadow source');
    expect(shadows.info.elevation).toBeCloseTo(90, 1);
    // A place without sources wants the key map again.
    shadows.addPlace(room());
    renderer.render.mockClear();
    shadows.update(1 / 60);
    expect(renderer.render).toHaveBeenCalledTimes(3);
    shadows.dispose();
  });

  it("turns the characters' own shadow with a place turned after it was added", () => {
    const renderer = stubRenderer();
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'soft' });
    const { rig: body, holder } = rig();
    shadows.addCharacter({}, { rig: body, holder, captured: CAPTURED });
    const place = room();
    shadows.addPlace(place, { sources: [spot] });
    shadows.update(1 / 60);
    expect(shadows.info.elevation).toBeCloseTo(90, 1);
    // A quarter turn about z: the spot now looks along the floor, and so does the characters' shadow.
    place.rotation.z = Math.PI / 2;
    shadows.update(1 / 60);
    expect(shadows.info.route).toBe('shadow source');
    expect(shadows.info.elevation).toBeCloseTo(0, 1);
    shadows.dispose();
  });

  it('holds a spot wider than its map covers to the map, so its cone ends inside it', () => {
    const renderer = stubRenderer();
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'simple' });
    const place = room();
    const receive = vi.spyOn(place, 'setShadowReceiver');
    shadows.addPlace(place, { sources: [{ ...spot, angle: Math.PI / 2 - 0.01 }] });
    shadows.addCaster(prop());
    shadows.update(1 / 60);
    const sources = lastSources(receive);
    const edge = Math.acos(sources.cones[0].w);
    expect(edge).toBeCloseTo(1.48, 5);
    // A point on the cone's edge, a metre out from the spot, lands inside the tile (at its edge,
    // the widest the map covers).
    const [x, y, , w] = project(sources, 0, [Math.sin(edge), 3 - Math.cos(edge), 0]);
    expect(w).toBeGreaterThan(0);
    expect(Math.abs(x)).toBeLessThanOrEqual(1 + 1e-9);
    expect(Math.abs(y)).toBeLessThanOrEqual(1 + 1e-9);
    shadows.dispose();
  });

  it('follows the place: its sources move with it', () => {
    const renderer = stubRenderer();
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'simple' });
    const place = room();
    place.position.x = 5;
    const receive = vi.spyOn(place, 'setShadowReceiver');
    shadows.addPlace(place, { sources: [spot] });
    shadows.addCaster(prop());
    shadows.update(1 / 60);
    expect(lastSources(receive).at[0].toArray()).toEqual([5, 3, 0, 8]);
    shadows.dispose();
  });

  it('keeps at most sixteen tiles: a source that does not fit is left out', () => {
    const renderer = stubRenderer();
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'simple' });
    const point: SplatShadowSource = {
      type: 'point',
      position: [0, 2, 0],
      range: 5,
      softness: 0,
      strength: 0.5,
    };
    shadows.addPlace(room(), { sources: [point] });
    shadows.addPlace(room(), { sources: [point, point] });
    shadows.addCaster(prop());
    shadows.update(1 / 60);
    expect(shadows.info.sourceTiles).toBe(12);
    expect(shadows.info.shadowSources).toBe(2);
    shadows.dispose();
  });

  it("gives each place only its own sources' tiles: one place's sun never shades another", () => {
    const renderer = stubRenderer();
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'simple' });
    const a = room();
    const b = room();
    const receiveA = vi.spyOn(a, 'setShadowReceiver');
    const receiveB = vi.spyOn(b, 'setShadowReceiver');
    shadows.addPlace(a, { sources: [{ type: 'sun', direction: [0, -1, 0], softness: 0, strength: 0.5 }] });
    shadows.addPlace(b, { sources: [spot, spot] });
    shadows.addCaster(prop());
    shadows.update(1 / 60);
    expect(shadows.info.sourceTiles).toBe(3);
    expect(lastSources(receiveA).span).toEqual({ first: 0, count: 1 });
    expect(lastSources(receiveB).span).toEqual({ first: 1, count: 2 });
    shadows.dispose();
  });
});

describe('framing characters apart', () => {
  it('keeps characters standing together in one group, a lone one in group 0', () => {
    expect(clusterShadowCasters([{ x: 3, z: -2, radius: 1 }])).toEqual([0]);
    expect(
      clusterShadowCasters([
        { x: 0, z: 0, radius: 1 },
        { x: 1, z: 0, radius: 1 },
        { x: 0.5, z: 0.8, radius: 1 },
      ]),
    ).toEqual([0, 0, 0]);
  });

  it('gives characters standing apart a group each, at most four', () => {
    expect(
      clusterShadowCasters([
        { x: 0, z: 0, radius: 1 },
        { x: 1, z: 0, radius: 1 },
        { x: 8, z: 0, radius: 1 },
      ]),
    ).toEqual([0, 0, 1]);
    const six = [0, 10, 20, 30, 40, 50].map((x) => ({ x, z: 0, radius: 1 }));
    // Six in a row, 10 m apart: neighbours pair up, down to four groups, then a third pair joins
    // as that leaves no texel coarser than the first two pairs already have.
    expect(clusterShadowCasters(six)).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('splits two characters only when a tile each is sharper, and does not flicker at the limit', () => {
    // 3 m apart: one camera would need a 2.5 m circle, coarser than a tile each (twice 1 m).
    // 1.5 m apart: their circles overlap, so they share.
    const at = (gap: number): { x: number; z: number; radius: number }[] => [
      { x: 0, z: 0, radius: 1 },
      { x: gap, z: 0, radius: 1 },
    ];
    expect(clusterShadowCasters(at(3))).toEqual([0, 1]);
    expect(clusterShadowCasters(at(1.5))).toEqual([0, 0]);
    // 2.2 m apart (a 2.1 m circle, 5 % coarser): kept as they were last frame.
    expect(clusterShadowCasters(at(2.2), [0, 1])).toEqual([0, 1]);
    expect(clusterShadowCasters(at(2.2), [0, 0])).toEqual([0, 0]);
    expect(clusterShadowCasters(at(2.2))).toEqual([0, 1]);
  });

  it('gives two characters apart a light camera each in one map, one when they come together', () => {
    const renderer = stubRenderer();
    const shadows = createSplatShadows(renderer, new Object3D(), { quality: 'soft' });
    const a = rig();
    const b = rig();
    b.holder.position.x = 6;
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    shadows.addCharacter({}, { rig: a.rig, holder: a.holder, splat });
    shadows.addCharacter({}, { rig: b.rig, holder: b.holder });
    shadows.update(1 / 60);
    expect(shadows.info.tiles).toBe(2);
    // Two tiles in each of the two maps, and the receivers read two.
    expect(renderer.render).toHaveBeenCalledTimes(4);
    expect(receiverValue(splat, 'tileCount')).toBe(2);
    b.holder.position.x = 1;
    shadows.update(1 / 60);
    expect(shadows.info.tiles).toBe(1);
    expect(receiverValue(splat, 'tileCount')).toBe(1);
    shadows.dispose();
  });
});

describe('biases', () => {
  // One character at the origin, radius 1: the light camera's depth range is 40 + 1 + 2 - 0.1 m.
  const span = 42.9;

  it('defaults to 12 cm for the characters and 3 cm for the place', () => {
    const shadows = createSplatShadows(stubRenderer(), new Object3D(), { quality: 'soft' });
    const { rig: body, holder } = rig();
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    const place = room();
    shadows.addCharacter({}, { rig: body, holder, splat });
    shadows.addPlace(place);
    shadows.update(1 / 60);
    expect(receiverValue(splat, 'bias')).toBeCloseTo(0.12 / span, 9);
    expect(receiverValue(place, 'bias')).toBeCloseTo(0.03 / span, 9);
    shadows.dispose();
  });

  it('takes both in metres from the options', () => {
    const shadows = createSplatShadows(stubRenderer(), new Object3D(), {
      quality: 'soft',
      characterBias: 0.05,
      placeBias: 0.01,
    });
    const { rig: body, holder } = rig();
    const splat = new AnimatedGaussianSplat({ capacity: 4 });
    const place = room();
    shadows.addCharacter({}, { rig: body, holder, splat });
    shadows.addPlace(place);
    shadows.update(1 / 60);
    expect(receiverValue(splat, 'bias')).toBeCloseTo(0.05 / span, 9);
    expect(receiverValue(place, 'bias')).toBeCloseTo(0.01 / span, 9);
    shadows.dispose();
  });

  it('refuses a negative or non-finite bias', () => {
    expect(() => createSplatShadows(stubRenderer(), new Object3D(), { characterBias: -1 })).toThrow(
      RangeError,
    );
    expect(() =>
      createSplatShadows(stubRenderer(), new Object3D(), { placeBias: Number.NaN }),
    ).toThrow(RangeError);
  });
});
