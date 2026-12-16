/** Ready checks and private feedback through the real guest, without Jolt. */
import { BODY_STRIDE, RigidBody } from 'gameable';
import { createFrameInput, createPlayersInput } from 'gameable/test';
import { expect, it } from 'vitest';
import { boot, hudOf } from './authority';
import { match } from '../src/modules';

const race = match.state;
function lobby() {
  const { guest } = boot();
  const tape = createPlayersInput(12);
  let frame = 0;
  function tick(elapsed: number, bodies?: Float32Array) {
    const output = guest.tick(
      createFrameInput({ frame: frame++, elapsed, ...tape.frame(), bodies }),
    );
    tape.observe(output.commands);
    tape.endFrame();
    return output;
  }
  return { tape, tick };
}
function at(entity: number, y: number, z: number): Float32Array {
  const row = new Float32Array(BODY_STRIDE);
  row.set([RigidBody.handle[entity], 0, y, z, 0, 0, 0, 1]);
  row[14] = 1;
  return row;
}
it('one ready player and two players with only one ready never start', () => {
  const { tape, tick } = lobby();
  tape.join(0);
  tape.message(0, 'race-ready');
  tick(0);
  tick(30);
  expect(race.phase).toBe('lobby');
  tape.join(1);
  tick(31);
  tick(60);
  expect(race.phase).toBe('lobby');
});
it('both ready start, and an unready or newcomer cancels the loading phase', () => {
  const { tape, tick } = lobby();
  tape.join(0);
  tape.join(1);
  tape.message(0, 'race-ready');
  tape.message(1, 'race-ready');
  tick(0);
  expect(race.phase).toBe('loading');
  tape.message(1, 'race-ready');
  tick(1);
  expect(race.phase).toBe('lobby');
  tape.message(1, 'race-ready');
  tick(2);
  tape.join(2);
  tick(3);
  expect(race.phase).toBe('lobby');
  tape.message(2, 'race-ready');
  tick(4);
  for (let seat = 0; seat < 3; seat += 1)
    tape.message(seat, 'race-loaded', JSON.stringify({ round: race.round }));
  tick(7);
  expect(race.phase).toBe('countdown');
});
it('late spectators cannot place or block results; results reset everyone', () => {
  const { tape, tick } = lobby();
  tape.join(0);
  tape.join(1);
  tape.message(0, 'race-ready');
  tape.message(1, 'race-ready');
  tick(0);
  tape.message(0, 'race-loaded', '{"round":1}');
  tape.message(1, 'race-loaded', '{"round":1}');
  tick(3);
  tick(7.5);
  tape.join(2);
  tick(8);
  expect(race.spectator[2]).toBe(1);
  tick(9, at(race.entity[2], 3.15, -69));
  expect(race.place[2]).toBe(0);
  tick(10, at(race.entity[0], 3.15, -69));
  tick(11, at(race.entity[1], 3.15, -69));
  expect(race.phase).toBe('results');
  tick(19);
  expect(race.phase).toBe('lobby');
  expect([...race.ready]).toEqual(Array(12).fill(0));
  expect([...race.spectator]).toEqual(Array(12).fill(0));
});
it('the roster has readiness and sound history is private to its player', () => {
  const { tape, tick } = lobby();
  tape.join(0);
  tape.join(1);
  tape.message(0, 'race-ready');
  tick(0);
  const output = tick(0.1);
  const huds = output.commands.filter((command) => command.tag === 'set-player-hud');
  expect(huds.length).toBeGreaterThan(0);
  // Packed per-player HUD commands retain each seat's own event history.
  for (const command of huds)
    if (command.tag === 'set-player-hud') {
      const model = hudOf({ hud: command.val.hud }).race;
      expect(model?.roster.map((row) => row.ready)).toEqual([true, false]);
    }
  tape.message(1, 'race-ready');
  tick(2);
  tape.message(0, 'race-loaded', '{"round":1}');
  tape.message(1, 'race-loaded', '{"round":1}');
  tick(5);
  tick(9.5);
  const checkpoint = tick(10, at(race.entity[0], 3.15, -24));
  const finish = tick(11, at(race.entity[0], 3.15, -69));
  for (const [output, sound] of [
    [checkpoint, 'checkpoint'],
    [finish, 'finish'],
  ] as const) {
    const models = output.commands
      .filter((command) => command.tag === 'set-player-hud')
      .map((command) =>
        command.tag === 'set-player-hud' ? hudOf({ hud: command.val.hud }).race : undefined,
      );
    expect(
      models.find((model) => model?.me === 0)?.sfx.events.some((event) => event.sound === sound),
    ).toBe(true);
    expect(
      models
        .find((model) => model?.me === 1)
        ?.sfx.events.some((event) => event.sequence > 0 && event.sound === sound),
    ).toBe(false);
  }
});
it('leaving fewer than two players cancels loading', () => {
  const { tape, tick } = lobby();
  tape.join(0);
  tape.join(1);
  tape.message(0, 'race-ready');
  tape.message(1, 'race-ready');
  tick(0);
  tape.leave(1);
  tick(1);
  expect(race.phase).toBe('lobby');
});
it('returns a fallen lobby player to their start without starting a round', () => {
  const { tape, tick } = lobby();
  tape.join(0);
  tick(0);
  const output = tick(1, at(race.entity[0], -6, -10));
  expect(race.phase).toBe('lobby');
  expect(
    output.commands.some(
      (command) =>
        command.tag === 'set-body-transform' &&
        command.val.teleport &&
        Math.abs(command.val.position.y - 3.15) < 0.001,
    ),
  ).toBe(true);
});
