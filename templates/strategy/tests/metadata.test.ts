import { expect, it } from 'vitest';
import level from '../src/level.json';
import assets from '../src/assets.json';

it('gives every floor and cover a resolvable visible mesh', () => {
  const ids = new Set(assets.assets.map((asset) => asset.id));
  const meshes = level.actors.filter((actor) => actor.class === 'MeshActor');
  expect(meshes).toHaveLength(3);
  for (const actor of meshes) expect(ids.has((actor.props as { asset: string }).asset)).toBe(true);
});
