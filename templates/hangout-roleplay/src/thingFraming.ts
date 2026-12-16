import type { VisitThing } from './visit';

/**
 * Where the camera stands for a thing of this size: back far enough that its longest side fits the frame, a little
 * above its middle, looking at its middle.
 *
 * @param thing Its size (longest side and height, metres).
 * @param fovDeg The camera's vertical field of view.
 * @param aspect The screen's width over its height.
 * @returns The target and the camera's distance and height above the target.
 * @example
 * import { thingFraming } from './thingFraming';
 * const frame = thingFraming({ sizeM: 2, heightM: 1 }, 50, 16 / 9);
 * console.log(frame.distance);
 */
export function thingFraming(
  thing: Pick<VisitThing, 'sizeM' | 'heightM'>,
  fovDeg: number,
  aspect: number,
): { target: [number, number, number]; distance: number; lift: number } {
  const across = Math.max(0.05, thing.sizeM);
  const tall = Math.max(0.05, Math.min(thing.heightM ?? across, across));
  const half = (fovDeg * Math.PI) / 360;
  const fitTall = tall / 2 / Math.tan(half);
  const fitAcross = across / 2 / (Math.tan(half) * Math.max(0.3, aspect));
  const distance = Math.max(fitTall, fitAcross) * 1.35 + across * 0.35;
  return { target: [0, tall / 2, 0], distance, lift: tall * 0.35 };
}
