import { afterEach, expect, it, vi } from 'vitest';
import { createCameraFade } from './cameraFade';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('ignores old payloads, filters the local seat, draws and disposes the overlay', () => {
  const element = { dataset: {}, style: {} as Record<string, string>, remove: vi.fn<() => void>() };
  const createElement = vi.fn<() => typeof element>(() => element);
  const append = vi.fn<(...nodes: unknown[]) => void>();
  vi.stubGlobal('document', { createElement });
  const overlay = createCameraFade({ append });
  overlay.set(undefined, 0);
  overlay.set([{ seat: 1, r: 1, g: 0, b: 0, alpha: 1 }], 0);
  expect(createElement).not.toHaveBeenCalled();
  overlay.set([{ seat: 2, r: 0.5, g: 1, b: 0, alpha: 0.75 }], 2);
  expect(append).toHaveBeenCalledWith(element);
  expect(element.style.backgroundColor).toBe('rgb(128, 255, 0)');
  expect(element.style.opacity).toBe('0.75');
  expect(element.style.pointerEvents).toBe('none');
  overlay.set([], 2);
  expect(element.style.opacity).toBe('0');
  overlay.set(undefined, 2);
  expect(element.style.opacity).toBe('0');
  overlay.dispose();
  expect(element.remove).toHaveBeenCalledOnce();
});

it('supports headless fades and rejects malformed channel values', () => {
  vi.stubGlobal('document', undefined);
  const overlay = createCameraFade();
  expect(() => {
    overlay.set([{ seat: 0, r: 1, g: 0, b: 0, alpha: 1 }], 0);
  }).not.toThrow();
  expect(() => {
    overlay.set([{ seat: 0, r: NaN, g: 0, b: 0, alpha: 1 }], 0);
  }).not.toThrow();
  overlay.dispose();
});
