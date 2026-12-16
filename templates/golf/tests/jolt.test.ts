import { expect, it } from 'vitest';
import { createPhysicsWorld, loadJolt } from 'gameable/physics';
import { actors, RigidBody } from 'gameable';
import { boot } from './harness';
import { joltDriver } from './physics';
import { golf, roster } from '../src/state';
import { buildCourse, placeBall } from '../src/course';
import { shoot } from '../src/shots';

it('replays actual Jolt contact with a moving crossing at a fixed step', async () => {
  const jolt = await loadJolt();
  function trace() {
    const world = createPhysicsWorld(jolt, { maxBodies: 256 });
    const driver = joltDriver(world);
    try {
      const t = boot(true, driver);
      let blocker = 0,
        ball = 0;
      t.run((ctx) => {
        golf.hole = 3;
        buildCourse(ctx);
        const obstacle = actors.named('crossing')!;
        blocker = RigidBody.handle[obstacle.entity];
        ball = RigidBody.handle[roster[0].ball!.entity];
        placeBall(0, obstacle.position.x, 3.43, -1.5);
        shoot(ctx, 0, 0.6);
      });
      t.step(30);
      const contacts = driver.hits.filter(
        ([a, b]) => (a === ball && b === blocker) || (a === blocker && b === ball),
      );
      return { x: t.ball(0).x, y: t.ball(0).y, z: t.ball(0).z, contacts: contacts.length };
    } finally {
      world.dispose();
    }
  }
  const first = trace();
  expect(first.contacts).toBeGreaterThan(0);
  expect(trace()).toEqual(first);
}, 60000);

it('the visible rotating windmill still blocks a ball in Jolt', async () => {
  const jolt = await loadJolt();
  const world = createPhysicsWorld(jolt, { maxBodies: 256 });
  const driver = joltDriver(world);
  try {
    const t = boot(true, driver);
    let blocker = 0,
      ball = 0;
    t.run((ctx) => {
      golf.hole = 4;
      buildCourse(ctx);
      const obstacle = actors.named('windmill')!;
      blocker = RigidBody.handle[obstacle.entity];
      ball = RigidBody.handle[roster[0].ball!.entity];
      placeBall(0, obstacle.position.x, 3.43, -1.5);
      shoot(ctx, 0, 0.6);
    });
    t.step(60);
    expect(
      driver.hits.some(([a, b]) => (a === ball && b === blocker) || (a === blocker && b === ball)),
    ).toBe(true);
  } finally {
    world.dispose();
  }
}, 60000);
