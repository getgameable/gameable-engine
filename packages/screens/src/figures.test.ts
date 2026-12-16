// The loading rules: a fight never starts with a fighter not in; at most about four figures in
// memory, the least recently picked let go; the ones needed now never let go.
import { describe, expect, it, vi } from 'vitest';

import { createFigures, FIGURE_LIMIT, figureKeys, VERSUS_MIN_MS, versusDone } from './figures';

/**
 * A loader whose loads finish only when told.
 *
 * @returns The loader and its controls.
 */
function fakeLoads() {
  const pending = new Map<
    string,
    { resolve: () => void; reject: (e: Error) => void; progress: (d: number, a: number) => void }
  >();
  const disposed: string[] = [];
  const started: string[] = [];
  const loadFn = (key: string, onProgress: (d: number, a: number) => void) =>
    new Promise<{ key: string; dispose(): void }>((res, rej) => {
      started.push(key);
      pending.set(key, {
        resolve: () => {
          res({ key, dispose: () => disposed.push(key) });
        },
        reject: (e) => {
          rej(e);
        },
        progress: onProgress,
      });
    });
  const finish = async (key: string) => {
    pending.get(key)!.resolve();
    pending.delete(key);
    await new Promise((r) => setTimeout(r, 0));
  };
  const fail = async (key: string) => {
    pending.get(key)!.reject(new Error('no'));
    pending.delete(key);
    await new Promise((r) => setTimeout(r, 0));
  };
  return { loadFn, finish, fail, disposed, started, pending };
}

describe('the figures', () => {
  it('a pick starts loading its figure at once, once', () => {
    const f = fakeLoads();
    const c = createFigures(f.loadFn);
    c.need(['rex', 'max2']);
    c.need(['rex', 'max2']);
    expect(f.started).toEqual(['rex', 'max2']);
    expect(c.loading).toEqual(['rex', 'max2']);
  });

  it('keeps at most four in memory, letting the least recently picked go', async () => {
    const f = fakeLoads();
    const c = createFigures(f.loadFn);
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
    // picked one after another (player 1 changing his mind), each in before the next
    for (const id of ids) {
      c.need([id, 'cpu']);
      if (f.pending.has(id)) await f.finish(id);
      if (f.pending.has('cpu')) await f.finish('cpu');
      expect(c.loaded.length).toBeLessThanOrEqual(FIGURE_LIMIT);
      // the two picked are always held
      expect(c.get(id)).not.toBeNull();
      expect(c.get('cpu')).not.toBeNull();
    }
    // the most recent three and the opponent kept; the first ones let go
    expect(c.loaded.sort()).toEqual(['cpu', 'h', 'i', 'j']);
    expect(f.disposed).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
  });

  it('a figure finishing after it is no longer wanted does not push the limit', async () => {
    const f = fakeLoads();
    const c = createFigures(f.loadFn);
    // six picks while all six still load (quick clicks)
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) c.need([id]);
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) {
      await f.finish(id);
      expect(c.loaded.length).toBeLessThanOrEqual(FIGURE_LIMIT);
    }
    expect(c.get('f')).not.toBeNull();
  });

  it('never lets go of a figure needed now, even past the limit (a rumble of eight)', async () => {
    const f = fakeLoads();
    const c = createFigures(f.loadFn);
    const eight = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    c.need(eight);
    for (const id of eight) await f.finish(id);
    expect(c.loaded.length).toBe(8);
    expect(f.disposed).toEqual([]);
    // back to one on one: the rest go down to the limit
    c.need(['a', 'b']);
    expect(c.loaded.length).toBe(FIGURE_LIMIT);
    expect(c.get('a')).not.toBeNull();
    expect(c.get('b')).not.toBeNull();
  });

  it("a fight's fighters stay in after it: picked again, nothing loads (an instant rematch)", async () => {
    const f = fakeLoads();
    const c = createFigures(f.loadFn);
    c.need(['rex', 'brock']);
    await f.finish('rex');
    await f.finish('brock');
    c.need(['rex', 'brock']);
    expect(f.started).toEqual(['rex', 'brock']);
    expect(c.progress(['rex', 'brock'])).toEqual({ frac: 1, allIn: true });
  });

  it('makes room for a figure about to load by letting go of figures not needed, never one needed', async () => {
    const f = fakeLoads();
    const c = createFigures(f.loadFn);
    for (const id of ['a', 'b', 'c', 'd']) {
      c.need([id]);
      await f.finish(id);
    }
    // the room: points, a figure of these 1.6 million each, 4.5 million in all
    const room = () => 4.5 - 1.6 * c.loaded.length;
    c.need(['c', 'd', 'e']);
    c.makeRoom(() => room() >= 1.6);
    // a and b (the least recently used, not needed) let go; c and d are needed, so they stay
    expect(f.disposed).toEqual(['a', 'b']);
    expect(c.loaded.sort()).toEqual(['c', 'd']);
    // only d needed now: c goes too, and then there is room
    c.need(['d', 'e']);
    c.makeRoom(() => room() >= 1.6);
    expect(f.disposed).toEqual(['a', 'b', 'c']);
    expect(c.loaded).toEqual(['d']);
  });

  it('a figure that did not load tries again when needed again', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const f = fakeLoads();
    const c = createFigures(f.loadFn);
    c.need(['rex']);
    await f.fail('rex');
    expect(c.failed('rex')).toBe(true);
    expect(c.settled('rex')).toBe(true);
    c.need(['rex']);
    expect(f.started).toEqual(['rex', 'rex']);
    quiet.mockRestore();
  });

  it('progress goes by bytes and is whole only when every one is in', async () => {
    const f = fakeLoads();
    const c = createFigures(f.loadFn);
    c.need(['a', 'b']);
    f.pending.get('a')!.progress(30, 100);
    f.pending.get('b')!.progress(10, 100);
    expect(c.progress(['a', 'b'])).toEqual({ frac: 0.2, allIn: false });
    await f.finish('a');
    expect(c.progress(['a', 'b']).allIn).toBe(false);
    await f.finish('b');
    expect(c.progress(['a', 'b'])).toEqual({ frac: 1, allIn: true });
  });

  it('a second of the same fighter is its own figure, and the fight waits for every one and the clock', async () => {
    expect(figureKeys(['rex', 'rex', 'max', 'rex'])).toEqual(['rex', 'rex#1', 'max', 'rex#2']);
    const f = fakeLoads();
    const c = createFigures(f.loadFn);
    c.need(['rex', 'max']);
    await f.finish('rex');
    expect(versusDone(VERSUS_MIN_MS, ['rex', 'max'], c, true)).toBe(false);
    await f.finish('max');
    expect(versusDone(VERSUS_MIN_MS - 1, ['rex', 'max'], c, true)).toBe(false);
    expect(versusDone(VERSUS_MIN_MS, ['rex', 'max'], c, false)).toBe(false);
    expect(versusDone(VERSUS_MIN_MS, ['rex', 'max'], c, true)).toBe(true);
    expect(versusDone(VERSUS_MIN_MS, [], c, true)).toBe(false);
  });
});
