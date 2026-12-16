import { expect, it } from 'vitest';
import { spawnActor } from '../../spawn';
import { CharacterActor } from './CharacterActor';
import { runScene } from './testSupport';

it('spawns a character controller and bundle and applies a named clip once', () => {
  const run = runScene({
    init(ctx) {
      spawnActor(ctx, CharacterActor, {
        position: { x: 1, y: 0, z: 2 },
        props: { character: 'guide', animation: 'wave' },
      });
    },
  });
  const cmds = run.outputs[0].commands;
  expect(cmds.find((c) => c.tag === 'add-body')?.val).toMatchObject({ kind: 'character' });
  expect(cmds.filter((c) => c.tag === 'spawn-character')).toHaveLength(1);
  expect(cmds.find((c) => c.tag === 'set-character-state')?.val).toMatchObject({
    state: 'idle',
    velocity: { x: 0, y: 0, z: 0 },
  });
  expect(cmds.find((c) => c.tag === 'set-clip-weights')?.val).toMatchObject({
    clips: ['wave'],
    weights: new Float32Array([1]),
  });
  expect(run.outputs[1].commands).toEqual([]);
  expect(run.host.warnings()).toEqual([]);
});

it('keeps the default idle without an override and handles unknown bundles', () => {
  const run = runScene({
    init(ctx) {
      for (const character of ['guide', '', 'missing'])
        spawnActor(ctx, CharacterActor, { position: { x: 0, y: 0, z: 0 }, props: { character } });
    },
  });
  expect(run.outputs[0].commands.filter((c) => c.tag === 'spawn-character')).toHaveLength(1);
  expect(run.outputs[0].commands.filter((c) => c.tag === 'set-clip-weights')).toHaveLength(0);
  expect(run.host.warnings()).toHaveLength(1);
  expect(run.outputs[0].commands.filter((c) => c.tag === 'set-character-state')).toHaveLength(1);
});
