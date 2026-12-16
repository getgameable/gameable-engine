import { describe, expect, it } from 'vitest';
import { actors, assetId, gameState, Transform } from 'gameable';
import { press, release } from 'gameable/test';
import { boot } from './harness';
import { golf, holes, roster } from '../src/state';
import { shoot, finishShot, outOfBounds, dragAt } from '../src/shots';
import { buildCourse, placeBall } from '../src/course';

function sinkAll(t: ReturnType<typeof boot>) {
  for (let i = 0; i < 4; i++) {
    t.run((ctx) => {
      shoot(ctx, 0, 0.3);
      finishShot(ctx, true);
    });
  }
}

describe('Lantern Links real guest loop', () => {
  it('waits for start before the flyover and first shot', () => {
    const t = boot(false);
    t.step(600);
    expect(golf.phase).toBe('waiting');
    expect(roster[0].strokes).toBe(0);
    t.step(1, [{ tag: 'start', val: { reason: 'playtest' } }]);
    expect(golf.phase).toBe('flyover');
    t.step(122);
    expect(golf.phase).toBe('play');
  });
  it('emits yaw and power as a Jolt impulse', () => {
    const t = boot();
    t.run((ctx) => shoot(ctx, Math.PI / 2, 0.6));
    const c = t.commands.filter((c) => c.tag === 'apply-impulse').at(-1)!;
    expect(c.tag).toBe('apply-impulse');
    if (c.tag !== 'apply-impulse') return;
    expect(c.val.impulse.x).toBeCloseTo(6);
    expect(c.val.impulse.z).toBeCloseTo(0);
    expect(roster[0].strokes).toBe(1);
  });
  it('oscillates the held power meter and shoots on release only once', () => {
    const t = boot();
    press(t.input, 'Space');
    t.step(30);
    expect(golf.power).toBeCloseTo(0.5);
    t.step(60);
    expect(golf.power).toBeCloseTo(0.5);
    t.step(15);
    expect(golf.power).toBeCloseTo(0.25);
    release(t.input, 'Space');
    t.step();
    expect(golf.rolling).toBe(true);
    t.step(5);
    expect(roster[0].strokes).toBe(1);
  });
  it('applies sand > grass > ice rolling drag in authored regions', () => {
    const t = boot();
    const results: number[] = [];
    for (const index of [0, 1, 2]) {
      t.run((ctx) => {
        golf.hole = index;
        golf.turn = 0;
        golf.phase = 'play';
        buildCourse(ctx);
        placeBall(0, holes[index].tee[0], 3.43, 0);
        shoot(ctx, 0, 0.6);
      });
      t.step(2);
      results.push(t.ball(0).vz);
      t.run((ctx) => finishShot(ctx, false));
    }
    expect(results[1]).toBeLessThan(results[0]);
    expect(results[0]).toBeLessThan(results[2]);
    t.run(() => expect(dragAt(1000, 10, 1000)).toBe(1.4));
  });
  it('requires a settled speed threshold before ending a shot', () => {
    const t = boot();
    t.run((ctx) => shoot(ctx, 0, 0.05));
    t.step(10);
    expect(golf.rolling).toBe(true);
    t.step(60);
    expect(golf.turn).toBe(1);
    expect(roster[0].played).toBe(true);
  });
  it('returns an out-of-bounds ball to its last rest with one penalty', () => {
    const t = boot();
    const x = t.ball(0).x,
      z = t.ball(0).z;
    t.run((ctx) => shoot(ctx, 0, 0.6));
    t.ball(0).y = 1.8;
    t.step();
    expect(roster[0].strokes).toBe(2);
    expect(t.ball(0).x).toBeCloseTo(x);
    expect(t.ball(0).z).toBeCloseTo(z);
    t.step();
    expect(roster[0].strokes).toBe(2);
  });
  it('captures a slow ball in the cup sensor and records strokes', () => {
    const t = boot();
    t.run((ctx) => shoot(ctx, 0, 0.2));
    const cup = holes[0].cup;
    Object.assign(t.ball(0), { x: cup[0], y: cup[1], z: cup[2], vx: 0, vy: 0, vz: 0 });
    t.step();
    expect(roster[0].done).toBe(true);
    expect(roster[0].scores[0]).toBe(1);
    expect(roster[0].total).toBe(1);
  });
  it('does not capture a fast ball passing through a cup', () => {
    const t = boot();
    t.run((ctx) => shoot(ctx, 0, 0.8));
    Object.assign(t.ball(0), { x: 0, y: 3.43, z: 7, vx: 0, vy: 0, vz: 6 });
    t.step();
    expect(roster[0].done).toBe(false);
  });
  it('picks up at par + 3, including penalties', () => {
    const t = boot();
    t.run((ctx) => {
      roster[0].strokes = 4;
      shoot(ctx, 0, 0.2);
      outOfBounds(ctx, roster[0].ball!.entity);
    });
    expect(roster[0].scores[0]).toBe(6);
    expect(roster[0].done).toBe(true);
    expect(golf.turn).toBe(1);
  });
  it('gives each tee shot in order then chooses the farthest remaining ball', () => {
    const t = boot();
    for (let i = 0; i < 4; i++) {
      expect(golf.turn).toBe(i);
      t.run((ctx) => {
        shoot(ctx, 0, 0.1);
        placeBall(i, 0, 3.43, i === 2 ? -6 : 2);
        finishShot(ctx, false);
      });
    }
    expect(golf.turn).toBe(2);
  });
  it('moves from scorecard to the next hole and resets strokes', () => {
    const t = boot();
    sinkAll(t);
    expect(golf.phase).toBe('scorecard');
    t.tap('Enter');
    expect(golf.hole).toBe(1);
    expect(golf.phase).toBe('flyover');
    expect(roster[0].strokes).toBe(0);
    t.run(() => expect(gameState()!.props.round).toBe(2));
  });
  it('accumulates scorecard totals and versus par across holes', () => {
    const t = boot();
    sinkAll(t);
    t.tap('Enter');
    t.step(122);
    sinkAll(t);
    expect(roster[0].total).toBe(2);
    expect(roster[0].relative).toBe(2 - holes[0].par - holes[1].par);
    expect(t.hud().text).toHaveProperty('scorecard');
  });
  it('ends nine holes with the lowest total winner and a losing human result', () => {
    const t = boot();
    for (let h = 0; h < 9; h++) {
      t.run(() => {
        roster[0].strokes = 2;
      });
      sinkAll(t);
      t.tap('Enter');
      if (h < 8) t.step(122);
    }
    expect(golf.phase).toBe('results');
    expect(golf.winners).toEqual([1, 2, 3]);
    t.run(() => expect(gameState()!.props.winners).toEqual([1, 2, 3]));
    expect(roster[0].total).toBeGreaterThan(roster[1].total);
  });
  it('CPU seats possess golfers and shoot toward the cup after thinking', () => {
    const t = boot();
    t.run((ctx) => {
      shoot(ctx, 0, 0.2);
      finishShot(ctx, true);
    });
    expect(golf.turn).toBe(1);
    t.step(50);
    expect(roster[1].controller!.state.pawn).toBe(roster[1].golfer);
    expect(roster[1].strokes).toBe(1);
    expect(t.ball(1).vz).toBeGreaterThan(0);
    expect(Math.abs(t.ball(1).vx)).toBeLessThan(1);
  });
  it('advances moving and rotating obstacle collision transforms deterministically', () => {
    function trace() {
      const t = boot();
      t.step(60);
      let e = 0,
        w = 0;
      t.run(() => {
        e = actors.named('crossing')!.entity;
        w = actors.named('windmill')!.entity;
      });
      return [
        Transform.x[e],
        Transform.y[e],
        Transform.z[e],
        Transform.qy[w],
        t.commands.filter((c) => c.tag === 'set-body-transform').length,
      ];
    }
    const first = trace();
    expect(first[4]).toBeGreaterThan(0);
    expect(first[3]).not.toBe(0);
    expect(trace()).toEqual(first);
  });
  it('draws the windmill mesh at collider size while retaining its kinematic blocker and rotation', () => {
    const t = boot(false);
    let root = 0,
      look = 0,
      asset = 0;
    t.run(() => {
      const windmill = actors.named('windmill')!;
      root = windmill.entity;
      look = windmill.component('mesh');
      asset = assetId('cube-muted');
      expect(asset).toBeGreaterThan(0);
      expect([Transform.sx[look], Transform.sy[look], Transform.sz[look]]).toEqual([5.6, 1, 0.32]);
    });
    expect(t.commands.find((c) => c.tag === 'spawn' && c.val.entity === look)).toMatchObject({
      val: { asset },
    });
    const body = t.commands.find((c) => c.tag === 'add-body' && c.val.entity === root)!;
    expect(body).toMatchObject({ val: { kind: 'kinematic', shape: { kind: 'box' } } });
    if (body.tag !== 'add-body') throw new Error('missing windmill collider');
    expect(body.val.shape.halfExtents.x).toBeCloseTo(2.8);
    expect(body.val.shape.halfExtents.y).toBeCloseTo(0.5);
    expect(body.val.shape.halfExtents.z).toBeCloseTo(0.16);
    expect(Transform.qy[root]).toBe(0);
    t.step(60, [{ tag: 'start', val: { reason: 'playtest' } }]);
    expect(Transform.qy[root]).not.toBe(0);
    expect(Transform.qy[look]).toBeCloseTo(Transform.qy[root]);
  });
  it('launches a ball through the premade JumpPad', () => {
    const t = boot();
    t.run((ctx) => {
      golf.hole = 5;
      placeBall(0, 70, 3.43, -1);
      shoot(ctx, 0, 0.5);
    });
    t.step(20);
    expect(t.ball(0).y).toBeGreaterThan(3.6);
  });
  it('opens the Door kit gate when a GolfBall presses the plate', () => {
    const t = boot();
    t.run(() => {
      golf.hole = 6;
      placeBall(0, 84, 3.43, -2);
    });
    t.step(60);
    t.run(() => {
      const gate = actors.named('gate')!;
      expect(Transform.y[gate.component('leaf')]).toBeGreaterThan(3.8);
    });
  });
  it('awards a human win for the unique lowest nine-hole total', () => {
    const t = boot();
    for (let h = 0; h < 9; h++) {
      t.run(() => {
        for (let i = 1; i < 4; i++) roster[i].strokes = 1;
      });
      sinkAll(t);
      t.tap('Enter');
      if (h < 8) t.step(122);
    }
    expect(golf.phase).toBe('results');
    expect(golf.winners).toEqual([0]);
    expect(roster[0].total).toBe(9);
    expect(roster[1].total).toBe(18);
  });
  it('orbits behind the aim direction and follows a moving ball', () => {
    const t = boot();
    const aim = t.camera() as { rotation: { y: number }; follow: number; armLength: number };
    expect(Math.abs(aim.rotation.y)).toBeGreaterThan(0.9);
    expect(aim.follow).toBe(roster[0].ball!.entity);
    expect(aim.armLength).toBe(5);
    t.run((ctx) => shoot(ctx, 0, 0.5));
    t.step();
    expect((t.camera() as { armLength: number }).armLength).toBe(7);
  });
  it('restarts a played course with fresh seats and a first-hole flyover', () => {
    const t = boot();
    sinkAll(t);
    t.tap('Enter');
    t.step(122);
    t.tap('R');
    t.step(2);
    expect(golf.hole).toBe(0);
    expect(golf.phase).toBe('flyover');
    expect(roster.every((p) => p.total === 0 && p.strokes === 0 && !p.done)).toBe(true);
    expect(golf.winners).toEqual([]);
  });
});
