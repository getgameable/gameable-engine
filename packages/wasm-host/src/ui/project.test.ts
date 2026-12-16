import { describe, expect, it } from 'vitest';
import { projectToScreen } from './project';

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
describe('projectToScreen', () => {
  it('projects the center and flips y into CSS pixels', () => {
    const out = { x: -1, y: -1 };
    expect(projectToScreen(identity, 0, 0, 0, 800, 600, out)).toBe(true);
    expect(out).toEqual({ x: 400, y: 300 });
    projectToScreen(identity, -1, 1, 0, 800, 600, out);
    expect(out).toEqual({ x: 0, y: 0 });
  });
  it('uses column-major translation and divides by clip w', () => {
    const matrix = [2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 1, -1, 4, 5, 0, 0];
    const out = { x: 0, y: 0 };
    expect(projectToScreen(matrix, 1, 1, -4, 800, 600, out)).toBe(true);
    expect(out).toEqual({ x: 1000, y: -300 });
  });
  it('rejects zero and negative w without touching the output', () => {
    const matrix = [...identity];
    const out = { x: 12, y: 34 };
    for (const w of [0, -1]) {
      matrix[15] = w;
      expect(projectToScreen(matrix, 0, 0, 0, 800, 600, out)).toBe(false);
      expect(out).toEqual({ x: 12, y: 34 });
    }
  });
});
