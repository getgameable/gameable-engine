/** The reply's clips on her body, the studio's way: with the sentence's voice, one at a time, carried when foreign. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ActionTracks, ServerAction, ServerClip } from 'gameable/conversation';
import { describe, expect, it, vi } from 'vitest';

import { PENDING_WAIT_MS, QUEUE_MAX, ReplyActions, carryAddress, inPlace } from '../src/actions';
import { readVisit } from '../src/visit';

const SOMA = ['Hips', 'Spine1', 'Chest', 'Head', 'LeftArm', 'RightArm'];
const soma = (frames = 31): ActionTracks => ({
  fps: 30,
  frames,
  bones: {
    Hips: new Array<number>(frames * 4).fill(0),
    Head: new Array<number>(frames * 4).fill(0),
  },
  root: Array.from({ length: frames * 3 }, (_, i) =>
    i % 3 === 0 ? i / 3 / 10 : i % 3 === 1 ? 1 : 0,
  ),
});
const foreign = (): ActionTracks => ({
  fps: 30,
  frames: 31,
  bones: { pelvis: new Array<number>(124).fill(0), head: new Array<number>(124).fill(0) },
});
const action = (
  name: string,
  tracks: ActionTracks | null,
  extra: Partial<ServerAction> = {},
): ServerAction => ({
  name,
  actionText: name.toLowerCase(),
  tracks,
  performance: false,
  ...extra,
});

function harness(
  carry: (t: ActionTracks) => Promise<ActionTracks | null> = (t) =>
    Promise.resolve({ ...t, bones: { Hips: t.bones.pelvis ?? [], Head: t.bones.head ?? [] } }),
) {
  vi.useFakeTimers();
  const played: { name: string; tracks: ActionTracks }[] = [];
  const stops: number[] = [];
  const trace: string[] = [];
  const replies = new ReplyActions({
    joints: () => SOMA,
    carry,
    play: (name, tracks) => {
      played.push({ name, tracks });
      return true;
    },
    stop: () => {
      stops.push(Date.now());
    },
    trace: (e, d) =>
      trace.push(d === undefined ? e : `${e}: ${typeof d === 'string' ? d : JSON.stringify(d)}`),
    setTimeout: (cb, ms) => setTimeout(cb, ms),
    clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  });
  return { replies, played, stops, trace };
}

describe("the reply's clips", () => {
  it('plays a fitting clip with its sentence, in place, one at a time, the next when the first ends', async () => {
    const h = harness();
    h.replies.sentence([action('Nod', soma()), action('Shrug', soma(61))], 0);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.played.map((p) => p.name)).toEqual(['reply-1']);
    expect(h.replies.current).toBe('reply-1');
    expect(h.replies.pending).toBe(1);
    // In place: the hips' path keeps its height only.
    const r = h.played[0].tracks.root!;
    expect(r[0]).toBe(r[30 * 3]);
    expect(r[1]).toBe(1);
    await vi.advanceTimersByTimeAsync(1000 + 300 + 10);
    expect(h.played.map((p) => p.name)).toEqual(['reply-1', 'reply-2']);
    expect(h.replies.played).toEqual(['nod', 'shrug']);
    vi.useRealTimers();
  });

  it('carries a clip for another skeleton first; one that cannot be carried plays nothing', async () => {
    const h = harness();
    h.replies.sentence([action('Jump', foreign())], 0);
    expect(h.replies.holding).toBe(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.played).toHaveLength(1);
    expect(Object.keys(h.played[0].tracks.bones)).toEqual(['Hips', 'Head']);
    expect(h.trace).toContain('carrying: jump');
    const none = harness(() => Promise.resolve(null));
    none.replies.sentence([action('Jump', foreign())], 0);
    await vi.advanceTimersByTimeAsync(0);
    expect(none.played).toHaveLength(0);
    expect(none.trace).toContain('could not be carried: jump');
    vi.useRealTimers();
  });

  it('holds a motion still being made until its clip comes, before or after the sentence; forgets it in time', async () => {
    const h = harness();
    const ready: ServerClip = {
      id: 'm-1',
      sentenceNum: 0,
      status: 'ready',
      action: action('Jump', soma()),
    };
    // The clip before the sentence's voice: kept; played when the sentence names it.
    h.replies.clip(ready);
    expect(h.played).toHaveLength(0);
    h.replies.sentence([action('Jump', null, { pending: true, id: 'm-1' })], 0);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.played).toHaveLength(1);
    // The sentence first: held; the clip plays when it comes; a preset or a dropped one plays nothing.
    h.replies.sentence(
      [
        action('Wave', null, { pending: true, id: 'm-2' }),
        action('Bow', null, { pending: true, id: 'm-3' }),
      ],
      1,
    );
    expect(h.replies.holding).toBe(2);
    h.replies.clip({
      id: 'm-2',
      sentenceNum: 1,
      status: 'preset',
      action: action('HandGestureA', null),
    });
    h.replies.clip({ id: 'm-3', sentenceNum: 1, status: 'ready', action: action('Bow', soma()) });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.replies.holding).toBe(0);
    expect(h.replies.pending).toBe(1);
    // One that never comes is forgotten.
    h.replies.sentence([action('Spin', null, { pending: true, id: 'm-4' })], 2);
    await vi.advanceTimersByTimeAsync(PENDING_WAIT_MS + 10);
    expect(h.replies.holding).toBe(0);
    expect(h.trace).toContain('clip never came: m-4');
    vi.useRealTimers();
  });

  it('a stock tag plays nothing; the queue keeps three; Stop drops all and eases out; a new line drops what waits', async () => {
    const h = harness();
    h.replies.sentence([action('Smile', null)], 0);
    expect(h.trace).toContain('stock tag, not played: Smile');
    h.replies.sentence(
      Array.from({ length: 6 }, (_, i) => action(`G${String(i)}`, soma())),
      1,
    );
    await vi.advanceTimersByTimeAsync(0);
    const playing = h.replies.current;
    expect(playing).not.toBeNull();
    expect(h.replies.played).toEqual(['g0']);
    expect(h.replies.pending).toBe(QUEUE_MAX);
    h.replies.newLine();
    expect(h.replies.pending).toBe(0);
    expect(h.replies.current).toBe(playing);
    expect(h.stops).toHaveLength(0);
    h.replies.stopAll();
    expect(h.replies.current).toBeNull();
    expect(h.stops).toHaveLength(1);
    vi.useRealTimers();
  });

  it("inPlace keeps the hips' height and takes the travel out", () => {
    const t = inPlace({ fps: 30, frames: 2, bones: {}, root: [0, 1, 0, 2, 1.2, 3] });
    expect(t.root).toEqual([0, 1, 0, 0, 1.2, 0]);
    const none = { fps: 30, frames: 2, bones: {} };
    expect(inPlace(none)).toBe(none);
  });
});

describe("the carry's address", () => {
  it("is the companion's own route beside its public pages, never under them (a 405 dropped every move)", () => {
    expect(carryAddress('https://app.gameable.com/companion/public/acme/nova/').href).toBe(
      'https://app.gameable.com/companion/motion/carry',
    );
    expect(carryAddress(new URL('http://127.0.0.1:5501/companion/public/dev/talaf/')).href).toBe(
      'http://127.0.0.1:5501/companion/motion/carry',
    );
    const talk = readFileSync(join(import.meta.dirname, '../src/talk.ts'), 'utf8');
    expect(talk).toContain('const carryUrl = carryAddress(base);');
    expect(talk).not.toContain("'../../motion/carry'");
  });
});

it('keeps the carry address for a custom relay under a site prefix', () => {
  const { talk } = readVisit('https://example.test/visit/?talk=/studio/services/visit/');
  expect(carryAddress(talk).href).toBe('https://example.test/studio/motion/carry');
});
