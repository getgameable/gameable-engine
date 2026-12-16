import { describe, expect, it, vi } from 'vitest';

// Counts every load of three/webgpu and lets the real module through.
const threeLoads = vi.hoisted(() => ({ count: 0 }));
vi.mock('three/webgpu', async (importOriginal) => {
  threeLoads.count += 1;
  return importOriginal();
});

// The ragdoll does its sums on the package's own math (ragdollMath.ts), so a server that
// imports the package's root and builds, throws and reads a ragdoll loads no three.js. Unlike
// headless.test.ts this needs nothing from the core: it stands on this package alone.
describe('a ragdoll on a headless server', () => {
  it('imports the package root, builds a ragdoll, lets it fall and reads it, loading no three.js', async () => {
    const { createPhysicsWorld, loadJolt, segmentDistance, clampToRange } =
      await import('./index.js');
    expect(threeLoads.count).toBe(0);
    const world = createPhysicsWorld(await loadJolt(), { gravity: [0, -9.81, 0] });
    world.addBody({
      id: 1,
      shape: 'box',
      dims: [20, 0.5, 20],
      position: [0, -0.5, 0],
      rotation: [0, 0, 0, 1],
      mass: 0,
      kind: 'static',
      layer: 0b1,
      mask: 0xffff,
      friction: 0.8,
      restitution: 0,
    });
    const ragdoll = world.createRagdoll({
      layer: 0b10,
      mask: 0xffff,
      parts: [
        {
          name: 'hips',
          parent: -1,
          mass: 10,
          shape: {
            kind: 'box',
            centre: [0, 1, 0],
            half: [0.16, 0.1, 0.11],
            rotation: [0, 0, 0, 1],
            round: 0.03,
          },
          restPosition: [0, 1, 0],
          restRotation: [0, 0, 0, 1],
          limit: null,
        },
        {
          name: 'thigh',
          parent: 0,
          mass: 7,
          // Drawn top to bottom: its turn is the opposite-directions one.
          shape: { kind: 'capsule', a: [0.1, 0.94, 0], b: [0.1, 0.56, 0], radius: 0.07 },
          restPosition: [0.1, 0.96, 0],
          restRotation: [0, 0, 0, 1],
          limit: {
            twist: [0, -1, 0],
            plane: [1, 0, 0],
            centre: [0, 0, 0, 1],
            normalHalf: 0.5,
            planeHalf: 0.35,
            twistMin: -0.3,
            twistMax: 0.4,
            margin: 0.14,
            damp: 2,
            friction: 0.2,
            torque: 60,
          },
        },
      ],
    });
    const poses = new Float32Array([0, 1.5, 0, 0, 0, 0, 1, 0.1, 1.46, 0, 0, 0, 0, 1]);
    ragdoll.place(poses, new Float32Array([0.5, 0, 0, 1, 0, 2, 0.5, 0, 0, 1, 0, 2]));
    ragdoll.kinematic(0, false);
    ragdoll.kinematic(1, false);
    ragdoll.drive(1, [0.2, 0, 0, Math.sqrt(1 - 0.04)], 0.5);
    for (let i = 0; i < 120; i += 1) world.step(1 / 60);
    const pose = new Float32Array(7);
    const speed = new Float32Array(6);
    ragdoll.readPose(0, pose, 0);
    ragdoll.readVelocity(0, speed, 0);
    expect(pose[1]).toBeLessThan(1);
    expect(Number.isFinite(ragdoll.overshoot)).toBe(true);
    // The exported helpers take plain objects with x y z (w): no three.js needed for them either.
    const out = { x: 0, y: 0, z: 0, w: 1 };
    const into = {
      set(x: number, y: number, z: number, w: number): void {
        Object.assign(out, { x, y, z, w });
      },
    };
    const cone = {
      twist: [1, 0, 0],
      plane: [0, 1, 0],
      centre: [0, 0, 0, 1],
      normalHalf: 0.3,
      planeHalf: 0.3,
      twistMin: -0.2,
      twistMax: 0.2,
      margin: 0.1,
      damp: 1,
      friction: 0,
      torque: 1,
    } as const;
    expect(clampToRange({ x: 0, y: 0, z: 0.8, w: 0.6 }, cone, into)).toBe(true);
    expect(Math.hypot(out.x, out.y, out.z, out.w)).toBeCloseTo(1, 6);
    const at = (x: number, y: number): { x: number; y: number; z: number } => ({ x, y, z: 0 });
    expect(segmentDistance(at(0, 0), at(1, 0), at(0, 1), at(1, 1))).toBeCloseTo(1, 6);
    ragdoll.dispose();
    world.dispose();
    expect(threeLoads.count).toBe(0);
  }, 60_000);

  it('counts a three.js load when one happens (positive control for the zero above)', async () => {
    // Without this, a mock that never counts would make the zero meaningless. The package
    // loads three/webgpu in one place only: the physics module, with a dynamic import, when a
    // wireframe is asked for (it hands three's classes to debugDraw.ts, which names three for
    // its types alone). So the control loads three the way that one place does.
    vi.resetModules();
    await import('three/webgpu');
    expect(threeLoads.count).toBeGreaterThan(0);
  }, 60_000);
});
