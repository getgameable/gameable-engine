import { describe, expect, it } from 'vitest';

import { bt, BtStatus, createBehaviorTree } from './behaviorTree';

/** Node APIs used by the allocation check, without SDK node types. */
const nodeEnv = globalThis as unknown as {
  gc?: () => void;
  process?: { memoryUsage: () => { heapUsed: number } };
};

/** @returns Heap bytes, after GC when exposed by the runner. */
function heapUsed(): number {
  nodeEnv.gc?.();
  return nodeEnv.process?.memoryUsage().heapUsed ?? 0;
}

const { Success, Failure, Running } = BtStatus;

describe('behaviour trees', () => {
  it('pre-empts a running lower branch when a higher-priority guard flips', () => {
    const calls: string[] = [];
    const ctx = { alert: false };
    const tree = createBehaviorTree(
      bt.selector(
        bt.sequence(
          bt.condition<typeof ctx>((c) => c.alert),
          bt.action<typeof ctx>(() => {
            calls.push('chase');
            return Running;
          }),
        ),
        bt.action<typeof ctx>(() => {
          calls.push('patrol');
          return Running;
        }),
      ),
    );
    expect(tree.nodeCount).toBe(5);
    expect(tree.tick(ctx, 0, 1 / 60)).toBe(Running);
    ctx.alert = true;
    expect(tree.tick(ctx, 0, 1 / 60)).toBe(Running);
    expect(calls).toEqual(['patrol', 'chase']);
  });

  it('sequences stop on failure or running and succeed when all children succeed', () => {
    const calls: number[] = [];
    const ctx = { first: Failure as BtStatus, second: Success as BtStatus };
    const tree = createBehaviorTree(
      bt.sequence(
        bt.action<typeof ctx>((c) => {
          calls.push(1);
          return c.first;
        }),
        bt.action<typeof ctx>((c) => {
          calls.push(2);
          return c.second;
        }),
        bt.action<typeof ctx>(() => {
          calls.push(3);
          return Success;
        }),
      ),
    );
    expect(tree.tick(ctx, 0, 0.1)).toBe(Failure);
    expect(calls).toEqual([1]);
    calls.length = 0;
    ctx.first = Success;
    ctx.second = Running;
    expect(tree.tick(ctx, 0, 0.1)).toBe(Running);
    expect(calls).toEqual([1, 2]);
    calls.length = 0;
    ctx.second = Success;
    expect(tree.tick(ctx, 0, 0.1)).toBe(Success);
    expect(calls).toEqual([1, 2, 3]);
  });

  it('memory sequences skip successful children, then restart after completion', () => {
    const calls = [0, 0, 0];
    const ctx = { status: Running as BtStatus };
    const tree = createBehaviorTree(
      bt.sequenceWithMemory(
        bt.action<typeof ctx>(() => {
          calls[0] += 1;
          return Success;
        }),
        bt.action<typeof ctx>((c) => {
          calls[1] += 1;
          return c.status;
        }),
        bt.action<typeof ctx>(() => {
          calls[2] += 1;
          return Success;
        }),
      ),
    );
    expect(tree.tick(ctx, 0, 0.1)).toBe(Running);
    expect(tree.tick(ctx, 0, 0.1)).toBe(Running);
    expect(calls).toEqual([1, 2, 0]);
    ctx.status = Success;
    expect(tree.tick(ctx, 0, 0.1)).toBe(Success);
    expect(calls).toEqual([1, 3, 1]);
    expect(tree.tick(ctx, 0, 0.1)).toBe(Success);
    expect(calls).toEqual([2, 4, 2]);
    ctx.status = Failure;
    expect(tree.tick(ctx, 0, 0.1)).toBe(Failure);
    expect(tree.tick(ctx, 0, 0.1)).toBe(Failure);
    expect(calls).toEqual([4, 6, 2]);
  });

  it('waits for half a second within float tolerance and restarts after success', () => {
    const tree = createBehaviorTree(bt.wait<null>(0.5));
    for (let cycle = 0; cycle < 2; cycle += 1) {
      let runningTicks = 0;
      let status: BtStatus = Running;
      while (status === Running && runningTicks < 40) {
        status = tree.tick(null, 0, 1 / 60);
        if (status === Running) runningTicks += 1;
      }
      expect(status).toBe(Success);
      expect(runningTicks).toBeGreaterThanOrEqual(29);
      expect(runningTicks).toBeLessThanOrEqual(31);
    }
    expect(createBehaviorTree(bt.wait(0)).tick(null, 0, 0)).toBe(Success);
  });

  it('restarts an interrupted wait after just one skipped tick', () => {
    const ctx = { interrupt: false };
    const tree = createBehaviorTree(
      bt.selector(
        bt.condition<typeof ctx>((c) => c.interrupt),
        bt.wait<typeof ctx>(1),
      ),
    );
    expect(tree.tick(ctx, 0, 0.25)).toBe(Running);
    expect(tree.tick(ctx, 0, 0.25)).toBe(Running);
    ctx.interrupt = true;
    expect(tree.tick(ctx, 0, 0.25)).toBe(Success);
    ctx.interrupt = false;
    for (let i = 0; i < 3; i += 1) expect(tree.tick(ctx, 0, 0.25)).toBe(Running);
    expect(tree.tick(ctx, 0, 0.25)).toBe(Success);
  });

  it('resets the entire interrupted subtree, including memory indices and timers', () => {
    const ctx = { interrupt: false };
    let starts = 0;
    const tree = createBehaviorTree(
      bt.selector(
        bt.condition<typeof ctx>((c) => c.interrupt),
        bt.sequenceWithMemory(
          bt.action<typeof ctx>(() => {
            starts += 1;
            return Success;
          }),
          bt.wait<typeof ctx>(1),
        ),
      ),
    );
    expect(tree.tick(ctx, 0, 0.25)).toBe(Running);
    expect(tree.tick(ctx, 0, 0.25)).toBe(Running);
    expect(starts).toBe(1);
    ctx.interrupt = true;
    expect(tree.tick(ctx, 0, 0.25)).toBe(Success);
    ctx.interrupt = false;
    for (let i = 0; i < 3; i += 1) expect(tree.tick(ctx, 0, 0.25)).toBe(Running);
    expect(starts).toBe(2);
    expect(tree.tick(ctx, 0, 0.25)).toBe(Success);
  });

  it('restarts a wait skipped because an earlier sequence child fails', () => {
    const ctx = { enabled: true };
    const tree = createBehaviorTree(
      bt.sequence(
        bt.condition<typeof ctx>((c) => c.enabled),
        bt.wait<typeof ctx>(1),
      ),
    );
    expect(tree.tick(ctx, 0, 0.5)).toBe(Running);
    ctx.enabled = false;
    expect(tree.tick(ctx, 0, 0.5)).toBe(Failure);
    ctx.enabled = true;
    expect(tree.tick(ctx, 0, 0.5)).toBe(Running);
    expect(tree.tick(ctx, 0, 0.5)).toBe(Success);
  });

  it('inverts success and failure and preserves running', () => {
    const tree = createBehaviorTree(bt.not(bt.action<BtStatus>((status) => status)));
    expect(tree.tick(Success, 0, 0.1)).toBe(Failure);
    expect(tree.tick(Failure, 0, 0.1)).toBe(Success);
    expect(tree.tick(Running, 0, 0.1)).toBe(Running);
  });

  it('keeps two entities independent, including when one is interrupted', () => {
    const ctx = { interrupt: false };
    let starts = 0;
    const tree = createBehaviorTree(
      bt.selector(
        bt.condition<typeof ctx>((c) => c.interrupt),
        bt.sequenceWithMemory(
          bt.action<typeof ctx>(() => {
            starts += 1;
            return Success;
          }),
          bt.wait<typeof ctx>(1),
        ),
      ),
      { maxEntities: 2 },
    );
    expect(tree.tick(ctx, 0, 0.5)).toBe(Running);
    expect(tree.tick(ctx, 1, 0.25)).toBe(Running);
    ctx.interrupt = true;
    expect(tree.tick(ctx, 0, 0.5)).toBe(Success);
    ctx.interrupt = false;
    expect(tree.tick(ctx, 1, 0.25)).toBe(Running);
    expect(tree.tick(ctx, 0, 0.5)).toBe(Running);
    expect(tree.tick(ctx, 1, 0.5)).toBe(Success);
    expect(tree.tick(ctx, 0, 0.5)).toBe(Success);
    expect(starts).toBe(3);
  });

  it('reset clears one entity without affecting another', () => {
    let starts = 0;
    const tree = createBehaviorTree(
      bt.sequenceWithMemory(
        bt.action<null>(() => {
          starts += 1;
          return Success;
        }),
        bt.wait<null>(1),
      ),
    );
    expect(tree.tick(null, 0, 0.5)).toBe(Running);
    expect(tree.tick(null, 1, 0.5)).toBe(Running);
    tree.reset(0);
    expect(tree.tick(null, 0, 0.5)).toBe(Running);
    expect(tree.tick(null, 1, 0.5)).toBe(Success);
    expect(starts).toBe(3);
    expect(tree.tick(null, 0, 0.5)).toBe(Success);
  });

  it('rejects out-of-range ids in tick and reset and names the limit', () => {
    const tree = createBehaviorTree(bt.wait(1), { maxEntities: 2 });
    for (const entity of [2, 3, -1, 0.5, NaN, Infinity]) {
      expect(() => tree.tick(null, entity, 0.1)).toThrow(RangeError);
      expect(() => {
        tree.reset(entity);
      }).toThrow(RangeError);
      expect(() => tree.tick(null, entity, 0.1)).toThrow('2');
      expect(() => {
        tree.reset(entity);
      }).toThrow('2');
    }
    expect(() => createBehaviorTree(bt.wait(1), { maxEntities: 0 })).toThrow(RangeError);
    const defaults = createBehaviorTree(bt.wait(1));
    expect(defaults.tick(null, 4095, 0.1)).toBe(Running);
    expect(() => {
      defaults.reset(4096);
    }).toThrow('4096');
  });

  it('handles empty composites and nested sibling traversal', () => {
    expect(createBehaviorTree(bt.selector()).tick(null, 0, 0.1)).toBe(Failure);
    expect(createBehaviorTree(bt.sequence()).tick(null, 0, 0.1)).toBe(Success);
    expect(createBehaviorTree(bt.sequenceWithMemory()).tick(null, 0, 0.1)).toBe(Success);
    const tree = createBehaviorTree(
      bt.selector(
        bt.sequence(
          bt.condition(() => true),
          bt.condition(() => false),
        ),
        bt.sequence(
          bt.condition(() => true),
          bt.not(bt.condition(() => false)),
        ),
      ),
    );
    expect(tree.nodeCount).toBe(8);
    expect(tree.tick(null, 0, 0.1)).toBe(Success);
  });

  it('compiles reused descriptions into independent occurrences and runtimes', () => {
    const wait = bt.wait<null>(1);
    const root = bt.sequenceWithMemory(wait, wait);
    const a = createBehaviorTree(root);
    const b = createBehaviorTree(root);
    expect(a.tick(null, 0, 0.5)).toBe(Running);
    expect(a.tick(null, 0, 0.5)).toBe(Running);
    expect(b.tick(null, 0, 0.5)).toBe(Running);
    expect(a.tick(null, 0, 0.5)).toBe(Success);
    expect(b.tick(null, 0, 0.5)).toBe(Running);
    expect(b.tick(null, 0, 0.5)).toBe(Success);
  });

  it('ticks and resets over 200 entities without heap growth', () => {
    const ctx = { interrupt: false, hits: 0 };
    const tree = createBehaviorTree(
      bt.selector(
        bt.condition<typeof ctx>((c) => c.interrupt),
        bt.sequenceWithMemory(
          bt.action<typeof ctx>((c) => {
            c.hits += 1;
            return Success;
          }),
          bt.wait<typeof ctx>(0.5),
        ),
      ),
      { maxEntities: 200 },
    );
    const calls = 20_000;
    function window(): void {
      for (let i = 0; i < calls; i += 1) {
        const entity = i % 200;
        ctx.interrupt = i % 997 < 200;
        tree.tick(ctx, entity, 1 / 60);
        if (i % 61 === 0) tree.reset(entity);
      }
    }
    window();
    const growth: number[] = [];
    for (let w = 0; w < 5; w += 1) {
      const before = heapUsed();
      window();
      growth.push(heapUsed() - before);
    }
    growth.sort((a, b) => a - b);
    expect(growth[2]).toBeLessThan(100_000);
    expect(ctx.hits).toBeGreaterThan(0);
  });

  it('drives an enemy through 300 scripted ticks with reactive patrol and chase', () => {
    const ctx = { tick: 0, seesPlayer: false };
    const log: string[] = [];
    const tree = createBehaviorTree(
      bt.selector(
        bt.sequence(
          bt.condition<typeof ctx>((c) => c.seesPlayer),
          bt.action<typeof ctx>((c, entity, dt) => {
            expect(entity).toBe(7);
            expect(dt).toBe(1 / 60);
            log.push(`${String(c.tick)}:chase`);
            return Running;
          }),
        ),
        bt.sequence(
          bt.action<typeof ctx>((c) => {
            log.push(`${String(c.tick)}:patrol`);
            return Success;
          }),
          bt.wait<typeof ctx>(1),
        ),
      ),
    );
    const expected: string[] = [];
    for (let tick = 0; tick < 300; tick += 1) {
      ctx.tick = tick;
      ctx.seesPlayer = (tick >= 30 && tick < 90) || (tick >= 180 && tick < 240);
      tree.tick(ctx, 7, 1 / 60);
      expected.push(`${String(tick)}:${ctx.seesPlayer ? 'chase' : 'patrol'}`);
    }
    expect(log).toEqual(expected);
    expect(log.filter((call) => call.endsWith(':chase'))).toHaveLength(120);
    expect(log.filter((call) => call.endsWith(':patrol'))).toHaveLength(180);
  });
});
