import { Group } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { markSplatFree } from './splatFree.js';

describe('markSplatFree', () => {
  it('leaves a model unmarked unless the game asks', () => {
    const fitted = new Group();
    expect(markSplatFree(fitted, false)).toBe(false);
    expect(fitted.userData.splatFree).toBeUndefined();
  });

  it('marks a model the splat layer need not walk below when asked', () => {
    const fitted = new Group();
    expect(markSplatFree(fitted, true)).toBe(true);
    expect(fitted.userData.splatFree).toBe(true);
  });
});
