import { expect, it } from 'vitest';
import type { Quality } from '@gameable/core';
import { createSceneDetail, SCENE_DETAIL_DEFAULTS } from './autoDetail.js';
it('applies the tier ceiling through governor options and keeps instances independent', () => {
  const listeners = new Set<() => void>();
  const changed = (): void => {
    for (const listener of listeners) listener();
  };
  const quality = {
    characterBudgetScale: 0.4,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const low = createSceneDetail({ quality: quality as unknown as Quality });
  const high = createSceneDetail();
  const custom = createSceneDetail({
    quality: quality as unknown as Quality,
    maxBudgetPoints: 1_000_000,
  });
  custom.setBudgetPoints(1_000_000);
  expect(custom.budget().points).toBe(104_000);
  custom.dispose();
  low.setBudgetPoints(1_000_000);
  expect(low.budget().points).toBe(SCENE_DETAIL_DEFAULTS.maxBudgetPoints * 0.4);
  expect(high.budget().points).toBe(SCENE_DETAIL_DEFAULTS.budgetPoints);
  quality.characterBudgetScale = 0.7;
  changed();
  low.setBudgetPoints(1_000_000);
  expect(low.budget().points).toBe(SCENE_DETAIL_DEFAULTS.maxBudgetPoints * 0.7);
  quality.characterBudgetScale = 0.4;
  changed();
  expect(low.budget().points).toBe(SCENE_DETAIL_DEFAULTS.maxBudgetPoints * 0.4);
  low.dispose();
  high.dispose();
});
