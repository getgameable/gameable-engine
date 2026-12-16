/**
 * A seat the room holds for a reconnect (alt-tab's resync) keeps its race
 * state; only a seat that actually gets a new entity is a fresh seat.
 */
import { createFrameInput, createPlayersInput } from 'gameable/test';
import { describe, expect, it } from 'vitest';
import { TIMES } from '../src/course';
import { match } from '../src/modules';
import { boot } from './authority';

const race = match.state;

/** @returns A driver whose `tick` can leave one seat out of the players list without a `player-left`. */
function driver() {
  const { guest } = boot();
  const tape = createPlayersInput(12);
  let frame = 0;
  /**
   * @param elapsed Simulated seconds since init.
   * @param hold A seat to leave out of this tick's players list, held but not left.
   */
  function tick(elapsed: number, hold?: number): void {
    const lanes = tape.frame();
    const players =
      hold === undefined ? lanes.players : lanes.players.filter((p) => p.player !== hold);
    const output = guest.tick(
      createFrameInput({ frame: frame++, elapsed, players, events: lanes.events }),
    );
    tape.observe(output.commands);
    tape.endFrame();
  }
  return { tape, tick };
}

describe('round: a held seat', () => {
  it('keeps ready and race state across a hold, but resets a seat given a new entity', () => {
    const { tape, tick } = driver();
    let t = 0;
    const step = (hold?: number): void => tick((t += 1 / 60), hold);
    tape.join(0);
    tape.join(1);
    tape.message(0, 'race-ready');
    tape.message(1, 'race-ready');
    step();
    expect(race.phase).toBe('loading');
    tape.message(0, 'race-loaded', '{"round":1}');
    tape.message(1, 'race-loaded', '{"round":1}');
    step();
    expect(race.phase).toBe('countdown');
    for (let i = 0; i < Math.ceil(TIMES.countdown * 60) + 2; i += 1) step();
    expect(race.phase).toBe('racing');
    expect(race.ready[0]).toBe(1);
    expect(race.spectator[0]).toBe(0);
    const entity0 = race.entity[0];
    expect(entity0).not.toBe(0);

    // Alt-tab: the seat is held (out of the tick's players) for a few steps,
    // no `player-left` fires, and it comes back holding the same entity.
    step(0);
    step(0);
    step(0);
    step(); // back

    expect(race.entity[0]).toBe(entity0);
    expect(race.ready[0]).toBe(1); // not cleared by the hold
    expect(race.spectator[0]).toBe(0); // not turned into a spectator

    // Contrast: seat 1 genuinely leaves and a newcomer takes the seat with a
    // new entity. That is a fresh seat, and it does reset.
    tape.leave(1);
    step();
    tape.join(1, 'newcomer');
    step();
    expect(race.entity[1]).not.toBe(0);
    expect(race.entity[1]).not.toBe(entity0);
    expect(race.ready[1]).toBe(0); // a genuinely new seat starts unready
  });
});
