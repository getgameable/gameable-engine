import { expect, test } from '@playwright/test';
import { TEMPLATE_MODE, TRIVIA_BASE_URL } from './playwright.config';

// The hook is declared by other examples too; use a local structural view so this
// spec can be typechecked with the whole browser suite.
type TriviaWindow = {
  __AOS_READY__?: { mode: string; backend: string };
  __AOS_ERROR__?: string;
};

test('trivia boots, scores a real DOM click and shows question two', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${TRIVIA_BASE_URL}/?test=1`);
  await page.waitForFunction(() => (window as unknown as TriviaWindow).__AOS_READY__);
  expect(
    await page.evaluate(() => (window as unknown as TriviaWindow).__AOS_READY__),
  ).toMatchObject({
    mode: TEMPLATE_MODE,
    backend: 'webgpu',
  });
  await expect(page.getByText('Trivia round', { exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Mars', exact: true }).click();
  await expect(page.getByText('Score 1', { exact: true })).toBeVisible();
  await expect(
    page.getByText('How many sides does a triangle have?', { exact: true }),
  ).toBeVisible();
  // The timer changes with simulation time. Mask its bar for a stable golden,
  // while the rest of question two remains a real rendered screenshot.
  await expect(page).toHaveScreenshot('trivia-question-webgpu.png', {
    mask: [page.getByRole('progressbar')],
  });
  // Question three is answered by dragging a card onto the slot: real pointer
  // events through the host's pointer-capture drag, not a synthetic ui event.
  await page.getByRole('button', { name: 'Three', exact: true }).click();
  await expect(page.getByText('Score 2', { exact: true })).toBeVisible();
  const ocean = page.getByText('Drag the largest ocean into the answer slot.', { exact: true });
  await expect(ocean).toBeVisible();
  const card = page.getByText('Pacific', { exact: true });
  const slot = page.getByText('Drop answer here', { exact: true });
  const from = await card.boundingBox();
  const to = await slot.boundingBox();
  if (from === null || to === null) throw new Error('the drag card or the slot is not laid out');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 20, from.y + from.height / 2 + 20, { steps: 5 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(page.getByText('Score 3', { exact: true })).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as TriviaWindow).__AOS_ERROR__),
  ).toBeUndefined();
  expect(errors).toEqual([]);
});

test.describe('touch', () => {
  test.use({ hasTouch: true });
  test('taps Play and opens the first question', async ({ page }) => {
    await page.goto(`${TRIVIA_BASE_URL}/?test=1`);
    await page.waitForFunction(() => (window as unknown as TriviaWindow).__AOS_READY__);
    await page.getByRole('button', { name: 'Play', exact: true }).tap();
    await expect(
      page.getByText('Which planet is known as the Red Planet?', { exact: true }),
    ).toBeVisible();
  });
});
