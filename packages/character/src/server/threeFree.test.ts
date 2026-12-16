import { describe, expect, it, vi } from 'vitest';

// Counts every load of three/webgpu and lets the real module through.
const threeLoads = vi.hoisted(() => ({ count: 0 }));
vi.mock('three/webgpu', async (importOriginal) => {
  threeLoads.count += 1;
  return importOriginal();
});

describe("the characters' server entry", () => {
  it('loads no three.js', async () => {
    const server = await import('./index');
    expect(typeof server.createRiderBodies).toBe('function');
    expect(typeof server.riderPlanOf).toBe('function');
    expect(typeof server.ragdollPlanOfJoints).toBe('function');
    expect(threeLoads.count).toBe(0);
  });
});
