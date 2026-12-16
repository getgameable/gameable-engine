import { expect, test, type Page } from '@playwright/test';

const fixture = '/examples/race-modular/visual/index.html';
test('fixed course view matches the frozen reference scene', async ({ page }, info) => {
  await page.goto(`${fixture}?reference=1&seed=7`);
  await page.waitForFunction(
    () => (window as unknown as { visual?: { ready: boolean } }).visual?.ready,
  );
  await page.evaluate(() =>
    (window as unknown as { visual: { sceneOnly(): void } }).visual.sceneOnly(),
  );
  const reference = await page.screenshot({ animations: 'disabled' });
  await info.attach('frozen-reference', { body: reference, contentType: 'image/png' });
  await page.goto(`${fixture}?seed=7`);
  await page.waitForFunction(
    () => (window as unknown as { visual?: { ready: boolean } }).visual?.ready,
  );
  await page.evaluate(() =>
    (window as unknown as { visual: { sceneOnly(): void } }).visual.sceneOnly(),
  );
  const modular = await page.screenshot({ animations: 'disabled' });
  await info.attach('modular', { body: modular, contentType: 'image/png' });
  // Decode screenshots in the browser: no platform-specific image dependency.
  const difference = await imageDifference(page, reference, modular);
  expect(difference).toBeLessThan(0.015);
});

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 800, height: 400 },
]) {
  test(`theme, phases, stand-ins and rejoin at ${viewport.width}x${viewport.height}`, async ({
    page,
    browser,
  }, info) => {
    await page.setViewportSize(viewport);
    await page.goto(`${fixture}?seed=7`);
    await page.waitForFunction(
      () => (window as unknown as { visual?: { ready: boolean } }).visual?.ready,
    );
    const referencePage = await browser.newPage({ viewport, reducedMotion: 'reduce' });
    await referencePage.goto(`${fixture}?reference=1&seed=7`);
    await referencePage.waitForFunction(
      () => (window as unknown as { visual?: { ready: boolean } }).visual?.ready,
    );
    for (const phase of ['lobby', 'loading', 'countdown', 'racing', 'results']) {
      await page.evaluate(
        (value) =>
          (window as unknown as { visual: { setPhase(phase: string): void } }).visual.setPhase(
            value,
          ),
        phase,
      );
      await referencePage.evaluate(
        (value) =>
          (window as unknown as { visual: { setPhase(phase: string): void } }).visual.setPhase(
            value,
          ),
        phase,
      );
      const panel = page.locator('.gm-match-panel');
      if (phase !== 'countdown') {
        const box = await panel.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
      }
      if (phase === 'lobby') {
        expect(await panel.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('32px');
        expect(
          await page.locator('.gm-match-hud').evaluate((el) => getComputedStyle(el).fontFamily),
        ).toContain('Titan One');
      }
      const reference = await referencePage.screenshot({ animations: 'disabled' });
      const modular = await page.screenshot({ animations: 'disabled' });
      await info.attach(`${phase}-reference`, { body: reference, contentType: 'image/png' });
      await info.attach(`${phase}`, { body: modular, contentType: 'image/png' });
      expect(await imageDifference(page, reference, modular)).toBeLessThan(0.03);
    }
    await referencePage.close();
    await page.evaluate(() =>
      (window as unknown as { visual: { rejoin(): Promise<void> } }).visual.rejoin(),
    );
    await expect(page.locator('.gm-player-tag')).toHaveCount(12);
    await expect(page.locator('.gm-player-tag:not([hidden])')).toHaveCount(1);
  });
}

async function imageDifference(page: Page, reference: Buffer, modular: Buffer): Promise<number> {
  return page.evaluate(
    async ([a, b]) => {
      const pixels = async (base64: string) => {
        const bitmap = await createImageBitmap(
          await (await fetch(`data:image/png;base64,${base64}`)).blob(),
        );
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      const x = await pixels(a),
        y = await pixels(b);
      let error = 0;
      for (let i = 0; i < x.length; i++) error += Math.abs(x[i] - y[i]);
      return error / x.length / 255;
    },
    [reference.toString('base64'), modular.toString('base64')],
  );
}
