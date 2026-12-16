import { expect, it } from 'vitest';
import { loadLevel, type LevelFile } from '../../level';
import { createCircuitRace } from '../../../gameplay/circuit/circuitRace';
import { boot } from './testUtils';
import './checkpointVolume';

const gates = ['start', 'turn'];
function validate(props: Record<string, unknown>[], names = gates, init = true) {
  return () =>
    boot({
      init(ctx) {
        const level: LevelFile = {
          format: 1,
          actors: props.map((p, i) => ({
            class: 'CheckpointVolume',
            name: gates[i],
            position: [0, 0, i * 10],
            props: { mode: 'lap', raceId: 'track', order: i, ...p },
          })),
        };
        loadLevel(ctx, level);
        if (init) createCircuitRace({ id: 'track', laps: 2, maxRacers: 2, gates: names }).init(ctx);
      },
    });
}
it('rejects lap gate with no matching initialized race', () => {
  expect(validate([{}, {}], gates, false)).toThrow(/no initialized circuit.*track/);
});
it('rejects gate whose raceId differs from its circuit', () => {
  expect(validate([{}, { raceId: 'other' }])).toThrow(/raceId must match circuit track/);
});
it('rejects lap circuits with fewer than two lap gates', () => {
  expect(validate([{}])).toThrow(/at least 2 gates/);
});
it('rejects duplicate and non-dense lap indices', () => {
  expect(validate([{}, { order: 0 }])).toThrow(/unique and dense/);
  expect(validate([{}, { order: 2 }])).toThrow(/unique and dense/);
  expect(validate([{}, { order: 0.5 }])).toThrow(/unique and dense/);
});
it('rejects names in a different order and omitted lap actors', () => {
  expect(validate([{}, {}], ['turn', 'start'])).toThrow(/listed at order/);
  expect(validate([{}, {}], ['start', 'missing', 'turn'])).toThrow(/list every lap gate/);
});
