/**
 * Report a long foreground animation-frame stall once the page can render again.
 * A main-thread infinite loop cannot be interrupted by any page callback.
 *
 * @param window The page clock and animation scheduler.
 * @param document Page visibility (background tabs intentionally stop RAF).
 * @param failed Stops the engine and presents its error screen.
 * @param deadlineMs Longest allowed foreground stall, default 2000 ms.
 * @returns Removes the detector.
 */
export function pageWatchdog(
  window: Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'>,
  document: {
    readonly hidden: boolean;
    addEventListener(type: 'visibilitychange', listener: () => void): void;
    removeEventListener(type: 'visibilitychange', listener: () => void): void;
  },
  failed: (error: Error) => void,
  deadlineMs = 2000,
): () => void {
  let last: number | undefined;
  let stopped = false;
  let handle = 0;
  const reset = () => {
    last = undefined;
  };
  const frame = (now: number) => {
    if (stopped) return;
    if (!document.hidden && last !== undefined && now - last > deadlineMs) {
      stopped = true;
      document.removeEventListener('visibilitychange', reset);
      failed(new Error(`Game stalled for ${String(Math.round(now - last))} ms`));
      return;
    }
    last = document.hidden ? undefined : now;
    handle = window.requestAnimationFrame(frame);
  };
  document.addEventListener('visibilitychange', reset);
  handle = window.requestAnimationFrame(frame);
  return () => {
    stopped = true;
    window.cancelAnimationFrame(handle);
    document.removeEventListener('visibilitychange', reset);
  };
}
