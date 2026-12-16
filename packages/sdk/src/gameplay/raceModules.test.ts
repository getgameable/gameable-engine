/** Differential tape replay against the frozen definition; no Jolt or browser. */
import { describe, expect, it } from 'vitest';
import {
  BODY_STRIDE,
  RigidBody,
  createGuest,
  type FrameOutput,
  type GameDefinition,
} from '../index';
import {
  createFrameInput,
  createGameConfig,
  createMockHost,
  createPlayersInput,
  press,
} from '@gameable/test-harness';
const referencePath = '../../../../templates/race/src/game';
const { default: reference } = (await import(referencePath)) as { default: GameDefinition };
const modularPath = '../../../../examples/race-modular/src/game';
const { default: modular } = (await import(modularPath)) as { default: GameDefinition };
import { createMatchModule } from './match';
import { createMatchHudModule } from './matchHud';
import { storage } from './internal';
const settingsPath = '../../../../examples/race-modular/settings.json';
const { default: settings } = (await import(settingsPath)) as {
  default: {
    gameplay: {
      characters: string[];
      spawns: number[][];
      match: {
        minPlayers: number;
        soloMinPlayers: number;
        spectatorSpawnZ: number;
        loadingSeconds: number;
        cardSeconds: number;
        countdownSeconds: number;
        limitSeconds: number;
        afterFirstSeconds: number;
        resultsSeconds: number;
      };
    };
  };
};

