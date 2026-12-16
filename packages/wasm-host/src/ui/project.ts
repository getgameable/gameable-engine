/**
 * Project a world point through a column-major view-projection matrix into CSS pixels.
 * Writes into the caller's scratch object; points behind the camera leave it unchanged.
 *
 * @param viewProjection Column-major 4x4 view-projection matrix.
 * @param x World x.
 * @param y World y.
 * @param z World z.
 * @param width View width in CSS pixels.
 * @param height View height in CSS pixels.
 * @param out Reusable output point.
 * @param out.x Receives the horizontal coordinate in CSS pixels.
 * @param out.y Receives the vertical coordinate in CSS pixels.
 * @returns False when clip w is nonpositive, otherwise true.
 *
 * @example
 * ```ts
 * import { projectToScreen } from 'gameable/host';
 * const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
 * const point = { x: 0, y: 0 };
 * projectToScreen(matrix, 0, 0, 0, 800, 600, point);
 * console.log(point); // { x: 400, y: 300 }
 * ```
 */
export function projectToScreen(
  viewProjection: ArrayLike<number>,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  out: { x: number; y: number },
): boolean {
  const w =
    viewProjection[3] * x + viewProjection[7] * y + viewProjection[11] * z + viewProjection[15];
  if (w <= 0) return false;
  const clipX =
    viewProjection[0] * x + viewProjection[4] * y + viewProjection[8] * z + viewProjection[12];
  const clipY =
    viewProjection[1] * x + viewProjection[5] * y + viewProjection[9] * z + viewProjection[13];
  out.x = ((clipX / w + 1) * width) / 2;
  out.y = ((1 - clipY / w) * height) / 2;
  return true;
}
