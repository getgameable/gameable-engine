import { readWorldList } from '@gameable/sdk';
import type { DirectionalLight } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { worldAssets } from './assets';
import { readWorld, WorldFormatError } from './format';
import { createWorldLights } from './light';
import { worldListOf } from './list';
import { createPlainWorld, plainSlab, plainWorldOf } from './plain';

/**
 * A world with no place, as the maker's `thing` command writes it: one motorbike in the white world.
 *
 * @returns The record, as parsed JSON.
 */
function bike(): Record<string, unknown> {
  return {
    version: 1,
    id: 'pink-menace',
    name: 'Armoured motorbike',
    about: 'A heavy armoured motorbike. Alone in a white world.',
    kind: 'object',
    place: {
      forms: {},
      use: null,
      background: [1, 1, 1],
      collision: { shape: 'plane', height: 0 },
      spawn: { position: [0, 0, 0], facing: 180 },
      eyeHeight: 1.6,
      bounds: { min: [-17, 0, -17], max: [17, 4, 17] },
      walk: { shape: 'radius', centre: [0, 0, 0], radius: 17, fadeFrom: 14 },
      light: {
        sun: { direction: [-0.35, -0.7, -0.62], colour: [1, 1, 1], strength: 0.9 },
        ambient: [[2.6587, 2.6587, 2.6587], ...Array.from({ length: 8 }, () => [0, 0, 0])],
      },
    },
    things: [
      {
        id: 'pink-menace',
        label: 'armoured motorbike',
        kind: 'vehicle',
        state: 'loose',
        placement: { position: [0, 0.01, -4.5], yaw: 0, rotation: [0, 0, 0, 1], scale: 1 },
        size: [0.99, 1.05, 2.5],
        box: { min: [-0.495, 0.01, -5.75], max: [0.495, 1.06, -3.25] },
        rests: 'floor',
        forms: {
          mesh: {
            file: 'things/pink-menace/thing.glb',
            lite: 'things/pink-menace/thing.lite.glb',
            triangles: 1889260,
            liteTriangles: 299997,
            textures: [
              [4096, 4096],
              [8192, 8192],
              [4096, 4096],
            ],
            liteTextures: [
              [1024, 1024],
              [1024, 1024],
              [1024, 1024],
            ],
          },
        },
        use: 'mesh',
        body: {
          kind: 'dynamic',
          shape: 'hull',
          hull: 'things/pink-menace/hull.glb',
          mass: 350,
          material: 'metal',
        },
        sounds: { impact: ['things/pink-menace/impact-1.mp3'] },
      },
    ],
    sounds: { room: [] },
  };
}

