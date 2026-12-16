import { expect, it } from 'vitest';
import { createFrameInput, hashFrameOutput } from '@gameable/test-harness';
import { spawnActor } from '../../spawn';
import { possess } from '../../framework/possession';
import { actors } from '../../query';
import { runWorld } from '../world/testHelpers';
import { FlyingPawn } from './FlyingPawn';
import { AIController, moveTo, setFocus, moveStatus } from './AIController';

function boot() {
  return runWorld(
    {
      init(ctx) {
        const pawn = spawnActor(ctx, FlyingPawn, { position: { x: 0, y: 0, z: 0 } });
        const target = spawnActor(ctx, FlyingPawn, { position: { x: 5, y: 2, z: 3 } });
        const ai = spawnActor(ctx, AIController, {
          position: { x: 0, y: 0, z: 0 },
          name: 'replay-ai',
        });
        possess(ctx, ai, pawn);
        moveTo(ctx, ai, target);
        setFocus(ctx, ai, target);
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 19) expect(moveStatus(actors.named('replay-ai')!)).toBe('moving');
          if (ctx.frame === 139) expect(moveStatus(actors.named('replay-ai')!)).toBe('idle');
        },
      ],
    },
    0,
  );
}

it('restores possession, floating velocity, actor targets, move status and focus mid-move', () => {
  const first = boot();
  for (let frame = 0; frame < 20; frame++) first.guest.tick(createFrameInput({ frame }));
  const snapshot = first.guest.snapshot();
  const expected: number[] = [];
  for (let frame = 20; frame < 140; frame++)
    expected.push(hashFrameOutput(first.guest.tick(createFrameInput({ frame }))));
  const second = boot();
  second.guest.restore(snapshot);
  const actual: number[] = [];
  for (let frame = 20; frame < 140; frame++)
    actual.push(hashFrameOutput(second.guest.tick(createFrameInput({ frame }))));
  expect(actual).toEqual(expected);
});
