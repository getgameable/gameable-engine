import { expect, it } from 'vitest';
import { spawnActor } from '../../spawn';
import { actors } from '../../query';
import { TargetPoint } from './TargetPoint';
import { runWorld } from './testHelpers';
it('TargetPoint is a named marker with tag props and no body', () => {
  const run = runWorld({
    init(ctx) {
      const a = spawnActor(ctx, TargetPoint, {
        name: 'goal',
        position: { x: 1, y: 2, z: 3 },
        props: { tag: 'route' },
      });
      expect(actors.named('goal')).toBe(a);
      expect(actors.withTag('route')).toEqual([a]);
      expect(a.props.tag).toBe('route');
      expect(a.position.y).toBe(2);
    },
  });
  expect(run.result.commandTags.flat()).not.toContain('add-body');
  expect(run.host.log_).toEqual([]);
});
