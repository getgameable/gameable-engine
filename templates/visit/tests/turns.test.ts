/** When the fuller copy comes (src/turns.ts): after the place, in a quiet moment, and not for ever later. */
import { describe, expect, it } from 'vitest';

import { FULL_PLACE_MS, FULL_QUIET_MS, fullTurn } from '../src/turns';

/** A conversation that stays open puts the fuller copy off this long at most, ms. */
const TALK_MS = 60_000;

const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

/** A page whose clock the test moves; `went` is when the fuller copy's turn came, or null. */
function page(placeIn: Promise<unknown>, talking: () => boolean = () => false) {
  let time = 0;
  const waits: { at: number; go: () => void }[] = [];
  const report: { went: number | null } = { went: null };
  void fullTurn({
    placeIn,
    talking,
    now: () => time,
    after: (ms, go) => {
      waits.push({ at: time + ms, go });
    },
  }).then(() => {
    report.went = time;
  });
  return {
    report,
    /** Let the clock run on to a moment, every wait that ends on the way let go in its turn. */
    to: async (moment: number) => {
      await settle();
      for (;;) {
        waits.sort((a, b) => a.at - b.at);
        if (waits.length === 0 || waits[0].at > moment) break;
        const next = waits.shift()!;
        time = next.at;
        next.go();
        await settle();
      }
      time = moment;
    },
  };
}

describe('fullTurn', () => {
  it('waits for the place, then for a quiet moment', async () => {
    let placed: () => void = () => undefined;
    const p = page(
      new Promise<void>((go) => {
        placed = go;
      }),
    );
    await p.to(10_000);
    expect(p.report.went).toBeNull();
    placed();
    await p.to(10_000 + FULL_QUIET_MS - 200);
    expect(p.report.went).toBeNull();
    await p.to(10_000 + FULL_QUIET_MS + 200);
    expect(p.report.went).not.toBeNull();
  });

  it('the quiet is the whole of it: a conversation that closes starts it again from there', async () => {
    let talking = true;
    const p = page(Promise.resolve(), () => talking);
    // it closes a moment before two seconds are up: not yet quiet
    await p.to(FULL_QUIET_MS - 150);
    talking = false;
    await p.to(FULL_QUIET_MS + 1_000);
    expect(p.report.went).toBeNull();
    // opened again within the quiet, for a moment
    talking = true;
    await p.to(FULL_QUIET_MS + 1_300);
    talking = false;
    await p.to(2 * FULL_QUIET_MS + 1_200);
    expect(p.report.went).toBeNull();
    await p.to(2 * FULL_QUIET_MS + 1_500);
    expect(p.report.went).toBeGreaterThanOrEqual(2 * FULL_QUIET_MS + 1_300);
  });

  it('a conversation that stays open puts it off a minute at most', async () => {
    const p = page(Promise.resolve(), () => true);
    await p.to(TALK_MS - 200);
    expect(p.report.went).toBeNull();
    await p.to(TALK_MS + 200);
    expect(p.report.went).not.toBeNull();
  });

  it('a place that failed, or never comes: not waited for for ever', async () => {
    const failed = page(Promise.reject(new Error('gone')));
    await failed.to(FULL_QUIET_MS + 200);
    expect(failed.report.went).not.toBeNull();
    const never = page(new Promise<void>(() => undefined));
    await never.to(FULL_PLACE_MS + FULL_QUIET_MS - 200);
    expect(never.report.went).toBeNull();
    await never.to(FULL_PLACE_MS + FULL_QUIET_MS + 200);
    expect(never.report.went).not.toBeNull();
  });
});
