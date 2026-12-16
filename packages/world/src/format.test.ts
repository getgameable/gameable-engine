import { describe, expect, it } from 'vitest';

import { worldAssetId, worldAssets } from './assets';
import { materialOf, readWorld, WorldFormatError } from './format';
import { turnOf, worldListOf, yawToQuaternion } from './list';
import { applyFileTransform, heightsToMesh, placeTransformOf } from './place';

/** A small world: a room of points, one loose trunk, one fixed wardrobe. */
function attic(): Record<string, unknown> {
  return {
    version: 1,
    id: 'forgotten-attic',
    name: 'Forgotten attic',
    about: 'A long attic.',
    kind: 'room',
    futureField: { anything: true },
    place: {
      forms: { splat: { file: 'place/place.spz', lite: 'place/place.lite.spz', points: 1920000 } },
      use: 'splat',
      fileTransform: { scale: 1.0856, flipY: true, floorOffset: 0.6354 },
      collision: { shape: 'mesh', file: 'place/collision.glb' },
      panorama: 'place/panorama.webp',
      spawn: { position: [0, 0, 0], facing: 180 },
      eyeHeight: 1.6,
      walk: { shape: 'inside-collision' },
      light: {
        sun: { direction: [0.1, -0.5, -0.86], colour: [1, 0.82, 0.62], strength: 2.4 },
        ambient: [
          [1, 2, 3, 4, 5, 6, 7, 8, 9],
          [11, 12, 13, 14, 15, 16, 17, 18, 19],
          [21, 22, 23, 24, 25, 26, 27, 28, 29],
        ],
      },
    },
    things: [
      {
        id: 'steamer-trunk',
        label: 'steamer trunk',
        kind: 'chest',
        about: 'Large travel trunk in dark worn leather.',
        state: 'loose',
        placement: { position: [-2, 0, -2.5], yaw: 90, scale: 1 },
        size: [1, 0.6, 0.5],
        rests: 'floor',
        forms: {
          mesh: {
            file: 'things/steamer-trunk/thing.glb',
            lite: 'things/steamer-trunk/thing.lite.glb',
          },
          splat: { file: 'things/steamer-trunk/thing.spz', points: 250000, light: 'place' },
        },
        use: 'mesh',
        body: { kind: 'dynamic', shape: 'hull', mass: 18, material: 'leather' },
        sounds: {
          impact: ['things/steamer-trunk/impact-1.mp3', 'things/steamer-trunk/impact-2.mp3'],
        },
        somethingNew: 7,
      },
      {
        id: 'wardrobe',
        label: 'wardrobe',
        kind: 'wardrobe',
        state: 'fixed',
        box: { min: [-3, 0, -4.4], max: [-2.4, 2.1, -2] },
        stand: { position: [-1.7, 0, -3.2], facing: 270 },
      },
    ],
    sounds: { room: ['sounds/room-1.mp3'] },
  };
}

