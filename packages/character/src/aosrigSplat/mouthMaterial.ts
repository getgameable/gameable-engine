/**
 * The linear uniforms of pcMouth.ts's StandardMaterial (PlayCanvas Color.linear is pow(2.2)).
 *
 * @param color The part's sRGB colour.
 * @param specular The part's sRGB specular amount.
 * @returns Separate linear diffuse, emissive and specular values.
 * @example
 * ```ts
 * const tongue = mouthPartLight([0.7, 0.36, 0.38], 0.15);
 * console.log(tongue.emission[0]); // (0.7 * 0.3) ** 2.2
 * ```
 */
export function mouthPartLight(
  color: readonly number[],
  specular: number,
): {
  diffuse: number[];
  emission: number[];
  specular: number;
} {
  return {
    diffuse: color.map((c) => c ** 2.2),
    // pcMouth sets emissive to the sRGB part colour TIMES .3, before StandardMaterial linearises it.
    emission: color.map((c) => (c * 0.3) ** 2.2),
    specular: specular ** 2.2,
  };
}

/**
 * The camera light's linear colour: PlayCanvas linearises colour times intensity when intensity < 1.
 *
 * @example
 * ```ts
 * const red = MOUTH_KEY_LINEAR[0]; // 0.95 ** 2.2
 * ```
 */
export const MOUTH_KEY_LINEAR = [1, 0.97, 0.92].map((c) => (c * 0.95) ** 2.2);
