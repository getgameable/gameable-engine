import { describe, expect, it } from 'vitest';
import { act, createPuzzle, MAX_MOVES, nextLevel, solved, toggle, undo } from '../src/rules';

describe('cross rules', () => {
  it.each([
    [0, [0, 1, 3]],
    [1, [0, 1, 2, 4]],
    [4, [1, 3, 4, 5, 7]],
    [8, [5, 7, 8]],
  ])('toggles cell %i and only orthogonal neighbours', (index, expected) => {
    const cells = new Uint8Array(9);
    toggle(cells, 3, index);
    expect(Array.from(cells).flatMap((v, i) => (v ? [i] : []))).toEqual(expected);
    toggle(cells, 3, index);
    expect(Array.from(cells)).toEqual(Array(9).fill(0));
  });
  it('ignores invalid indices without changing moves or undo', () => {
    const s = createPuzzle(9),
      before = s.cells.slice();
    for (const index of [-1, 9, 1.5, NaN]) {
      expect(act(s, index)).toBe(false);
      toggle(s.cells, s.size, index);
    }
    expect(s.cells).toEqual(before);
    expect(s.moves).toBe(0);
    expect(undo(s)).toBe(false);
  });
  it('undo restores the complete initial board and count', () => {
    const s = createPuzzle(21),
      before = s.cells.slice();
    act(s, 0);
    act(s, 8);
    while (undo(s)) {
      /* drain history */
    }
    expect(s.cells).toEqual(before);
    expect(s.moves).toBe(0);
  });
  it('gates victory, next level and final completion', () => {
    const s = createPuzzle(12);
    expect(nextLevel(s)).toBe(false);
    for (let size = 3; size <= 6; size++) {
      s.cells.fill(0);
      toggle(s.cells, size, 0);
      expect(act(s, 0)).toBe(true);
      expect(solved(s)).toBe(true);
      expect(act(s, 1)).toBe(false);
      expect(undo(s)).toBe(true);
      expect(solved(s)).toBe(false);
      act(s, 0);
      expect(nextLevel(s)).toBe(size < 6);
      if (size < 6) {
        expect(s.size).toBe(size + 1);
        expect(s.moves).toBe(0);
        expect(undo(s)).toBe(false);
      }
    }
  });
  it('does not overflow bounded history', () => {
    const s = createPuzzle(2);
    s.moves = MAX_MOVES;
    const before = s.cells.slice();
    expect(act(s, 0)).toBe(false);
    expect(s.cells).toEqual(before);
  });
  it('generates deterministic, nonempty, solvable boards at every size', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = createPuzzle(seed),
        other = createPuzzle(seed);
      expect(s.cells).toEqual(other.cells);
      for (let size = 3; size <= 6; size++) {
        expect(solved(s)).toBe(false);
        // Gaussian elimination over GF(2): solve cross moves independently of generation.
        const n = size * size;
        const matrix = Array.from({ length: n }, (_, r) =>
          Array.from({ length: n + 1 }, (_, c) =>
            c === n
              ? s.cells[r]
              : r === c ||
                  (Math.floor(r / size) === Math.floor(c / size) && Math.abs(r - c) === 1) ||
                  Math.abs(r - c) === size
                ? 1
                : 0,
          ),
        );
        let pivot = 0;
        for (let c = 0; c < n; c++) {
          const found = matrix.findIndex((row, r) => r >= pivot && row[c] === 1);
          if (found < 0) continue;
          [matrix[pivot], matrix[found]] = [matrix[found], matrix[pivot]];
          for (let r = pivot + 1; r < n; r++)
            if (matrix[r][c]) for (let j = c; j <= n; j++) matrix[r][j] ^= matrix[pivot][j];
          pivot++;
        }
        expect(matrix.some((row) => row.slice(0, n).every((v) => v === 0) && row[n] === 1)).toBe(
          false,
        );
        s.cells.fill(0);
        nextLevel(s);
      }
    }
  });
});