const authority = '{"net":{"role":"authority","maxPlayers":12}}';
function boot(definition: GameDefinition, options = authority) {
  const host = createMockHost({
    seed: 0x5eed,
    nowMs: () => 0,
    assets: settings.gameplay.characters,
  });
  const guest = createGuest(host, definition);
  guest.init(createGameConfig({ seed: 0x5eedn, fixedHz: 60, options }));
  return guest;
}
function body(entity: number, x: number, y: number, z: number, grounded = true) {
  const row = new Float32Array(BODY_STRIDE);
  row.set([RigidBody.handle[entity], x, y, z, 0, 0, 0, 1]);
  row[14] = grounded ? 1 : 0;
  return row;
}
// Semantics compare emitted models, with scalars added for reliable invalidation removed.
function semantics(out: FrameOutput) {
  return out.commands
    .filter(
      (c) =>
        c.tag === 'set-body-transform' ||
        c.tag === 'send' ||
        c.tag === 'set-player-hud' ||
        c.tag === 'move-character',
    )
    .map((c) => {
      if (c.tag !== 'set-player-hud') return c;
      const model = JSON.parse(c.val.hud) as {
        race: Record<string, unknown> & { sfx: { events: { sequence: number; sound: string }[] } };
      };
      model.race.sfx.events = model.race.sfx.events.filter((event) => event.sequence > 0);
      delete model.race.sequence;
      delete model.race.rosterRevision;
      return { ...c, val: { ...c.val, hud: model } };
    });
}
function replay(definition: GameDefinition, scenario: 'finish' | 'timeout' | 'loading' | 'solo') {
  const guest = boot(
    definition,
    scenario === 'solo'
      ? '{"net":{"role":"authority","maxPlayers":12,"soloRoom":true}}'
      : authority,
  );
  const tape = createPlayersInput(12);
  const result: unknown[] = [];
  const times =
    scenario === 'loading'
      ? [0, 0.01, 0.02, 0.03, 0.04, 20.04, 24.54, 204.54, 212.54]
      : [
          0, 1, 2.5, 3.5, 4.5, 5.5, 5.51, 5.52, 5.53, 5.54, 5.55, 5.56, 5.57, 5.58, 95.57, 103.57,
          103.58,
        ];
  times.forEach((elapsed, frame) => {
    if (frame === 0) {
      tape.join(0);
      tape.message(0, 'race-ready');
      if (scenario !== 'solo') {
        tape.join(1);
        tape.message(1, 'race-ready');
      }
      press(tape.input(0), 'W');
    }
    if (frame === 1) {
      tape.message(0, 'race-loaded', '{"round":0}');
      if (scenario === 'loading') tape.message(1, 'race-ready');
      else {
        tape.message(0, 'race-loaded', '{"round":1}');
        tape.message(1, 'race-loaded', '{"round":1}');
      }
    }
    if (scenario === 'loading' && frame === 2) tape.message(1, 'race-ready');
    if (frame === 6) tape.join(2, 'spectator');
    if (frame === 10 && scenario === 'timeout') tape.leave(1);
    if (frame === 11 && scenario === 'timeout') tape.join(1, 'replacement');
    let bodies: Float32Array | undefined;
    const entity = tape.entityOf(0);
    if (frame === 6) bodies = body(entity, 0, 3.15, -43); // multiple thresholds
    if (frame === 7) bodies = body(entity, 0, -6, -44); // last checkpoint
    if (frame === 8) bodies = body(entity, Math.sin(elapsed * 0.8) * 1.3, 3.15, -34.5); // carry
    if (frame === 9) bodies = body(entity, 0, 3.15, -27); // sweeper knock
    if (frame === 12 && scenario !== 'timeout') bodies = body(entity, 0, 3.15, -69);
    if (frame === 13 && scenario === 'finish') bodies = body(tape.entityOf(2), 0, 3.15, -69); // spectator cannot finish
    const lanes = tape.frame();
    // A held seat has no new player input but retains the entity and readiness.
    if (frame === 4) lanes.players = lanes.players.filter((p) => p.player !== 0);
    const output = structuredClone(
      guest.tick(createFrameInput({ ...lanes, frame, elapsed, ...(bodies ? { bodies } : {}) })),
    );
    tape.observe(output.commands);
    tape.endFrame();
    result.push(semantics(output));
  });
  return result;
}
describe('headless modular race', () => {
  for (const scenario of ['finish', 'timeout', 'loading', 'solo'] as const)
    it(`matches the frozen race: ${scenario}`, () => {
      const expected = replay(reference, scenario);
      expect(replay(modular, scenario)).toEqual(expected);
    });
  it('preserves ascending-seat ties and resets identically on repeated init', () => {
    function run(definition: GameDefinition) {
      const guest = boot(definition),
        tape = createPlayersInput(12),
        outputs: unknown[] = [];
      for (let frame = 0; frame < 4; frame++) {
        if (frame === 0) {
          tape.join(0);
          tape.join(1);
          tape.message(0, 'race-ready');
          tape.message(1, 'race-ready');
        }
        if (frame === 1) {
          tape.message(0, 'race-loaded', '{"round":1}');
          tape.message(1, 'race-loaded', '{"round":1}');
        }
        const bodies =
          frame === 3
            ? new Float32Array([
                ...body(tape.entityOf(0), 0, 3.15, -68),
                ...body(tape.entityOf(1), 0, 3.15, -68),
              ])
            : new Float32Array();
        const out = structuredClone(
          guest.tick(
            createFrameInput({ ...tape.frame(), frame, elapsed: [0, 1, 5.5, 5.6][frame], bodies }),
          ),
        );
        tape.observe(out.commands);
        tape.endFrame();
        outputs.push(semantics(out));
      }
      return outputs;
    }
    expect(run(modular)).toEqual(run(reference));
    expect(run(modular)).toEqual(run(reference));
  });
  it('emits changed roster and private events within one time bucket with stable arrays', () => {
    const match = createMatchModule({
      ...settings.gameplay.match,
      maxPlayers: 12,
      history: 8,
      spawns: settings.gameplay.spawns,
      start: 'all-ready',
      lateJoin: 'spectate-after-loading',
    });
    const hud = createMatchHudModule(match, { namespace: 'race', secondsStep: 0.1 });
    let context: Parameters<typeof hud.system>[0] | undefined;
    const guest = boot({
      ...modular,
      init(ctx) {
        context = ctx;
        match.init(ctx);
        hud.init(ctx);
      },
      systems: [match.system, hud.system],
    });
    const tape = createPlayersInput(12);
    tape.join(0, 'first');
    function tick(frame: number) {
      const out = structuredClone(
        guest.tick(createFrameInput({ ...tape.frame(), frame, elapsed: frame / 1000 })),
      );
      tape.observe(out.commands);
      tape.endFrame();
      return out.commands.filter((c) => c.tag === 'set-player-hud');
    }
    expect(tick(0)).toHaveLength(1);
    expect(tick(1)).toHaveLength(0);
    storage(match).emit(0, 'bump');
    expect(tick(2)).toHaveLength(1);
    const player = context!.players.get(0)!;
    Object.defineProperty(player, 'name', { value: 'renamed' });
    expect(tick(3)).toHaveLength(1);
    expect(tick(4)).toHaveLength(0);
  });
  it('owns independent match lanes and resets snapshot state and cue history in init', () => {
    const options = {
      ...settings.gameplay.match,
      maxPlayers: 12,
      history: 8,
      spawns: settings.gameplay.spawns,
      start: 'all-ready' as const,
      lateJoin: 'spectate-after-loading' as const,
    };
    const first = createMatchModule(options),
      second = createMatchModule(options);
    first.state.phase = 'results';
    first.state.round = 9;
    first.state.place.fill(2);
    first.state.knockUntil.fill(10);
    const privateState = storage(first);
    for (let i = 0; i < 11; i++) privateState.emit(0, 'bump');
    expect(privateState.sounds[0].sequence).toBe(11);
    expect(privateState.sounds[0].events).toHaveLength(8);
    expect(second.state.place[0]).toBe(0);
    expect(storage(second).sounds[0].sequence).toBe(0);
    boot({ init: first.init });
    expect(first.state.phase).toBe('lobby');
    expect(first.state.round).toBe(0);
    expect([...first.state.place, ...first.state.knockUntil]).toEqual(Array(24).fill(0));
    expect(privateState.sounds[0].sequence).toBe(0);
    expect(privateState.sounds[0].events.every((event) => event.sequence === 0)).toBe(true);
  });
});
