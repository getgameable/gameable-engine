/**
 * A world made of several places: what the reader takes from its record, and where each layer's
 * file stands. Pure: the drawing itself is looked at in the world-walk example.
 */
import { describe, expect, it } from 'vitest';

import { worldAssets } from './assets';
import { readWorld, WorldFormatError } from './format';
import { worldListOf } from './list';
import { layerMatrixOf, placeTransformOf } from './place';
import { plainWorldOf } from './plain';

/** A joined world: a backdrop and two places in one frame, a lap, one loose thing. */
function estate(): Record<string, unknown> {
  return {
    version: 1,
    id: 'estate-forecourt',
    name: 'Estate forecourt',
    about: 'Two places joined.',
    kind: 'open',
    frame: { name: 'roadkill-estate', about: 'The racing game map.' },
    place: {
      forms: {},
      use: null,
      fileTransform: { scale: 1, flipY: false, floorOffset: 0 },
      collision: { shape: 'mesh', file: 'place/collision.glb', nodes: ['ground', 'beyond'] },
      ground: { file: 'place/heights.bin', columns: 4, rows: 4, cell: 0.25, origin: [0, 0, 0] },
      panorama: 'place/panorama.webp',
      spawn: { position: [56.9, 0.562, 85.2], facing: 10 },
      eyeHeight: 1.6,
      bounds: { min: [42, 0, 61], max: [88, 33, 110] },
      walk: { shape: 'radius', centre: [65, 0, 86], radius: 93, fadeFrom: 88 },
    },
    backdrop: {
      forms: {
        splat: {
          file: 'backdrop/backdrop.spz',
          points: 1769760,
          bytes: 28617751,
          lite: 'backdrop/backdrop.lite.spz',
          litePoints: 204785,
          liteBytes: 3308312,
        },
      },
      use: 'splat',
      fileTransform: {
        scale: 2.44,
        flipY: true,
        floorOffset: 1.35,
        position: [56.9, 0.585, 85.2],
        yaw: -170,
      },
      bounds: { min: [-50, 0, 8], max: [180, 132, 222] },
    },
    places: [
      {
        id: 'house-front',
        name: 'House Front',
        forms: {
          splat: {
            file: 'places/house-front/place.spz',
            points: 2496355,
            bytes: 37463690,
            lite: 'places/house-front/place.lite.spz',
            litePoints: 288980,
            liteBytes: 4324347,
          },
        },
        use: 'splat',
        fileTransform: {
          scale: 2.44,
          flipY: true,
          floorOffset: 1.35,
          position: [56.9, 0.585, 85.2],
          yaw: -170,
        },
        bounds: { min: [47, 0, 65], max: [76, 41, 105] },
        good: {
          shape: 'polygon',
          points: [
            [42, 61],
            [82, 61],
            [82, 110],
            [42, 110],
          ],
          more: [],
          falloff: 4,
        },
        collision: { in: 'place/collision.glb', node: 'place:house-front' },
        priority: 0,
        from: { world: '00-house-front' },
      },
      {
        id: 'fountain-court',
        forms: { splat: { file: 'places/fountain-court/place.spz', points: 2318916 } },
        fileTransform: {
          scale: 1.58,
          flipY: true,
          floorOffset: 0.79,
          position: [70.6, 0.66, 94.8],
          yaw: 117.2207,
          rotation: [-0.0039174, 0.8536162, 0.0072098, 0.5208379],
        },
        good: {
          points: [
            [61, 87],
            [88, 87],
            [88, 109],
            [61, 109],
          ],
          more: [
            [
              [70, 95],
              [72, 95],
              [72, 97],
              [70, 97],
            ],
            'not a ring',
          ],
        },
        priority: 1,
      },
    ],
    seams: [{ between: ['house-front', 'fountain-court'] }],
    routes: [
      {
        id: 'lap',
        name: 'The lap',
        surface: 'gravel',
        every: 2,
        points: [[50, 0.5, 70, 6], [52, 0.5, 70, 6], [54, 0.5, 70], 'nonsense'],
      },
      { id: 'too-short', points: [[1, 2, 3, 4]] },
    ],
    things: [
      {
        id: 'urn',
        state: 'loose',
        of: 'house-front',
        placement: { position: [71, 1.5, 109] },
        size: [0.7, 1.2, 0.7],
        forms: { mesh: { file: 'things/urn/thing.glb' } },
      },
    ],
    sounds: { room: ['sounds/room-1.mp3'] },
  };
}

