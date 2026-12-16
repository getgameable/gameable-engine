import { describe, expect, it } from 'vitest';

import { createRiderBodies, createRiderDoor, riderPlanOf, somaRestJoints } from './index';

/**
 * A skeleton as an exported character's `skeleton.json` states it: the joints a body needs, a 1.75 m figure
 * standing on the floor, arms out along x (the plan reads places; the turns are rest).
 *
 * @returns The parsed file's shape.
 */
function skeleton(): unknown {
  const at = (name: string, x: number, y: number, z: number): object => ({
    name,
    parent: 0,
    local_position: [x, y, z],
    local_rotation_xyzw: [0, 0, 0, 1],
    rest_world_position: [x, y, z],
    rest_world_rotation_xyzw: [0, 0, 0, 1],
  });
  const side = (s: 1 | -1, name: string): object[] => [
    at(`${name}Arm`, s * 0.18, 1.45, 0),
    at(`${name}ForeArm`, s * 0.45, 1.45, 0),
    at(`${name}Hand`, s * 0.72, 1.45, 0),
    at(`${name}HandMiddle1`, s * 0.8, 1.45, 0),
    at(`${name}Leg`, s * 0.1, 0.92, 0),
    at(`${name}Shin`, s * 0.1, 0.5, 0),
    at(`${name}Foot`, s * 0.1, 0.08, 0.02),
    at(`${name}ToeBase`, s * 0.1, 0.02, 0.14),
  ];
  return {
    format: 'aosrig-v2',
    floor_y: 0,
    joints: [
      { ...at('Root', 0, 0, 0), parent: -1 },
      at('Hips', 0, 0.95, 0),
      at('Spine1', 0, 1.05, 0),
      at('Spine2', 0, 1.18, 0),
      at('Chest', 0, 1.3, 0),
      at('Neck1', 0, 1.5, 0),
      at('Head', 0, 1.6, 0),
      at('HeadEnd', 0, 1.75, 0),
      ...side(1, 'Left'),
      ...side(-1, 'Right'),
    ],
  };
}

