/**
 * 300 random-key days: a player who presses E, the numbers and walks to random places in the office (now and then
 * to whoever or whatever the day is about), on the game's own day. A day fails if anything throws, a meter leaves
 * 0..100, the clock or a countdown goes wrong, or the game holds the play for two minutes while keys are pressed.
 */
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import plan from '../src/day/plan.json';
import type { P } from '../src/day/day';
import { NPCS } from '../src/day/rules';
import { Player } from './world';

const NODES = Object.keys(plan.nav.nodes);
const PROPS = (plan.props as { at: number[] }[]).map((p) => [p.at[0], p.at[1]] as P);

/** A small seeded random number generator: the same 300 days every run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('300 random-key days', () => {
  it('never throw, never break a meter, never hold the play', () => {
    const scenes: Record<string, number> = {};
    const endings: Record<string, number> = {};
    const failures: string[] = [];
    for (let day = 0; day < 300; day++) {
      const r = rng(1000 + day);
      const p = new Player();
      let held = 0;
      try {
        for (let t = 0; t < 1500 && p.day.state.ending === null; t += 0.1) {
          const roll = r();
          const input = { use: roll < 0.18, choice: roll > 0.9 ? 1 + Math.floor(r() * 4) : 0 };
          p.day.update(0.1, input);
          const v = p.day.view();
          p.day.frozenNow = v.frozen;
          p.world.step(0.1, v.frozen);
          if (p.world.paths.saskia.length === 0 && r() < 0.05) {
            const pick = r();
            const target: P =
              pick < 0.5
                ? (plan.nav.nodes as unknown as Record<string, P>)[NODES[Math.floor(r() * NODES.length)]]
                : pick < 0.75
                  ? PROPS[Math.floor(r() * PROPS.length)]
                  : p.world.at[NPCS[Math.floor(r() * NPCS.length)]];
            p.world.paths.saskia = [[target[0], target[1]]];
          }
          const s = p.day.state;
          if (!(s.suspicion >= 0 && s.suspicion <= 100 && s.patience >= 0 && s.patience <= 100)) throw new Error(`meter out of range: ${String(s.suspicion)} ${String(s.patience)}`);
          if (!Number.isFinite(s.clock) || s.countdown < 0) throw new Error('clock broken');
          held = v.frozen ? held + 0.1 : 0;
          if (held > 120) throw new Error(`held for two minutes in ${s.scene}/${s.phase} (${String(p.day.playing())})`);
          JSON.stringify(v);
        }
      } catch (e) {
        failures.push(`day ${String(day)}: ${String(e).slice(0, 200)}`);
      }
      scenes[p.day.state.scene] = (scenes[p.day.state.scene] ?? 0) + 1;
      const end = p.day.state.ending ?? 'none';
      endings[end] = (endings[end] ?? 0) + 1;
    }
    // The summary goes where a run asks (M2_PROOF), never into the repository.
    if (process.env.M2_PROOF) writeFileSync(`${process.env.M2_PROOF}/random-days.json`, `${JSON.stringify({ days: 300, failures, lastScene: scenes, endings }, null, 1)}\n`);
    expect(failures).toEqual([]);
  }, 600_000);
});
