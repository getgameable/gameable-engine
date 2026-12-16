import { expect, test, type Page } from '@playwright/test';
import type { SurfaceCase, SurfaceResult } from './surface-overrides.js';

// These values are binary-exact affine deltas; no skeleton or exporter math is being reimplemented.
const affines = [1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 2, 0, 0, 1, 0];
const eyes = {
  left: { centre: [0, 0, 0] as const, radius: 1, shear: [0.5, 0, 0] as const },
  right: { centre: [3, 0, 0] as const, radius: 0.5, shear: [0, 0.2, 0] as const },
  fade: [10, 20] as const,
};

async function run(page: Page, input: SurfaceCase): Promise<SurfaceResult> {
  return page.evaluate(async (value) => window.surfaceCase(value), input);
}
function near(actual: readonly number[], expected: readonly number[]): void {
  expect(actual.length).toBe(expected.length);
  actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i]!, 5));
}

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/compute/surface-overrides.html');
  await page.waitForFunction(() => typeof window.surfaceCase === 'function');
});

for (const path of ['tsl', 'wgsl'] as const) {
  test(`${path}: default, identity affine, zero shear and reset are bit-identical`, async ({
    page,
  }) => {
    const baseline = await run(page, { path });
    expect(await run(page, { path, affines: Array<number>(24).fill(0) })).toEqual(baseline);
    expect(
      await run(page, {
        path,
        eyes: {
          ...eyes,
          left: { ...eyes.left, shear: [0, 0, 0] },
          right: { ...eyes.right, shear: [0, 0, 0] },
        },
      }),
    ).toEqual(baseline);
    expect(await run(page, { path, affines, eyes, clear: true })).toEqual(baseline);
  });

  test(`${path}: weighted affine moves a known row and its covariance as pcSkinTune`, async ({
    page,
  }) => {
    const result = await run(page, { path, affines });
    near(result.centre, [0.875, 1.5, 0, 1]);
    near(result.covariance, [2.125, 0.75, 0, 1, 0, 3.0625]);
  });

  test(`${path}: a surface shear keeps the studio's SH rotation basis`, async ({ page }) => {
    // A y shear about this row leaves its centre still; only covariance changes.
    const delta = [0, 0, 0, 0, 0.5, 0, 0, -0.25, 0, 0, 0, 0];
    const input = { path, sh: [1, 0, 0] };
    const baseline = await run(page, input);
    const tuned = await run(page, { ...input, affines: [...delta, ...delta] });
    expect(tuned.centre).toEqual(baseline.centre);
    expect(tuned.color).toEqual(baseline.color);
    near(tuned.covariance, [1, 0.5, 0, 1.25, 0, 1]);
  });

  test(`${path}: eye shear and its Jacobian match gmGazeCenter/gmGazeCov`, async ({ page }) => {
    const result = await run(page, { path, eyes });
    near(result.centre, [0.75, 0, 0, 1]);
    near(result.covariance, [0.25, 0, 0, 1, 0, 1]);
    const right = await run(page, { path, centre: [3, 0.25, 0], eyes });
    near(right.centre, [3, 0.3, 0, 1]);
    near(right.covariance, [1, 0, 0, 0.64, 0, 1]);
    const centre = await run(page, { path, centre: [0, 0, 0], eyes });
    near(centre.centre, [0.5, 0, 0, 1]);
    near(centre.covariance, [1, 0, 0, 1, 0, 1]);
    const outside = { path, centre: [5, 0, 0] as [number, number, number] };
    expect(await run(page, { ...outside, eyes })).toEqual(await run(page, outside));
  });

  test(`${path}: gaze then tune then posed skin, with calibrated reach fade`, async ({ page }) => {
    const combined = await run(page, { path, affines, eyes });
    near(combined.centre, [1.1875, 1.5, 0, 1]);
    near(combined.covariance, [0.953125, 0.75, 0, 1, 0, 3.0625]);
    // Rotate +90 degrees about z and translate (1,2,3); the eye travels with the head.
    const skin = [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1];
    const posed = await run(page, { path, skin, eyes: { ...eyes, fade: [1, 1.35] } });
    near(posed.centre, [1, 2.75, 3, 1]);
    near(posed.covariance, [1, 0, 0, 0.25, 0, 1]);
    // reach=1.5, carried=0.25 -> alpha=1-smoothstep(.1,.3,.25)=.15625, packed as 40.
    expect(posed.color[0]! >>> 24).toBe(40);
  });
}