describe('a world with no place', () => {
  it('reads: nothing to draw for the place, a level floor, its colour, the thing as usual', () => {
    const record = readWorld(bike());
    expect(record.kind).toBe('object');
    expect(record.place.use).toBeNull();
    expect(record.place.forms).toEqual({ splat: null, mesh: null });
    expect(record.place.background).toEqual([1, 1, 1]);
    expect(record.place.collision).toEqual({ shape: 'plane', height: 0 });
    expect(record.place.panorama).toBeNull();
    expect(record.place.walk).toEqual({
      shape: 'radius',
      centre: [0, 0, 0],
      radius: 17,
      fadeFrom: 14,
    });
    const thing = record.things[0];
    // `vehicle` is a kind like any other: a thing's kind is the package's own word.
    expect(thing.kind).toBe('vehicle');
    expect(thing.use).toBe('mesh');
    expect(thing.body).toMatchObject({ kind: 'dynamic', shape: 'hull', mass: 350 });
  });

  it('reads how large the textures are and how many triangles each copy holds', () => {
    const mesh = readWorld(bike()).things[0].forms.mesh;
    expect(mesh).toMatchObject({
      triangles: 1889260,
      liteTriangles: 299997,
      textureSide: 8192,
      liteTextureSide: 1024,
    });
    // A package that does not say is read as before.
    const doc = bike();
    (doc.things as { forms: { mesh: Record<string, unknown> } }[])[0].forms.mesh = {
      file: 'things/pink-menace/thing.glb',
    };
    expect(readWorld(doc).things[0].forms.mesh).toMatchObject({
      triangles: null,
      liteTriangles: null,
      textureSide: null,
      liteTextureSide: null,
    });
  });

  it('is white on a level floor at 0 when the package says neither', () => {
    const doc = bike();
    const place = doc.place as Record<string, unknown>;
    delete place.background;
    delete place.collision;
    const record = readWorld(doc);
    expect(record.place.background).toEqual([1, 1, 1]);
    expect(record.place.collision).toEqual({ shape: 'plane', height: 0 });
  });

  it('keeps its own colour and floor height, the colour held between 0 and 1', () => {
    const doc = bike();
    const place = doc.place as Record<string, unknown>;
    place.background = [0.2, 1.4, -1];
    place.collision = { shape: 'plane', height: 0.25 };
    const record = readWorld(doc);
    expect(record.place.background).toEqual([0.2, 1, 0]);
    expect(record.place.collision).toEqual({ shape: 'plane', height: 0.25 });
  });

  it('still refuses a room or an open place with nothing to draw', () => {
    const doc = bike();
    doc.kind = 'room';
    expect(() => readWorld(doc)).toThrow(WorldFormatError);
    expect(() => readWorld(doc)).toThrow(/neither points nor a mesh/);
  });

  it('draws a place the package does give, even in a world called an object', () => {
    const doc = bike();
    (doc.place as Record<string, unknown>).forms = { mesh: { file: 'place/place.mesh.glb' } };
    const record = readWorld(doc);
    expect(record.place.use).toBe('mesh');
    expect(record.place.background).toBeNull();
    expect(plainWorldOf(record)).toBeNull();
  });

  it('names the thing’s files by id and none for the place', () => {
    const ids = worldAssets(readWorld(bike())).map((entry) => entry.id);
    expect(ids).toEqual([
      'pink-menace.pink-menace.mesh',
      'pink-menace.pink-menace.mesh-lite',
      'pink-menace.pink-menace.hull',
      'pink-menace.pink-menace.impact-1',
    ]);
  });

  it('tells game code it is an object, with its start and its walk limit', () => {
    const list = worldListOf(readWorld(bike()), (index) => 100 + index);
    expect(list.kind).toBe('object');
    expect(list.spawn).toEqual({ x: 0, y: 0, z: 0, facing: 180 });
    expect(list.walk).toMatchObject({ shape: 'radius', radius: 17, fadeFrom: 14 });
    expect(list.things[0]).toMatchObject({
      label: 'armoured motorbike',
      kind: 'vehicle',
      body: 100,
    });
    // The same list as the guest reads it from the `loaded` event.
    expect(readWorldList(JSON.stringify(list)).kind).toBe('object');
  });
});

