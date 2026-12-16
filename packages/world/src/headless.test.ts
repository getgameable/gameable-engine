import { expect, it } from 'vitest';
import { readHeadlessWorld } from './headless.js';
import { boxWorldGlb } from './testing/boxWorld.js';

const record = {
  version: 1,
  id: 'tiny',
  kind: 'object',
  place: {
    collision: { shape: 'mesh', file: 'floor.glb' },
    fileTransform: { scale: 2, flipY: true, floorOffset: 2 },
  },
};
/**
 * Byte reader used by pure-format tests.
 *
 * @param doc World record.
 * @param bytes Collision bytes.
 * @returns A promise-based reader.
 */
function reader(doc: object, bytes: ArrayBuffer) {
  return (url: string): Promise<ArrayBuffer> =>
    Promise.resolve(
      url.endsWith('world.json') ? new TextEncoder().encode(JSON.stringify(doc)).buffer : bytes,
    );
}
it('uses the world file transform for every GLB point', async () => {
  const world = await readHeadlessWorld({
    dir: '/worlds/tiny/',
    readFile: reader(record, boxWorldGlb()),
  });
  const points = world.meshes.flatMap((mesh) => Array.from(mesh.positions));
  const ys = points.filter((_, i) => i % 3 === 1);
  expect(Math.min(...ys)).toBe(0);
  expect(Math.max(...ys)).toBe(2);
});
it('loads tile files instead of the single mesh', async () => {
  const urls: string[] = [];
  const doc = {
    ...record,
    place: {
      ...record.place,
      collision: {
        shape: 'mesh',
        file: 'unused.glb',
        tiles: { files: [{ file: 'tile.glb', min: [-5, 0, -5], max: [5, 1, 5], triangles: 12 }] },
      },
    },
  };
  const world = await readHeadlessWorld({
    dir: '/tiny/world.json',
    readFile: (url) => {
      urls.push(url);
      return Promise.resolve(
        url.endsWith('world.json')
          ? new TextEncoder().encode(JSON.stringify(doc)).buffer
          : boxWorldGlb(),
      );
    },
  });
  expect(world.meshes.length).toBeGreaterThan(0);
  expect(urls).toEqual(['/tiny/world.json', '/tiny/tile.glb']);
});
it('reads heightfields in world metres and refuses unsupported collision files', async () => {
  const doc = {
    ...record,
    place: {
      ...record.place,
      collision: {
        shape: 'heightfield',
        file: 'heights.bin',
        columns: 2,
        rows: 2,
        origin: [-1, 3, -1],
      },
    },
  };
  const world = await readHeadlessWorld({
    dir: '/tiny/',
    readFile: reader(doc, new Float32Array([0, 0, 0, 0]).buffer),
  });
  expect(world.meshes[0]?.positions[1]).toBe(3);
  await expect(
    readHeadlessWorld({
      dir: '/tiny/',
      readFile: reader(record, new ArrayBuffer(32)),
    }),
  ).rejects.toThrow('headless collision cannot load');
});