describe('readWorld', () => {
  it('reads a record, fills the defaults and ignores what it does not know', () => {
    const record = readWorld(attic());
    expect(record.id).toBe('forgotten-attic');
    expect(record.place.use).toBe('splat');
    expect(record.place.fileTransform).toEqual({ scale: 1.0856, flipY: true, floorOffset: 0.6354 });
    expect(record.place.collision).toEqual({ shape: 'mesh', file: 'place/collision.glb' });
    expect(record.place.walk).toEqual({ shape: 'inside-collision' });
    expect(record.room).toEqual(['sounds/room-1.mp3']);

    const trunk = record.things[0];
    expect(trunk.body).toEqual({
      kind: 'dynamic',
      shape: 'hull',
      mass: 18,
      material: 'leather',
      hull: 'things/steamer-trunk/hull.glb',
      hulls: null,
    });
    expect(trunk.use).toBe('mesh');
    // No box in the record: the reader makes one from the placement and the size.
    expect(trunk.box).toEqual({ min: [-2.5, 0, -2.75], max: [-1.5, 0.6, -2.25] });
    expect(trunk.impact).toHaveLength(2);

    const wardrobe = record.things[1];
    // A fixed thing has no files and no body: it is in the place and its collision.
    expect(wardrobe.use).toBeNull();
    expect(wardrobe.body.kind).toBe('none');
    expect(wardrobe.placement.position).toEqual([-2.7, 0, -3.2]);
    expect(wardrobe.size[0]).toBeCloseTo(0.6);
    expect(wardrobe.size[1]).toBeCloseTo(2.1);
    expect(wardrobe.size[2]).toBeCloseTo(2.4);
    expect(wardrobe.stand).toEqual({ position: [-1.7, 0, -3.2], facing: 270 });
  });

  it('turns nine numbers per colour into nine terms of three', () => {
    const light = readWorld(attic()).place.light;
    expect(light?.sun?.strength).toBe(2.4);
    expect(light?.ambient?.slice(0, 6)).toEqual([1, 11, 21, 2, 12, 22]);
    // Nine lists of three are term by term already.
    const doc = attic();
    (doc.place as { light: { ambient: number[][] } }).light.ambient = Array.from(
      { length: 9 },
      (_, t) => [t, t + 0.1, t + 0.2],
    );
    expect(readWorld(doc).place.light?.ambient?.slice(0, 6)).toEqual([0, 0.1, 0.2, 1, 1.1, 1.2]);
  });

  it('refuses a newer format in plain words', () => {
    const doc = { ...attic(), version: 2 };
    expect(() => readWorld(doc)).toThrow(WorldFormatError);
    expect(() => readWorld(doc)).toThrow(/made for a newer engine \(format 2\)/);
    expect(() => readWorld({ ...attic(), version: undefined })).toThrow(
      /does not say which format/,
    );
    expect(() => readWorld(null)).toThrow(/not a world record/);
  });

  it('refuses a file outside the folder, a thing with no id and a place with nothing to draw', () => {
    const outside = attic();
    (outside.place as { panorama: string }).panorama = '../secrets.png';
    expect(() => readWorld(outside)).toThrow(/not inside the world's folder/);

    const address = attic();
    (address.place as { panorama: string }).panorama = 'https://example.com/a.png';
    expect(() => readWorld(address)).toThrow(/not inside the world's folder/);

    const nameless = attic();
    (nameless.things as { id?: string }[])[0].id = 'Steamer Trunk';
    expect(() => readWorld(nameless)).toThrow(/things\[0\]\.id/);

    const twice = attic();
    (twice.things as { id: string }[])[1].id = 'steamer-trunk';
    expect(() => readWorld(twice)).toThrow(/two things are both called/);

    const empty = attic();
    (empty.place as { forms: unknown }).forms = {};
    expect(() => readWorld(empty)).toThrow(/neither points nor a mesh/);
  });

  it('reads open ground: a height map and a walk limit with a soft edge', () => {
    const doc = attic();
    Object.assign(doc.place as object, {
      collision: {
        shape: 'heightfield',
        file: 'place/heights.bin',
        columns: 3,
        rows: 2,
        cell: 0.5,
        origin: [-1, 0, -1],
      },
      walk: { shape: 'radius', centre: [0, 0, 0], radius: 14, fadeFrom: 11 },
    });
    const place = readWorld({ ...doc, kind: 'open' }).place;
    expect(place.collision).toMatchObject({ shape: 'heightfield', columns: 3, rows: 2, cell: 0.5 });
    expect(place.walk).toEqual({ shape: 'radius', centre: [0, 0, 0], radius: 14, fadeFrom: 11 });
  });

  it('knows how a material slides and bounces', () => {
    expect(materialOf('glass')).toEqual({ friction: 0.3, restitution: 0.15 });
    expect(materialOf('unobtainium')).toEqual(materialOf('wood'));
  });
});

describe('worldListOf', () => {
  it('lists every thing where the package put it, loose or fixed', () => {
    const list = worldListOf(readWorld(attic()), (index) => (index === 0 ? 77 : 0));
    expect(list.spawn).toEqual({ x: 0, y: 0, z: 0, facing: 180 });
    expect(list.things.map((thing) => [thing.label, thing.state, thing.body])).toEqual([
      ['steamer trunk', 'loose', 77],
      ['wardrobe', 'fixed', 0],
    ]);
    // The trunk is turned a quarter: its box is its size turned, one metre along z now.
    const trunk = list.things[0];
    expect(trunk.max.z - trunk.min.z).toBeCloseTo(1, 5);
    expect(trunk.max.x - trunk.min.x).toBeCloseTo(0.5, 5);
    expect(trunk.min.y).toBeCloseTo(0, 5);
    expect(trunk.moved).toBe(false);
    // The list is plain data: it survives the trip to game code as JSON.
    expect(JSON.parse(JSON.stringify(list))).toEqual(list);
  });

  it('turns a yaw into a quaternion, and prefers a whole turn when given one', () => {
    const [x, y, z, w] = yawToQuaternion(90);
    expect([x, z]).toEqual([0, 0]);
    expect(y).toBeCloseTo(Math.SQRT1_2);
    expect(w).toBeCloseTo(Math.SQRT1_2);
    const record = readWorld(attic());
    const tipped = {
      ...record.things[0],
      placement: { ...record.things[0].placement, rotation: [2, 0, 0, 0] as const },
    };
    expect(turnOf(tipped)).toEqual([1, 0, 0, 0]);
  });
});

describe('the place', () => {
  it('stands a file whose y points down, scaled and lifted', () => {
    const t = { scale: 2, flipY: true, floorOffset: 0.5 };
    expect(placeTransformOf(t)).toEqual({
      position: [0, 0.5, 0],
      quaternion: [1, 0, 0, 0],
      scale: 2,
    });
    const points = new Float32Array([1, 1, 2]);
    applyFileTransform(t, points);
    expect([...points]).toEqual([2, -1.5, -4]);
    const upright = new Float32Array([1, 1, 2]);
    applyFileTransform({ scale: 1, flipY: false, floorOffset: 0 }, upright);
    expect([...upright]).toEqual([1, 1, 2]);
  });

  it('makes triangles that face up from a height map', () => {
    const mesh = heightsToMesh(new Float32Array([0, 0, 0, 1, 1, 1]), {
      shape: 'heightfield',
      file: 'place/heights.bin',
      columns: 3,
      rows: 2,
      cell: 0.5,
      origin: [-1, 2, -1],
    });
    expect(mesh.positions).toHaveLength(18);
    expect(mesh.indices).toHaveLength(12);
    // The last sample: the third column of the second row.
    expect([...mesh.positions.slice(15)]).toEqual([0, 3, -0.5]);
    // The first triangle's normal points up.
    const [a, b, c] = [0, 1, 2].map((i) => {
      const at = mesh.indices[i] * 3;
      return [mesh.positions[at], mesh.positions[at + 1], mesh.positions[at + 2]];
    });
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    expect(u[2] * v[0] - u[0] * v[2]).toBeGreaterThan(0);
    expect(() =>
      heightsToMesh(new Float32Array(3), {
        shape: 'heightfield',
        file: 'h.bin',
        columns: 2,
        rows: 2,
        cell: 1,
        origin: [0, 0, 0],
      }),
    ).toThrow(/holds 3 heights/);
  });
});

describe('a thing as points', () => {
  it("reads how many points it has and that they carry the place's light", () => {
    const trunk = readWorld(attic()).things[0];
    expect(trunk.forms.splat).toEqual({
      file: 'things/steamer-trunk/thing.spz',
      lite: null,
      points: 250000,
      light: 'place',
      lightProbes: null,
    });
    // The record still says which form a game draws.
    expect(trunk.use).toBe('mesh');
  });

  it('draws the points when a thing has nothing else, and says nothing it was not told', () => {
    const doc = attic();
    (doc.things as { forms: unknown; use?: string }[])[0].forms = {
      splat: { file: 'things/steamer-trunk/thing.spz' },
    };
    const trunk = readWorld(doc).things[0];
    expect(trunk.use).toBe('splat');
    expect(trunk.forms.splat?.points).toBeNull();
    expect(trunk.forms.splat?.light).toBeNull();
  });
});

describe("a place's light probes", () => {
  /** The attic, its points naming a grid. */
  function probed(lightProbes: unknown): Record<string, unknown> {
    const doc = attic();
    const place = doc.place as { forms: { splat: Record<string, unknown> } };
    place.forms.splat.lightProbes = lightProbes;
    return doc;
  }

  it('reads the grid the points name, and none when they name none', () => {
    expect(readWorld(probed('place/place.probes.json')).place.forms.splat?.lightProbes).toBe(
      'place/place.probes.json',
    );
    expect(readWorld(attic()).place.forms.splat?.lightProbes).toBeNull();
  });

  it('refuses a grid outside the folder', () => {
    expect(() => readWorld(probed('../probes.json'))).toThrow(/place\.forms\.splat\.lightProbes/);
    expect(() => readWorld(probed('https://example.com/p.json'))).toThrow(
      /not inside the world's folder/,
    );
  });

  it("gives the place's full points and its lighter copy the one grid, and nothing else one", () => {
    const entries = worldAssets(readWorld(probed('place/place.probes.json')));
    const probesOf = (id: string) => entries.find((entry) => entry.id === id)?.lightProbes;
    expect(probesOf('forgotten-attic.place.splat')).toBe('place/place.probes.json');
    expect(probesOf('forgotten-attic.place.splat-lite')).toBe('place/place.probes.json');
    expect(entries.filter((entry) => entry.lightProbes !== undefined)).toHaveLength(2);
    // A world with no grid adds no field.
    expect(worldAssets(readWorld(attic())).some((entry) => 'lightProbes' in entry)).toBe(false);
  });
});

describe("a place's point shape", () => {
  /**
   * The attic, its points naming a shape.
   *
   * @param pointShape What the record's `pointShape` holds.
   * @returns The record.
   */
  function shaped(pointShape: unknown): Record<string, unknown> {
    const doc = attic();
    const place = doc.place as { forms: { splat: Record<string, unknown> } };
    place.forms.splat.pointShape = pointShape;
    return doc;
  }

  it('reads every shape the splat object draws, and adds no field when none is named', () => {
    for (const shape of ['engine', 'studio', 'full-opacity', 'trained', 'size-aware']) {
      expect(readWorld(shaped(shape)).place.forms.splat?.pointShape).toBe(shape);
    }
    expect('pointShape' in (readWorld(attic()).place.forms.splat ?? {})).toBe(false);
  });

  it('refuses a shape the splat object does not draw, saying where', () => {
    for (const bad of ['soft', 'Size-Aware', 3, null]) {
      expect(() => readWorld(shaped(bad))).toThrow(WorldFormatError);
      expect(() => readWorld(shaped(bad))).toThrow(
        /place\.forms\.splat\.pointShape: .* is not a point shape; expected one of engine, /,
      );
    }
  });
});

describe('worldAssets', () => {
  it('pins only the imported full place archive', () => {
    const sha256 = 'a'.repeat(64);
    const doc = attic();
    const place = doc.place as { forms: { splat: { file: string; sha256?: string } } };
    place.forms.splat.file = 'place/place.sog';
    place.forms.splat.sha256 = sha256;
    const entries = worldAssets(readWorld(doc));
    expect(entries.filter((entry) => entry.sha256 !== undefined)).toMatchObject([
      { id: 'forgotten-attic.place.splat', src: 'place/place.sog', sha256 },
    ]);
    place.forms.splat.sha256 = sha256.toUpperCase();
    expect(() => readWorld(doc)).toThrow(/place\.forms\.splat\.sha256/);
  });

  it('names every file a game might use by an id, never a path', () => {
    const entries = worldAssets(readWorld(attic()));
    expect(entries.map((entry) => entry.id)).toEqual([
      'forgotten-attic.place.splat',
      'forgotten-attic.place.splat-lite',
      'forgotten-attic.place.collision',
      'forgotten-attic.steamer-trunk.mesh',
      'forgotten-attic.steamer-trunk.mesh-lite',
      'forgotten-attic.steamer-trunk.splat',
      'forgotten-attic.steamer-trunk.hull',
      'forgotten-attic.steamer-trunk.impact-1',
      'forgotten-attic.steamer-trunk.impact-2',
      'forgotten-attic.sounds.room-1',
    ]);
    expect(entries[3]).toEqual({
      id: 'forgotten-attic.steamer-trunk.mesh',
      type: 'gltf',
      src: 'things/steamer-trunk/thing.glb',
      tags: ['world', 'world.forgotten-attic'],
    });
  });

  it('shortens an id that would run over the engine’s 64', () => {
    const long = worldAssetId(
      'a-world-with-a-long-name',
      'a-thing-with-a-very-long-name-indeed-yes',
      'mesh-lite',
      12,
    );
    expect(long).toBe('a-world-with-a-long-name.t12.mesh-lite');
    expect(worldAssetId('attic', 'trunk', 'mesh')).toBe('attic.trunk.mesh');
  });
});

describe('grounds and placements', () => {
  it('reads painted models with their shapes and footprints, and the placement lists, defaults filled', () => {
    const record = readWorld({
      version: 1,
      id: 'estate',
      kind: 'object',
      grounds: [
        {
          id: 'house',
          file: '/env/estate/house.glb',
          position: [100, -0.04, -74.75],
          textureCap: 1024,
          shadows: 'both',
          shape: {
            file: '/env/estate/house-shape.glb',
            ceiling: 12.5,
            cuts: [
              [1, 2, 3, 4, 5, 6],
              [1, 2],
            ],
          },
          footprint: [
            [6, -123, 215, -34],
            [1, 2, 3],
          ],
          skipThingsInside: true,
        },
        { file: 'ends.glb', blend: 'vertex-alpha' },
        { id: 'no-file' },
      ],
      placements: [
        { list: '/env/estate/placements.json', folder: '/env/estate/', textureCap: 1024, cell: 40 },
        { folder: 'x' },
      ],
    });
    expect(record.grounds).toHaveLength(2);
    expect(record.grounds[0]).toEqual({
      id: 'house',
      name: 'house',
      file: '/env/estate/house.glb',
      position: [100, -0.04, -74.75],
      textureCap: 1024,
      blend: 'none',
      shadows: 'both',
      shape: { file: '/env/estate/house-shape.glb', ceiling: 12.5, cuts: [[1, 2, 3, 4, 5, 6]] },
      footprint: [[6, -123, 215, -34]],
      skipThingsInside: true,
    });
    expect(record.grounds[1]).toMatchObject({
      id: 'ground-2',
      blend: 'vertex-alpha',
      shadows: 'take',
      shape: null,
      footprint: [],
      skipThingsInside: false,
      textureCap: null,
    });
    expect(record.placements).toEqual([
      {
        list: '/env/estate/placements.json',
        folder: '/env/estate/',
        textureCap: 1024,
        cell: 40,
        bodies: true,
      },
    ]);
  });

  it('gives a package without them empty lists', () => {
    const record = readWorld({ version: 1, id: 'plain', kind: 'object' });
    expect(record.grounds).toEqual([]);
    expect(record.placements).toEqual([]);
  });
});
