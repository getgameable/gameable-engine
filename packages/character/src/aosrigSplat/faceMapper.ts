import { createFittedArkitMap } from '../expression/arkitFitted.js';
import { createArkitToGnmMap } from '../expression/arkitToGnmDefault.js';
import { DEFAULT_BLINK_ROWS } from '../expression/defaultBlinkRows.js';
import type { HeadExtLayout } from '../rig/gnm/gnmPack.js';
import type { AosrigSplatBundle } from './format.js';

// The compute and WebGL skin paths use the same face mapping policy.
export function createBundleFaceMapper(
  bundle: Pick<AosrigSplatBundle, 'faceArkit' | 'blinkRows'>,
  layout: HeadExtLayout,
): ReturnType<typeof createArkitToGnmMap> {
  if (bundle.faceArkit) {
    try {
      return createFittedArkitMap(bundle.faceArkit, layout);
    } catch (error) {
      console.warn(
        'aosrig-splat: the face table does not fit this head; the stopgap plays:',
        error,
      );
    }
  }
  return createArkitToGnmMap(layout, { blinkRows: bundle.blinkRows ?? defaultBlinkRows(layout) });
}

/**
 * Without a face table the stopgap's two lid coefficients only pulse the eye, so a head of the studio
 * basis's width closes it with the basis's own blink rows, whichever page or game loads it.
 *
 * @param layout The head's expression layout.
 * @returns The studio blink rows, or undefined for a head of another width.
 */
function defaultBlinkRows(layout: HeadExtLayout): typeof DEFAULT_BLINK_ROWS | undefined {
  return layout.exprDim === DEFAULT_BLINK_ROWS.left.length ? DEFAULT_BLINK_ROWS : undefined;
}
