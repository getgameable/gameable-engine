import { expect, it } from 'vitest';
import { createFrameInput, hashFrameOutput } from '@gameable/test-harness';
import { actors } from '../../query';
import { spawnActor } from '../../spawn';
import { CameraActor, activateCamera, deactivateCamera } from './CameraActor';
import { AmbientSound, playAmbientSound, stopAmbientSound } from './AmbientSound';
import { MeshActor } from './MeshActor';
import { CharacterActor } from './CharacterActor';
import { PointLight } from './PointLight';
import { SpotLight } from './SpotLight';
import { DirectionalLight } from './DirectionalLight';
import { WorldText } from './WorldText';
import { runScene } from './testSupport';

function makeRun() {
  return runScene(
    {
      init(ctx) {
        const position = { x: 1, y: 2, z: 3 };
        spawnActor(ctx, MeshActor, {
          position,
          props: { asset: 'crate', collision: 'block', scale: [2, 2, 2] },
        });
        spawnActor(ctx, CharacterActor, {
          position,
          props: { character: 'guide', animation: 'idle' },
        });
        spawnActor(ctx, AmbientSound, { position, props: { sound: 'wind' } });
        spawnActor(ctx, CameraActor, { position, props: { activateOnStart: true } });
        spawnActor(ctx, PointLight, { position });
        spawnActor(ctx, SpotLight, { position });
        spawnActor(ctx, DirectionalLight, { position });
        spawnActor(ctx, WorldText, { position });
      },
      systems: [
        (ctx) => {
          const camera = actors.ofClass(CameraActor)[0];
          const sound = actors.ofClass(AmbientSound)[0];
          if (ctx.frame === 2) {
            deactivateCamera(ctx);
            stopAmbientSound(ctx, sound);
          }
          if (ctx.frame === 3) {
            activateCamera(ctx, camera);
            playAmbientSound(ctx, sound);
          }
        },
      ],
    },
    1,
  );
}

it('replays the scene group deterministically and restores camera selection and playback into a fresh guest', () => {
  const first = makeRun();
  const saved = first.guest.snapshot();
  const hashes = [];
  for (let frame = 1; frame < 6; frame++)
    hashes.push(hashFrameOutput(first.guest.tick(createFrameInput({ frame }))));
  const second = makeRun();
  expect(second.result.hashes).toEqual(first.result.hashes);
  second.guest.restore(saved);
  const replay = [];
  for (let frame = 1; frame < 6; frame++)
    replay.push(hashFrameOutput(second.guest.tick(createFrameInput({ frame }))));
  expect(replay).toEqual(hashes);
  expect(second.host.warnings()).toHaveLength(2);
});
