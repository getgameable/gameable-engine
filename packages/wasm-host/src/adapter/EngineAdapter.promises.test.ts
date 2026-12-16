import { describe, expect, it } from 'vitest';
import { NullEngineAdapter } from './EngineAdapter';

describe('NullEngineAdapter public promises', () => {
  it('records in order by reference, filters by name, and resets calls and transform count', () => {
    const adapter = NullEngineAdapter();
    expect(adapter.appliesLocal).toBe(true);
    expect(NullEngineAdapter({ appliesLocal: false }).appliesLocal).toBe(false);
    const position = { x: 1, y: 2, z: 3 };
    const rotation = { x: 0, y: 0, z: 0, w: 1 };
    adapter.setListener(position, rotation, position);
    adapter.applyTransforms(new Float32Array(24), 1);
    expect(adapter.calls.map((call) => call.method)).toEqual(['setListener', 'applyTransforms']);
    expect(adapter.by('setListener')).toEqual([adapter.calls[0]]);
    expect(adapter.calls[0].args[0]).toBe(position);
    position.x = 8;
    expect(adapter.calls[0].args[0]).toEqual({ x: 8, y: 2, z: 3 });
    expect(adapter.lastTransformCount).toBe(1);
    adapter.reset();
    expect(adapter.calls).toEqual([]);
    expect(adapter.lastTransformCount).toBe(0);
  });
});
