/**
 * The wait, as the page's own code drives it once it is in (the first script, src/wait/first.ts, has had the cloud up
 * since the page's first moment). The page tells it three things, and nothing of the character waits for it:
 *
 * - the ring's number: the loading order's own count of the character's files (`onProgress`);
 * - the camera the page draws through, so the cloud is where the character will be seen;
 * - that it can go: the moment the character's first copy is on screen (the still figure the engine draws from the
 *   first part of the points, `loading.stillFirst`), or all of the character where that comes first, a thing shown
 *   instead, or a failure. The cloud fades out over what is there.
 */
import { expectedCharacter } from './numbers';
import type { VisitWait } from './first';

/** What the page draws through. */
export interface WaitView {
  camera: {
    matrixWorldInverse: { elements: ArrayLike<number> };
    projectionMatrix: { elements: ArrayLike<number> };
  };
}

/** The page's side of the wait. */
export interface PageWait {
  /** How much of the character's files has come. */
  progress(loaded: number, total: number): void;
  /**
   * The camera the page draws through now: called before every frame is drawn.
   *
   * @param view The page's camera, once it draws.
   */
  see(view?: WaitView): void;
  /** Something of the character is on screen, a thing is shown instead, or it could not be drawn: the cloud goes. */
  letGo(): void;
  /** His first copy is on screen, not yet ready: soft under the thinner cloud, the ring counting on. */
  soften(): void;
  /** Whether the wait is over, or there was none on this page. */
  readonly over: boolean;
}

/**
 * The page's side of the wait.
 *
 * @param wait The wait the first script started; null where it did not run (the page loads as it did before one).
 * @param figure The character's soles and the top of his hair from the lookup, metres; null when it names none.
 * @returns What the page's code calls.
 */
export function createPageWait(
  wait: VisitWait | null,
  figure: { bottom: number; top: number } | null,
): PageWait {
  if (wait && figure) wait.expect(expectedCharacter(figure.bottom, figure.top));
  return {
    get over() {
      return !wait || wait.over;
    },
    progress(loaded, total) {
      // 99 until something of him is on screen, as the page's bar always counted
      if (wait && total > 0) wait.progress(Math.min(0.99, loaded / total));
    },
    see(view) {
      if (!wait || wait.over || !view) return;
      wait.camera(view.camera.matrixWorldInverse.elements, view.camera.projectionMatrix.elements);
    },
    letGo() {
      wait?.letGo();
    },
    soften() {
      if (wait && !wait.over) wait.soften();
    },
  };
}