describe('the riders on the authority', () => {
  it("reads an exported skeleton's rest joints and builds the page's plan from them", () => {
    const { joints, floorY } = somaRestJoints(skeleton());
    expect(floorY).toBe(0);
    expect(joints.get('Hips')?.position.y).toBe(0.95);
    const plan = riderPlanOf(skeleton());
    expect(plan).not.toBeNull();
    if (plan === null) return;
    expect(plan.parts.length).toBeGreaterThan(10);
    expect(plan.parts[0]?.region).toBe('hips');
    expect(plan.floorY).toBe(0);
    // Drawn larger: the parts' places scale with it.
    const bigger = riderPlanOf(skeleton(), 1.2);
    expect(bigger?.parts[0]?.restPosition[1]).toBeCloseTo(0.95 * 1.2, 5);
    expect(() => somaRestJoints({ format: 'aosrig-v1' })).toThrow('aosrig-v2');
  });

  it("throws a rider off at its machine's motion, says fell once it rests, takes a blow, and brings it up where it lies", async () => {
    const { loadJolt, physics } = await import('@gameable/physics-jolt');
    const { createHeadlessEngine } = await import('@gameable/core/headless');
    const engine = await createHeadlessEngine({ modules: [physics({ gravity: [0, -9.81, 0] })] });
    const world = engine.modules.get('physics');
    await loadJolt();
    // The ground: a wide slab whose top is at y 0, on the page's static layer.
    world.addBody({
      id: 1,
      shape: 'box',
      dims: [60, 0.5, 60],
      position: [0, -0.5, 0],
      rotation: [0, 0, 0, 1],
      mass: 0,
      kind: 'static',
      layer: 1 << 1,
      mask: 0xffff,
      friction: 0.8,
      restitution: 0,
    });
    const plan = riderPlanOf(skeleton());
    expect(plan).not.toBeNull();
    if (plan === null) return;
    const bodies = createRiderBodies({ physics: world });
    const fell: number[] = [];
    // Thrown from the seat of a machine going 8 m/s along +x, turning a little.
    expect(
      bodies.eject(7, { position: [0, 0.01, 0], rotation: [0, 0, 0, 1] }, plan, {
        linear: [8, 1, 0],
        angular: [0, 0.5, 0],
        centre: [0, 0.5, 0],
      }),
    ).toBe(true);
    expect(
      bodies.eject(7, { position: [0, 0, 0], rotation: [0, 0, 0, 1] }, plan, { linear: [0, 0, 0] }),
    ).toBe(false);
    expect(bodies.has(7)).toBe(true);
    const hips = (): [number, number, number] => {
      const p = bodies.poses(7);
      return p === null ? [NaN, NaN, NaN] : [p[0], p[1], p[2]];
    };
    engine.step(0);
    let at1s: [number, number, number] = [0, 0, 0];
    for (let i = 1; i <= 240; i += 1) {
      engine.step(i * (1000 / 60));
      bodies.step((entity) => fell.push(entity));
      if (i === 60) at1s = hips();
    }
    // A second in it is well along and still up off the floor; by four seconds it lies, said once.
    expect(at1s[0]).toBeGreaterThan(3);
    const rest = hips();
    expect(rest[0]).toBeGreaterThan(at1s[0] - 0.5);
    expect(rest[1]).toBeLessThan(0.6);
    expect(rest[1]).toBeGreaterThan(-0.2);
    expect(fell).toEqual([7]);
    // Its entity on its hips.
    const written: number[][] = [];
    bodies.thrown((entity, x, y, z) => written.push([entity, x, y, z]));
    expect(written).toHaveLength(1);
    expect(written[0]?.slice(1)).toEqual([rest[0], rest[1], rest[2]]);
    // A blow where it lies pushes it on; a blow far from it meets nothing.
    expect(bodies.hit(7, [rest[0] + 30, rest[1], rest[2]], [1, 0, 0], 300)).toBe(false);
    expect(bodies.hit(7, rest, [1, 0, 0], 300)).toBe(true);
    for (let i = 241; i <= 300; i += 1) {
      engine.step(i * (1000 / 60));
      bodies.step((entity) => fell.push(entity));
    }
    expect(hips()[0]).toBeGreaterThan(rest[0] + 0.2);
    expect(fell).toEqual([7]);
    // Brought up: it stands under its hips, on the floor; the body is gone.
    const stands = bodies.recover(7);
    expect(stands).not.toBeNull();
    expect(stands?.position[1] ?? 1).toBeLessThan(0.25);
    expect(bodies.has(7)).toBe(false);
    expect(bodies.recover(7)).toBeNull();
    const rows = new Float32Array(64 * 15);
    expect(world.readBodies(rows)).toBe(0);
    bodies.dispose();
    await engine.dispose();
  }, 20_000);

  it('the door takes a rider off its seat where the seat has it, on its own plan', () => {
    const asked: string[] = [];
    const plan = riderPlanOf(skeleton());
    const door = createRiderDoor({
      bodies: {
        eject: (entity, frame, _plan, motion) => {
          asked.push(
            `eject ${String(entity)} at ${frame.position.join(',')} turn ${frame.rotation.join(',')} v ${motion.linear.join(',')} centre ${motion.centre?.join(',') ?? 'hips'}`,
          );
          return true;
        },
        hit: () => true,
        recover: () => ({ position: [1, 0, 1], rotation: [0, 0, 0, 1] }),
        has: () => true,
        step: (say) => {
          say(3);
        },
        thrown: (write) => {
          write(3, 1, 2, 3, 0, 0, 0, 1);
        },
        poses: () => null,
        dispose: () => undefined,
      },
      seats: {
        seatOf: (entity) => (entity === 3 ? 2 : -1),
        seatFrame: (_entity, out) => {
          out.set([5, 0.02, 6, 0, 0.7071068, 0, 0.7071068]);
          return true;
        },
        ride: (thing, entity) => {
          asked.push(`ride ${String(thing)} ${String(entity)}`);
          return true;
        },
      },
      planOf: () => plan,
    });
    expect(door.eject(9, [1, 0, 0], [0, 0, 0], null, undefined)).toBe(false);
    expect(door.eject(3, [12, 0, 0], [0, 1, 0], [5, 0.5, 6], 7)).toBe(true);
    // (the frame comes through a Float32Array: its turn to that precision)
    const half = String(Math.fround(0.7071068));
    expect(asked).toEqual([
      'ride 2 0',
      `eject 3 at 5,${String(Math.fround(0.02))},6 turn 0,${half},0,${half} v 12,0,0 centre 5,0.5,6`,
    ]);
    const said: string[] = [];
    const written: number[] = [];
    door.thrown(
      (entity, x) => {
        written.push(entity, x);
      },
      (entity, name) => {
        said.push(`${String(entity)} ${name}`);
      },
    );
    expect(written).toEqual([3, 1]);
    expect(said).toEqual(['3 fell']);
    expect(door.recover(3)?.position).toEqual([1, 0, 1]);
  });
});
