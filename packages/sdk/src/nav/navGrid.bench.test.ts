import { expect, it } from 'vitest';
import { createNavGrid } from './navGrid';

it('benchmarks a 100x100 grid with 40 obstacles over 20 calls', () => {
  const grid = createNavGrid({ min: [0, 0], max: [50, 50], cellSize: 0.5 });
  grid.buildFlat();
  for (let k = 0; k < 40; k += 1)
    grid.addObstacle(5 + (k % 8) * 5, 5 + Math.floor(k / 8) * 9, 1, 1);
  const field = grid.createFlowField();
  const out = new Float32Array(256 * 3);
  // Warm the interpreter/JIT without including construction in the timings.
  for (let k = 0; k < 20; k += 1) {
    field.setGoal(48, 48);
    grid.findPath(1, 1, 49, 49, out);
  }
  const start = performance.now();
  for (let k = 0; k < 20; k += 1) field.setGoal(48, 48);
  const setGoalMean = (performance.now() - start) / 20;
  const pathStart = performance.now();
  for (let k = 0; k < 20; k += 1) grid.findPath(1, 1, 49, 49, out);
  const findPathMean = (performance.now() - pathStart) / 20;
  console.log(`setGoal mean (20 calls): ${setGoalMean.toFixed(3)} ms`);
  console.log(`findPath mean (20 calls): ${findPathMean.toFixed(3)} ms`);
  expect(setGoalMean).toBeLessThan(30);
  expect(findPathMean).toBeLessThan(20);
});

it('benchmarks changing goals and endpoints without reusing the last result', () => {
  const grid = createNavGrid({ min: [0, 0], max: [50, 50], cellSize: 0.5 });
  grid.buildFlat();
  for (let k = 0; k < 40; k += 1)
    grid.addObstacle(5 + (k % 8) * 5, 5 + Math.floor(k / 8) * 9, 1, 1);
  const field = grid.createFlowField(),
    out = new Float32Array(256 * 3);
  for (let k = 0; k < 20; k += 1) {
    field.setGoal(48 - (k % 2) * 0.5, 48);
    grid.findPath(1 + (k % 2) * 0.5, 1, 49, 49, out);
  }
  let start = performance.now();
  for (let k = 0; k < 20; k += 1) field.setGoal(48 - (k % 2) * 0.5, 48);
  const setGoalMean = (performance.now() - start) / 20;
  start = performance.now();
  for (let k = 0; k < 20; k += 1) grid.findPath(1 + (k % 2) * 0.5, 1, 49, 49, out);
  const findPathMean = (performance.now() - start) / 20;
  console.log(`changing-goal mean (20 calls): ${setGoalMean.toFixed(3)} ms`);
  console.log(`changing-endpoint mean (20 calls): ${findPathMean.toFixed(3)} ms`);
  expect(setGoalMean).toBeLessThan(30);
  expect(findPathMean).toBeLessThan(20);
});
