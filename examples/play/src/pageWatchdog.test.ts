import { expect, it, vi } from 'vitest';
import { pageWatchdog } from './pageWatchdog';

it('stops after a foreground stall, reports once, and can be disposed', () => {
  let next!: FrameRequestCallback;
  const clock = {
    requestAnimationFrame: vi.fn((callback: FrameRequestCallback) => {
      next = callback;
      return 1;
    }),
    cancelAnimationFrame: vi.fn(),
  };
  const doc = { hidden: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  const failed = vi.fn<(error: Error) => void>();
  const dispose = pageWatchdog(clock, doc, failed, 250);
  next(0);
  next(16);
  next(300);
  next(600);
  expect(failed).toHaveBeenCalledOnce();
  expect(failed.mock.calls[0][0].message).toContain('stalled');
  dispose();
  expect(clock.cancelAnimationFrame).toHaveBeenCalled();
});

it('does not blame a guest for animation frames suspended in a hidden tab', () => {
  let next!: FrameRequestCallback;
  let visibility!: EventListener;
  const clock = {
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      next = callback;
      return 1;
    },
    cancelAnimationFrame: vi.fn(),
  };
  const doc = {
    hidden: false,
    addEventListener: (_name: string, callback: EventListenerOrEventListenerObject) => {
      visibility = callback as EventListener;
    },
    removeEventListener: vi.fn(),
  };
  const failed = vi.fn<(error: Error) => void>();
  const dispose = pageWatchdog(clock, doc, failed, 250);
  next(0);
  doc.hidden = true;
  visibility(new Event('visibilitychange'));
  next(1000);
  doc.hidden = false;
  visibility(new Event('visibilitychange'));
  next(2000);
  next(2016);
  expect(failed).not.toHaveBeenCalled();
  dispose();
});
