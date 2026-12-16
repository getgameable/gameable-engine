import { expect, it } from 'vitest';
import { press, simulate } from '@gameable/test-harness';
import { Interactable, interactionNotice } from './interactable';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { boot } from './testUtils';
import type { ActorHandle } from '../../types';

it('selects the nearest in-cone target, rejects behind and disabled actors, and honors once', () => {
  const used: string[] = [];
  let nearest!: ActorHandle;
  const cls = defineActor('InteractiveTest', {
    ...Interactable.spec,
    onInteract(self) {
      used.push(self.name);
    },
  });
  const env = boot({
    init(ctx) {
      spawnActor(ctx, cls, { position: { x: 0, y: 0, z: 1 }, name: 'behind' });
      spawnActor(ctx, cls, {
        position: { x: 0, y: 0, z: -0.2 },
        name: 'disabled',
        props: { enabled: false },
      });
      nearest = spawnActor(ctx, cls, {
        position: { x: 0, y: 0, z: -1 },
        name: 'nearest',
        props: { once: true, prompt: 'Use nearest' },
      });
      spawnActor(ctx, cls, { position: { x: 0, y: 0, z: -1.5 }, name: 'farther' });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 2) destroyActor(ctx, nearest);
      },
    ],
  });
  const result = simulate(env.guest, {
    frames: 4,
    script(frame, input) {
      if (frame === 0 || frame === 2) press(input, 'E');
    },
  });
  expect(used).toEqual(['nearest', 'farther']);
  expect(result.hud[0].json).toContain('Use nearest');
});
it('supports a different action and rejects vertical separation', () => {
  let calls = 0;
  const cls = defineActor('AlternateUse', {
    ...Interactable.spec,
    onInteract() {
      calls++;
    },
  });
  const env = boot({
    init(ctx) {
      spawnActor(ctx, cls, { position: { x: 0, y: 3, z: -0.5 }, props: { action: 'F' } });
      spawnActor(ctx, cls, { position: { x: 0, y: 0, z: -1 }, props: { action: 'F' } });
    },
  });
  simulate(env.guest, {
    frames: 2,
    script(frame, input) {
      press(input, frame === 0 ? 'E' : 'F');
    },
  });
  expect(calls).toBe(1);
});
it('clears the prompt when the last interactable is destroyed', () => {
  let target!: ActorHandle;
  const env = boot({
    init(ctx) {
      target = spawnActor(ctx, Interactable, { position: { x: 0, y: 0, z: -1 } });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) destroyActor(ctx, target);
      },
    ],
  });
  const result = env.run(2);
  expect(result.hud.at(-1)?.json).toContain('"prompt":""');
});
it('selects and publishes a separate prompt for each room seat, including the highest seat id', () => {
  const used: number[] = [];
  const cls = defineActor('RoomInteract', {
    ...Interactable.spec,
    onInteract(_self, who, ctx) {
      used.push(ctx.players.list.find((p) => p.entity === who)?.id ?? -1);
    },
  });
  const env = boot(
    {
      player: { prefab: prefab({}), spawn: (seat) => ({ x: seat * 10, y: 0, z: 0 }) },
      init(ctx) {
        spawnActor(ctx, cls, { position: { x: 10, y: 0, z: -1 }, props: { prompt: 'seat one' } });
        spawnActor(ctx, cls, { position: { x: 20, y: 0, z: -1 }, props: { prompt: 'seat two' } });
      },
    },
    { authority: true },
  );
  const one = createInputState(),
    two = createInputState();
  press(two, 'E');
  let huds = 0;
  simulate(env.guest, {
    frames: 1,
    script() {
      return {
        players: [
          { player: 1, seq: 0, input: one },
          { player: 2, seq: 0, input: two },
        ],
        events: [
          { tag: 'player-joined', val: { player: 1, name: 'one' } },
          { tag: 'player-joined', val: { player: 2, name: 'two' } },
        ],
      };
    },
    onOutput(_frame, out) {
      huds = out.commands.filter((c) => c.tag === 'set-player-hud').length;
    },
  });
  expect(used).toEqual([2]);
  expect(huds).toBe(2);
});
import { createInputState } from '@gameable/test-harness';
import { prefab } from '../../../prefab';

it('uses generic per-player prompt eligibility and preserves notices after interaction', () => {
  const used: string[] = [];
  const cls = defineActor('PromptHookTest', {
    ...Interactable.spec,
    interactPrompt(self, seat) {
      return self.name === 'hidden' ? null : `${self.props.prompt} ${String(seat)}`;
    },
    onInteract(self, _who, ctx) {
      used.push(self.name);
      self.props.prompt = 'Activated';
      interactionNotice(ctx, 0, 'Signal sent');
    },
  });
  const env = boot({
    init(ctx) {
      spawnActor(ctx, cls, { position: { x: 0, y: 0, z: -0.5 }, name: 'hidden' });
      spawnActor(ctx, cls, { position: { x: 0, y: 0, z: -1 }, name: 'visible' });
    },
  });
  const result = simulate(env.guest, {
    frames: 3,
    script(frame, input) {
      if (frame === 0) press(input, 'E');
    },
  });
  expect(used).toEqual(['visible']);
  expect(result.hud.length).toBeGreaterThan(0);
  for (const hud of result.hud)
    expect(JSON.parse(hud.json)).toMatchObject({
      text: { prompt: 'Activated 0', message: 'Signal sent' },
    });
});

it.each(['keyboard', 'gamepad', 'touch'])(
  'supports declared interaction actions from %s',
  (device) => {
    let calls = 0;
    const cls = defineActor('NamedUse' + device, {
      ...Interactable.spec,
      onInteract() {
        calls++;
      },
    });
    const env = boot({
      actions: { use: { keys: ['E'], gamepad: [0], touch: 'button:USE' } },
      init(ctx) {
        spawnActor(ctx, cls, { position: { x: 0, y: 0, z: -1 }, props: { action: 'use' } });
      },
    });
    simulate(env.guest, {
      frames: 2,
      script(frame, input) {
        if (frame !== 0) {
          for (const pad of input.gamepads) pad.pressed = 0;
          return;
        }
        if (device === 'gamepad')
          input.gamepads = [
            { index: 0, connected: true, buttons: 1, pressed: 1, released: 0, axes: [] },
          ];
        else press(input, device === 'touch' ? 'TouchButton0' : 'E');
      },
    });
    expect(calls).toBe(1);
  },
);
