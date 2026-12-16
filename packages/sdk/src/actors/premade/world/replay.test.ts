import { expect, it } from 'vitest';
import { createGuest } from '../../../runtime';
import { defineGame } from '../../../defineGame';
import { prefab } from '../../../prefab';
import {
  createMockHost,
  createGameConfig,
  createFrameInput,
  simulate,
} from '@gameable/test-harness';
import { spawnActor } from '../../spawn';
import { actors } from '../../query';
import { LevelSettings } from './LevelSettings';
import { PlayerStart } from './PlayerStart';
import { DamageVolume } from './DamageVolume';
import { PhysicsVolume } from './PhysicsVolume';
import { TriggerBox } from './TriggerBox';
import { onTrigger } from './onTrigger';
import { respawnPlayer, setRespawnPoint } from './respawnPlayer';
it('world group replay restores interval timers, checkpoints, sizes and overlap state', () => {
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 64 },
      player: { prefab: prefab({ health: 100 }), spawn: 'playerStart' },
      init(ctx) {
        spawnActor(ctx, LevelSettings, {
          position: { x: 0, y: 0, z: 0 },
          props: { killHeight: -100 },
        });
        spawnActor(ctx, PlayerStart, { position: { x: 0, y: 0, z: 0 } });
        spawnActor(ctx, DamageVolume, {
          position: { x: 0, y: 0, z: 0 },
          props: { interval: 2 / 60 },
        });
        spawnActor(ctx, PhysicsVolume, { position: { x: 0, y: 0, z: 0 } });
        spawnActor(ctx, TriggerBox, {
          name: 'gate',
          position: { x: 0, y: 0, z: 0 },
          props: { halfExtents: [4, 2, 1] },
        });
        onTrigger(ctx, 'gate', { enter: () => {} });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) setRespawnPoint(ctx.player, { x: 3, y: 0, z: 0 }, 1);
          if (ctx.frame === 4) respawnPlayer(ctx, ctx.player);
          ctx.hud.set({ actors: actors.all().length });
        },
      ],
    }),
  );
  guest.init(createGameConfig());
  simulate(guest, { frames: 3 });
  const saved = guest.snapshot();
  const hashes = [];
  for (let frame = 3; frame < 7; frame++)
    hashes.push(JSON.stringify(guest.tick(createFrameInput({ frame }))));
  guest.restore(saved);
  const replay = [];
  for (let frame = 3; frame < 7; frame++)
    replay.push(JSON.stringify(guest.tick(createFrameInput({ frame }))));
  expect(replay).toEqual(hashes);
  expect(host.log_).toEqual([]);
});
