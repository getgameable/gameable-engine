// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { installSfx } from '../src/sfx';

afterEach(() => { vi.unstubAllGlobals(); });

it('removes both gesture listeners and closes the session audio context', async () => {
  const resume = vi.fn(() => Promise.resolve());
  const close = vi.fn(() => Promise.resolve());
  const context = { state: 'suspended', resume, close };
  const constructor = vi.fn(function () { return context; });
  vi.stubGlobal('AudioContext', constructor);
  const dispose = installSfx();
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
  expect(constructor).toHaveBeenCalledTimes(1);
  expect(resume).toHaveBeenCalledTimes(1);
  await dispose();
  expect(close).toHaveBeenCalledTimes(1);
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
  window.dispatchEvent(new Event('pointerdown'));
  expect(constructor).toHaveBeenCalledTimes(1);
  expect(resume).toHaveBeenCalledTimes(1);
});