describe('a world made of several places', () => {
  it('reads its backdrop, its places and its routes', () => {
    const record = readWorld(estate());
    expect(record.places.map((place) => place.id)).toEqual(['house-front', 'fountain-court']);
    const [house, court] = record.places;
    expect(house.name).toBe('House Front');
    expect(house.forms.splat).toEqual({
      file: 'places/house-front/place.spz',
      points: 2496355,
      bytes: 37463690,
      lite: 'places/house-front/place.lite.spz',
      litePoints: 288980,
      liteBytes: 4324347,
    });
    expect(house.fileTransform).toEqual({
      scale: 2.44,
      flipY: true,
      floorOffset: 1.35,
      position: [56.9, 0.585, 85.2],
      yaw: -170,
      rotation: null,
    });
    expect(house.bounds).toEqual({ min: [47, 0, 65], max: [76, 41, 105] });
    expect(house.good).toHaveLength(1);
    expect(house.good[0]).toHaveLength(4);
    expect(house.priority).toBe(0);
    // Defaults: a name from the id, no lighter copy, no counts the record does not give.
    expect(court.name).toBe('fountain court');
    expect(court.forms.splat.lite).toBeNull();
    expect(court.forms.splat.litePoints).toBeNull();
    expect(court.forms.splat.bytes).toBeNull();
    expect(court.bounds).toBeNull();
    // The ground it is the one to show on: the first ring, then each further one that is a ring.
    expect(court.good).toHaveLength(2);
    expect(court.good[1][0]).toEqual([70, 95]);

    expect(record.backdrop?.forms.splat.points).toBe(1769760);
    expect(record.backdrop?.forms.splat.litePoints).toBe(204785);
    expect(record.backdrop?.fileTransform.yaw).toBe(-170);
    expect(record.backdrop?.bounds?.max).toEqual([180, 132, 222]);

    // A route keeps the points that are points; one with fewer than two is no route.
    expect(record.routes).toHaveLength(1);
    expect(record.routes[0]).toEqual({
      id: 'lap',
      name: 'The lap',
      surface: 'gravel',
      points: [
        [50, 0.5, 70, 6],
        [52, 0.5, 70, 6],
        [54, 0.5, 70, 0],
      ],
    });
  });

  it("takes a place with no points of its own: the world's facts, and no plain world", () => {
    const record = readWorld(estate());
    expect(record.kind).toBe('open');
    expect(record.place.use).toBeNull();
    expect(record.place.forms).toEqual({ splat: null, mesh: null });
    expect(record.place.collision).toEqual({ shape: 'mesh', file: 'place/collision.glb' });
    expect(record.place.panorama).toBe('place/panorama.webp');
    expect(record.place.spawn).toEqual({ position: [56.9, 0.562, 85.2], facing: 10 });
    // No colour of its own, so it is not the white world of a thing by itself.
    expect(record.place.background).toBeNull();
    expect(plainWorldOf(record)).toBeNull();
    // The things and the list are as in any world.
    expect(record.things[0].id).toBe('urn');
    expect(worldListOf(record, () => 0).spawn).toEqual({ x: 56.9, y: 0.562, z: 85.2, facing: 10 });
  });

  it('takes a whole turn over the heading, brought to length 1', () => {
    const court = readWorld(estate()).places[1];
    const turn = court.fileTransform.rotation;
    expect(turn).not.toBeNull();
    expect(Math.hypot(...(turn ?? [0, 0, 0, 0]))).toBeCloseTo(1, 12);
    expect(turn?.[1]).toBeCloseTo(0.8536162, 5);
    // The heading is still there beside it.
    expect(court.fileTransform.yaw).toBe(117.2207);
  });

  it('is still refused when it has nothing to draw at all', () => {
    const doc = estate();
    delete doc.places;
    delete doc.backdrop;
    expect(() => readWorld(doc)).toThrow(/neither points nor a mesh/);
  });

  it('refuses a place with no id, a shared id, or no file', () => {
    const noId = estate();
    (noId.places as { id?: string }[])[0].id = 'House Front';
    expect(() => readWorld(noId)).toThrow(WorldFormatError);
    const twice = estate();
    (twice.places as { id?: string }[])[1].id = 'house-front';
    expect(() => readWorld(twice)).toThrow(/both called "house-front"/);
    const noFile = estate();
    (noFile.places as { forms?: unknown }[])[0].forms = {};
    expect(() => readWorld(noFile)).toThrow(/names no file of points/);
    const outside = estate();
    (outside.backdrop as { forms: { splat: { file: string } } }).forms.splat.file = '../x.spz';
    expect(() => readWorld(outside)).toThrow(/not inside the world's folder/);
  });

  it('leaves a world of one place as it was: no places, no backdrop, no routes', () => {
    const record = readWorld({
      version: 1,
      id: 'attic',
      place: { forms: { splat: { file: 'place/place.spz' } } },
    });
    expect(record.places).toEqual([]);
    expect(record.backdrop).toBeNull();
    expect(record.routes).toEqual([]);
    expect(record.place.use).toBe('splat');
  });

  it('names the new files as assets', () => {
    const ids = worldAssets(readWorld(estate())).map((entry) => entry.id);
    expect(ids).toContain('estate-forecourt.backdrop.splat');
    expect(ids).toContain('estate-forecourt.backdrop.splat-lite');
    expect(ids).toContain('estate-forecourt.places.house-front.splat');
    expect(ids).toContain('estate-forecourt.places.house-front.splat-lite');
    expect(ids).toContain('estate-forecourt.places.fountain-court.splat');
    expect(ids).not.toContain('estate-forecourt.places.fountain-court.splat-lite');
    expect(ids).toContain('estate-forecourt.place.collision');
    // No place file of its own.
    expect(ids).not.toContain('estate-forecourt.place.splat');
    expect(new Set(ids).size).toBe(ids.length);
  });
});

/**
 * The record's own rule, written out: p = position + Q * ((0, floorOffset, 0) + F(scale * p)).
 *
 * @param t The layer's transform.
 * @param p A point of the file.
 * @returns The point in the world.
 */
function byTheRule(
  t: {
    scale: number;
    flipY: boolean;
    floorOffset: number;
    position: readonly number[];
    yaw: number;
    rotation?: readonly number[] | null;
  },
  p: readonly [number, number, number],
): [number, number, number] {
  const sign = t.flipY ? -1 : 1;
  const x = p[0] * t.scale;
  const y = p[1] * t.scale * sign + t.floorOffset;
  const z = p[2] * t.scale * sign;
  if (t.rotation) {
    // v' = v + 2 w (q x v) + 2 q x (q x v)
    const [qx, qy, qz, qw] = t.rotation;
    const cx = qy * z - qz * y;
    const cy = qz * x - qx * z;
    const cz = qx * y - qy * x;
    return [
      t.position[0] + x + 2 * (qw * cx + qy * cz - qz * cy),
      t.position[1] + y + 2 * (qw * cy + qz * cx - qx * cz),
      t.position[2] + z + 2 * (qw * cz + qx * cy - qy * cx),
    ];
  }
  const r = (t.yaw * Math.PI) / 180;
  // A turn about y as three's rotation.y: (x, z) -> (x cos + z sin, -x sin + z cos).
  return [
    t.position[0] + x * Math.cos(r) + z * Math.sin(r),
    t.position[1] + y,
    t.position[2] - x * Math.sin(r) + z * Math.cos(r),
  ];
}

/**
 * A point through sixteen numbers, column by column.
 *
 * @param m The matrix.
 * @param p The point.
 * @returns The point moved.
 */
function through(m: readonly number[], p: readonly [number, number, number]): number[] {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

describe("a layer's transform", () => {
  const points: [number, number, number][] = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [-3.2, 0.7, 12.5],
  ];

  it("is the place's own, exactly, with no turn and no move", () => {
    const t = { scale: 1.0856, flipY: true, floorOffset: 0.6354 };
    expect(placeTransformOf(t)).toEqual({
      position: [0, 0.6354, 0],
      quaternion: [1, 0, 0, 0],
      scale: 1.0856,
    });
    expect(placeTransformOf({ ...t, position: [0, 0, 0], yaw: 0, rotation: null })).toEqual(
      placeTransformOf(t),
    );
    expect(placeTransformOf({ scale: 2, flipY: false, floorOffset: 0 }).quaternion).toEqual([
      0, 0, 0, 1,
    ]);
  });

  it('turns about up by the heading and moves, as the record says', () => {
    for (const flipY of [true, false]) {
      for (const yaw of [-170, 117.2207, 90, 10]) {
        const t = {
          scale: 2.4435692,
          flipY,
          floorOffset: 1.35115,
          position: [56.9, 0.585, 85.2] as const,
          yaw,
          rotation: null,
        };
        const m = layerMatrixOf(t);
        for (const p of points) {
          const want = byTheRule(t, p);
          const got = through(m, p);
          for (let axis = 0; axis < 3; axis += 1) expect(got[axis]).toBeCloseTo(want[axis], 9);
        }
      }
    }
    // The heading's own sense: a quarter turn takes the file's +z to the world's +x.
    const quarter = layerMatrixOf({ scale: 1, flipY: false, floorOffset: 0, yaw: 90 });
    const moved = through(quarter, [0, 0, 1]);
    expect(moved[0]).toBeCloseTo(1, 12);
    expect(moved[2]).toBeCloseTo(0, 12);
  });

  it('takes the whole turn when there is one, and lifts along its own up', () => {
    const lean = 0.0164; // about a degree
    const t = {
      scale: 1.5841142,
      flipY: true,
      floorOffset: 0.79427,
      position: [70.6093, 0.6633, 94.8148] as const,
      yaw: 117.2207,
      // A lean about x, then nothing else: the heading is ignored for the turn.
      rotation: [Math.sin(lean / 2), 0, 0, Math.cos(lean / 2)] as const,
    };
    const m = layerMatrixOf(t);
    for (const p of points) {
      const want = byTheRule(t, p);
      const got = through(m, p);
      for (let axis = 0; axis < 3; axis += 1) expect(got[axis]).toBeCloseTo(want[axis], 9);
    }
    // The file's origin is lifted along the leaning up, not straight up.
    const origin = through(m, [0, 0, 0]);
    expect(origin[1] - t.position[1]).toBeCloseTo(t.floorOffset * Math.cos(lean), 9);
    expect(origin[2] - t.position[2]).toBeCloseTo(t.floorOffset * Math.sin(lean), 9);
    // The same turn the maker writes: a heading alone, as a whole turn, is the heading.
    const half = (117.2207 * Math.PI) / 360;
    const asWhole = layerMatrixOf({ ...t, rotation: [0, Math.sin(half), 0, Math.cos(half)] });
    const asYaw = layerMatrixOf({ ...t, rotation: null });
    asWhole.forEach((value, i) => {
      expect(value).toBeCloseTo(asYaw[i], 9);
    });
  });

  it('keeps sizes: one scale on every axis, no mirror', () => {
    const m = layerMatrixOf({
      scale: 2.5,
      flipY: true,
      floorOffset: 1,
      position: [5, 6, 7],
      yaw: 33,
    });
    // Each column is 2.5 long, the three at right angles, right-handed.
    const col = (c: number): number[] => [m[c * 4], m[c * 4 + 1], m[c * 4 + 2]];
    for (let c = 0; c < 3; c += 1) expect(Math.hypot(...col(c))).toBeCloseTo(2.5, 12);
    const [a, b, c] = [col(0), col(1), col(2)];
    expect(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]).toBeCloseTo(0, 12);
    const det =
      a[0] * (b[1] * c[2] - b[2] * c[1]) -
      a[1] * (b[0] * c[2] - b[2] * c[0]) +
      a[2] * (b[0] * c[1] - b[1] * c[0]);
    expect(det).toBeCloseTo(2.5 ** 3, 9);
  });
});
