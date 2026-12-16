import { afterEach, expect, it, vi } from 'vitest';
import { emitDiagnostic } from './diagnostic';

afterEach(() => vi.unstubAllGlobals());

const detail = {
  code: 'GAMEABLE_TEST',
  severity: 'error' as const,
  phase: 'runtime' as const,
  source: '@gameable/test',
  message: 'A test problem.',
};

it('does nothing without a window event target or CustomEvent', () => {
  vi.stubGlobal('dispatchEvent', undefined);
  expect(() => {
    emitDiagnostic(detail);
  }).not.toThrow();
  const dispatch = vi.fn();
  vi.stubGlobal('dispatchEvent', dispatch);
  vi.stubGlobal('CustomEvent', undefined);
  expect(() => {
    emitDiagnostic(detail);
  }).not.toThrow();
  expect(dispatch).not.toHaveBeenCalled();
});

it('dispatches the diagnostic as a CustomEvent on the window target', () => {
  const target = new EventTarget();
  const listener = vi.fn();
  target.addEventListener('gameable:diagnostic', listener);
  vi.stubGlobal('dispatchEvent', target.dispatchEvent.bind(target));
  emitDiagnostic(detail);
  expect(listener).toHaveBeenCalledOnce();
  const event = listener.mock.calls[0][0] as CustomEvent;
  expect(event).toBeInstanceOf(CustomEvent);
  expect(event.type).toBe('gameable:diagnostic');
  expect(event.detail).toBe(detail);
});

it('never replaces an original failure when reporting fails', () => {
  vi.stubGlobal('dispatchEvent', () => {
    throw new Error('broken target');
  });
  expect(() => {
    emitDiagnostic(detail);
  }).not.toThrow();
  vi.stubGlobal(
    'CustomEvent',
    class extends Event {
      constructor() {
        super('broken');
        throw new Error('broken event');
      }
    },
  );
  expect(() => {
    emitDiagnostic(detail);
  }).not.toThrow();
});
