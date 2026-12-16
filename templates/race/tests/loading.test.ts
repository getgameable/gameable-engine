/** Loading acknowledgements through the real authority guest. */
import { createFrameInput, createPlayersInput } from 'gameable/test';
import { expect, it } from 'vitest';
import { TIMES } from '../src/course';
import { Loaded } from '../src/messages';
import { match } from '../src/modules';
import { AUTHORITY, boot, hudOf } from './authority';

const race = match.state;

function driver(soloRoom = false) {
  const { guest } = boot(soloRoom ? '{"net":{"role":"authority","soloRoom":true}}' : AUTHORITY);
  const tape = createPlayersInput(12);
  let frame = 0;
  function tick(elapsed: number) {
    const output = guest.tick(createFrameInput({ frame: frame++, elapsed, ...tape.frame() }));
    tape.observe(output.commands);
    tape.endFrame();
    return output;
  }
  function ready(seat: number) {
    tape.join(seat);
    tape.message(seat, 'race-ready');
  }
  function loaded(seat: number, round = race.round) {
    tape.message(seat, 'race-loaded', JSON.stringify({ round }));
  }
  return { tape, tick, ready, loaded };
}

it('waits for every racing seat and publishes round and loaded lanes', () => {
  const { tick, ready, loaded } = driver();
  ready(0);
  ready(1);
  ready(2);
  const loading = tick(10);
  expect(race.phase).toBe('loading');
  expect(race.round).toBe(1);
  for (let seat = 0; seat < 3; seat += 1)
    expect(loading.commands).toContainEqual({
      tag: 'send',
      val: { name: 'race-freeze', payload: '{"frozen":true}', reliable: true, to: seat },
    });
  loaded(0);
  loaded(1);
  loaded(1); // Duplicate acknowledgement cannot count as the third seat.
  loaded(11); // An empty seat cannot acknowledge.
  const output = tick(11);
  expect(race.phase).toBe('loading');
  for (const command of output.commands) {
    if (command.tag !== 'set-player-hud') continue;
    const model = hudOf({ hud: command.val.hud }).race;
    expect(model?.phase).toBe('loading');
    expect(model?.round).toBe(1);
    expect(model?.roster.map((row) => row.loaded)).toEqual([true, true, false]);
  }
  loaded(2);
  tick(12);
  expect(race.phase).toBe('countdown');
});

it('unready cancels loading and a new round clears loads and rejects stale acknowledgements', () => {
  const { tape, tick, ready, loaded } = driver();
  ready(0);
  ready(1);
  tick(0);
  loaded(0);
  tick(1);
  tape.message(1, 'race-ready');
  tick(2);
  expect(race.phase).toBe('lobby');
  tape.message(1, 'race-ready');
  tick(3);
  expect(race.round).toBe(2);
  expect([...race.loaded]).toEqual(Array(12).fill(0));
  loaded(0, 1);
  loaded(1, 3);
  tick(4);
  expect(race.phase).toBe('loading');
  expect([...race.loaded]).toEqual(Array(12).fill(0));
  loaded(0);
  loaded(1);
  tick(5);
  expect(race.phase).toBe('countdown');
});

it('starts at the 20-second loading timeout even with an unacknowledged seat', () => {
  const { tick, ready, loaded } = driver();
  ready(0);
  ready(1);
  tick(7);
  loaded(0);
  tick(7 + TIMES.loading - 1 / 60);
  expect(race.phase).toBe('loading');
  tick(7 + TIMES.loading);
  expect(race.phase).toBe('countdown');
  expect(race.loaded[1]).toBe(0);
});

it('Play Solo starts with one ready player and reaches racing', () => {
  const { tick, ready, loaded } = driver(true);
  ready(0);
  tick(0);
  expect(race.phase).toBe('loading');
  loaded(0);
  tick(1);
  expect(race.phase).toBe('countdown');
  tick(1 + TIMES.countdown);
  expect(race.phase).toBe('racing');
});

it.each([null, {}, { round: '1' }, { round: 1.5 }, { round: NaN }, { round: Infinity }])(
  'rejects an invalid Loaded payload %j',
  (payload) => expect(Loaded.check(payload)).toBe(false),
);
it('accepts finite integer rounds and resets round and loads at init', () => {
  expect(Loaded.check({ round: 1 })).toBe(true);
  expect(Loaded.check({ round: 0 })).toBe(true);
  race.round = 7;
  race.loaded.fill(1);
  boot();
  expect(race.round).toBe(0);
  expect([...race.loaded]).toEqual(Array(12).fill(0));
});