describe('the plain world', () => {
  it('fades the floor and far things into its colour past the walk limit, round the thing', () => {
    const plain = plainWorldOf(readWorld(bike()));
    expect(plain).not.toBeNull();
    if (plain === null) return;
    expect(plain.colour).toEqual([1, 1, 1]);
    expect(plain.height).toBe(0);
    // No fog on a thing a walker can stand by: it starts where the walk limit ends.
    expect(plain.fogNear).toBe(17);
    expect(plain.fogFar).toBe(77);
    // The floor is whole near the eye, gone well before its own edge from anywhere inside the limit.
    expect(plain.floorFrom).toBeLessThan(plain.floorTo);
    expect(plain.floorRadius).toBeGreaterThanOrEqual(17 + plain.floorTo);
    // The sun's shadow covers the thing with room to be pushed.
    expect(plain.shadowCentre[0]).toBeCloseTo(0, 6);
    expect(plain.shadowCentre[1]).toBeCloseTo(0.535, 6);
    expect(plain.shadowCentre[2]).toBeCloseTo(-4.5, 6);
    expect(plain.shadowReach).toBeGreaterThan(Math.hypot(0.99, 1.05, 2.5) / 2 + 3.9);
  });

  it('stands on a solid slab set aside: its corner-to-corner lines far from the middle, 2 km of floor every way', () => {
    const { dims, position } = plainSlab(0.25);
    // Its top at the floor's height.
    expect(position[1] + dims[1]).toBeCloseTo(0.25, 9);
    // A wheel crossing one of a very wide box's corner-to-corner lines is now and then told
    // the ground is centimetres higher than it is: both lines pass a kilometre and more from
    // the world's middle, where things are put down and driven.
    const [cx, , cz] = position;
    expect(Math.abs(cx - cz) / Math.SQRT2).toBeGreaterThan(1000);
    expect(Math.abs(cx + cz) / Math.SQRT2).toBeGreaterThan(1000);
    // And it is still a floor without end for anything that drives.
    expect(cx - dims[0]).toBeLessThanOrEqual(-2000);
    expect(cx + dims[0]).toBeGreaterThanOrEqual(2000);
    expect(cz - dims[2]).toBeLessThanOrEqual(-2000);
    expect(cz + dims[2]).toBeGreaterThanOrEqual(2000);
  });

  it('never starts the fog nearer than 12 m, whatever the walk limit', () => {
    const doc = bike();
    (doc.place as Record<string, unknown>).walk = { shape: 'radius', centre: [2, 0, 3], radius: 5 };
    const plain = plainWorldOf(readWorld(doc));
    expect(plain?.fogNear).toBe(12);
    expect(plain?.centre).toEqual([2, 3]);
  });

  it('is nothing for a world that has a place', () => {
    const doc = bike();
    doc.kind = 'room';
    (doc.place as Record<string, unknown>).forms = { splat: { file: 'place/place.spz' } };
    expect(plainWorldOf(readWorld(doc))).toBeNull();
  });

  it('makes a floor at the height that takes shadows, and a fog of the colour', () => {
    const doc = bike();
    const place = doc.place as Record<string, unknown>;
    place.background = [0.5, 0.25, 1];
    place.collision = { shape: 'plane', height: 0.25 };
    const numbers = plainWorldOf(readWorld(doc));
    if (numbers === null) throw new Error('a world with no place has a plain world');
    const plain = createPlainWorld(numbers);
    expect(plain.floor.name).toBe('world-floor');
    expect(plain.floor.position.y).toBe(0.25);
    expect(plain.floor.receiveShadow).toBe(true);
    expect(plain.fog.near).toBe(numbers.fogNear);
    expect(plain.fog.far).toBe(numbers.fogFar);
    expect([plain.colour.r, plain.colour.g, plain.colour.b]).toEqual([0.5, 0.25, 1]);
    plain.dispose();
  });

  it('has the package’s sun cast the things’ shadows: aimed at them, from the same direction', () => {
    const record = readWorld(bike());
    const numbers = plainWorldOf(record);
    if (numbers === null || record.place.light === null) throw new Error('the bike has a light');
    const sun = createWorldLights(record.place.light).find(
      (light): light is DirectionalLight => (light as DirectionalLight).isDirectionalLight,
    );
    if (sun === undefined) throw new Error('the bike has a sun');
    const plain = createPlainWorld(numbers);
    plain.castFrom(sun, 2048);
    expect(sun.castShadow).toBe(true);
    expect(sun.shadow.mapSize.x).toBe(2048);
    expect(sun.target.position.toArray()).toEqual([...numbers.shadowCentre]);
    // Still shining along the package's direction.
    const along = sun.target.position.clone().sub(sun.position).normalize();
    const length = Math.hypot(-0.35, -0.7, -0.62);
    expect(along.x).toBeCloseTo(-0.35 / length, 5);
    expect(along.y).toBeCloseTo(-0.7 / length, 5);
    expect(along.z).toBeCloseTo(-0.62 / length, 5);
    // The whole reach round the things is inside the shadow's box.
    expect(sun.shadow.camera.right).toBe(numbers.shadowReach);
    expect(sun.shadow.camera.far).toBeGreaterThan(2 * numbers.shadowReach + 10);
    plain.dispose();
  });
});
