import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { loadJolt, type JoltModule } from './jolt.js';
import {
  createPhysicsWorld,
  type PhysicsWorld,
  type BodyArgs,
  type ContactRecord,
} from './world.js';
let jolt: JoltModule;
let world: PhysicsWorld;
beforeAll(async () => {
  jolt = await loadJolt();
});
afterEach(() => {
  world.dispose();
  vi.restoreAllMocks();
});
function body(id: number, x: number, extra: Partial<BodyArgs> = {}): void {
  world.addBody({
    id,
    shape: 'box',
    dims: [0.5, 0.5, 0.5],
    position: [x, 0, 0],
    rotation: [0, 0, 0, 1],
    kind: 'static',
    mass: 1,
    layer: 1,
    mask: 0xffff,
    friction: 0,
    restitution: 0,
    ...extra,
  });
}
it('a query-only body is raycastable and does not push a dynamic body', () => {
  world = createPhysicsWorld(jolt, { gravity: [0, 0, 0] });
  body(1, 0, { flags: { queryOnly: true } });
  body(2, 0.6, { kind: 'dynamic' });
  expect(world.raycast([-3, 0, 0], [1, 0, 0], 6, 0xffff)?.body).toBe(1);
  for (let i = 0; i < 60; i++) world.step(1 / 60);
  const rows = new Float32Array(30);
  world.readBodies(rows);
  expect(rows[1]).toBeCloseTo(0.6, 3);
});
it('a physics-only body collides but all query paths miss it', () => {
  world = createPhysicsWorld(jolt, { gravity: [0, 0, 0] });
  body(1, 0, { flags: { physicsOnly: true } });
  body(2, 0.6, { kind: 'dynamic' });
  expect(world.raycast([-3, 0, 0], [1, 0, 0], 6, 0xffff)?.body).toBe(2);
  expect(world.overlapSphere([0, 0, 0], 0.2, 0xffff)).not.toContain(1);
  for (let i = 0; i < 60; i++) world.step(1 / 60);
  const rows = new Float32Array(30);
  world.readBodies(rows);
  expect(rows[1]).toBeGreaterThan(0.8);
});
it('a companion reports overlap edges with the main body identity and follows teleports', () => {
  world = createPhysicsWorld(jolt, { gravity: [0, 0, 0] });
  body(1, 0, { mask: 2, overlapMask: 4 });
  body(2, 0.6, { kind: 'dynamic', layer: 4 });
  world.step(1 / 60);
  const contacts: ContactRecord[] = [];
  world.drainContacts(contacts);
  expect(contacts.some((c) => c.overlap && c.phase === 'begin' && (c.a === 1 || c.b === 1))).toBe(
    true,
  );
  const overlaps = new Float64Array(5);
  expect(
    world.overlapShapeContactsInto(
      { kind: 'box', halfExtents: [1, 1, 1] },
      [0, 0, 0],
      [0, 0, 0, 1],
      1,
      overlaps,
      { ignoreSensors: true },
    ),
  ).toBe(1);
  expect(overlaps[0]).toBe(1);
  world.setTransform(1, [5, 0, 0], [0, 0, 0, 1], true);
  world.step(1 / 60);
  const n = world.drainContacts(contacts);
  expect(contacts.slice(0, n).some((c) => c.overlap && c.phase === 'end')).toBe(true);
  world.removeBody(1);
});
it('clamps NaN and huge dt and invalid substeps, warning once', () => {
  world = createPhysicsWorld(jolt);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  body(1, 0, { kind: 'dynamic' });
  world.step(NaN, NaN);
  world.step(100, 100);
  world.step(-1, 0);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn.mock.calls[0][0]).toContain('GAMEABLE_BAD_PHYSICS_DT: NaN');
  const rows = new Float32Array(15);
  world.readBodies(rows);
  expect(Array.from(rows).every(Number.isFinite)).toBe(true);
});
