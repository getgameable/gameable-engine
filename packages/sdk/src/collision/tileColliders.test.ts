import { describe, expect, it, vi } from 'vitest';
import { mergeTileColliders, spawnTileColliders, type CollisionCell } from './tileColliders';
import type { GameContext } from '../defineGame';

const full = Array.from({ length: 9 }, (_, i) => ({ x: i % 3, z: Math.floor(i / 3), height: 2 }));
describe('tile rectangle merge', () => {
  it('merges a full 3x3 into one box', () => {
    expect(mergeTileColliders(full)).toEqual([
      { center: { x: 1.5, y: 1, z: 1.5 }, halfExtents: [1.5, 1, 1.5] },
    ]);
  });
  it('merges an L into two boxes', () => {
    expect(mergeTileColliders(full.filter((c) => c.x === 0 || c.z === 0))).toHaveLength(2);
  });
  it('keeps checkerboard islands separate', () => {
    const cells = full.filter((c) => (c.x + c.z) % 2 === 0);
    expect(mergeTileColliders(cells)).toHaveLength(cells.length);
  });
  it('preserves occupied area and volume, without merging mixed heights', () => {
    const cells: CollisionCell[] = [...full, { x: 3, z: 0, height: 3 }, { x: -1, z: 0, height: 1 }];
    const boxes = mergeTileColliders(cells, 2);
    expect(boxes).toHaveLength(3);
    expect(boxes.reduce((a, b) => a + b.halfExtents[0] * b.halfExtents[2] * 4, 0)).toBe(
      cells.length * 4,
    );
    expect(
      boxes.reduce((a, b) => a + b.halfExtents[0] * b.halfExtents[1] * b.halfExtents[2] * 8, 0),
    ).toBe(cells.reduce((a, c) => a + c.height * 4, 0));
    expect(mergeTileColliders([...cells].reverse(), 2)).toEqual(boxes);
  });
  it('covers every occupied cell once without filling any holes', () => {
    for (let pattern = 0; pattern < 512; pattern++) {
      const cells = full.filter((_, i) => pattern & (1 << i));
      const boxes = mergeTileColliders(cells);
      for (const c of full) {
        const count = boxes.filter(
          (b) =>
            Math.abs(c.x + 0.5 - b.center.x) < b.halfExtents[0] &&
            Math.abs(c.z + 0.5 - b.center.z) < b.halfExtents[2],
        ).length;
        expect(count).toBe(cells.includes(c) ? 1 : 0);
      }
    }
  });
  it('collapses duplicates, accepts empty input, rejects bad grids', () => {
    expect(mergeTileColliders([full[0], full[0]])).toHaveLength(1);
    expect(mergeTileColliders([])).toEqual([]);
    expect(() => mergeTileColliders(full, 0)).toThrow('cellSize');
    expect(() => mergeTileColliders([{ x: 0.5, z: 0, height: 1 }])).toThrow('integer');
    expect(() => mergeTileColliders([full[0], { ...full[0], height: 3 }])).toThrow('Conflicting');
  });
  it('spawns fixed merged bodies with default or explicit profile', () => {
    const spawn = vi.fn<GameContext['spawn']>().mockReturnValue(7);
    expect(spawnTileColliders({ spawn }, full)).toEqual([7]);
    expect(spawn.mock.calls[0][0].body).toMatchObject({
      kind: 'fixed',
      shape: 'box',
      collision: 'BlockAll',
    });
    expect(spawn.mock.calls[0][1]).toEqual({ x: 1.5, y: 1, z: 1.5 });
    spawnTileColliders({ spawn }, full, { collision: 'InvisibleWall' });
    expect(spawn.mock.calls[1][0].body?.collision).toBe('InvisibleWall');
  });
});
