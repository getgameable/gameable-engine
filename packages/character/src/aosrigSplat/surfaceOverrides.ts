/**
 * One calibrated eye volume in the package rest frame, as pcGazeFrame supplies it.
 *
 * @example
 * const eye: EyeShearVolume = { centre: [0.03, 1.6, 0], radius: 0.014, shear: [0.2, 0, 0] };
 */
export interface EyeShearVolume {
  /** Rest centre in metres, including the package coordinate conversion. */
  readonly centre: readonly [number, number, number];
  /** Effective volume radius (studio rho * eye.radius), metres, positive. */
  readonly radius: number;
  /** Studio shearVector output; no easing, clamping or camera math in the engine. */
  readonly shear: readonly [number, number, number];
}

/**
 * The studio's two eye volumes and reach fade; null at the setter switches them off.
 *
 * @example
 * character.setEyeShear({
 *   left: { centre: [0.03, 1.6, 0], radius: 0.014, shear: [0.2, 0, 0] },
 *   right: { centre: [-0.03, 1.6, 0], radius: 0.014, shear: [0.2, 0, 0] },
 *   fade: [1, 1.35],
 * });
 */
export interface EyeShear {
  readonly left: EyeShearVolume;
  readonly right: EyeShearVolume;
  /** Reach fade in eye radii, increasing. Studio default [1, 1.35]. */
  readonly fade?: readonly [number, number];
}

/** Studio surface inputs, copied at the API boundary; no studio pose math lives here. */
export class SurfaceOverrides {
  /** Header and eye uniforms, then three row-major [A-I | offset] vec4s per skin joint. */
  readonly data: Float32Array;
  /** An explicit frame suppresses procedural eye requests even when its shear is zero. */
  eyeShearSet = false;
  private readonly indices: ReadonlyMap<string, number>;

  /**
   * Allocate the uniform table once, including slots owned by the hair runtime.
   *
   * @param names Skeleton names in skin order.
   * @param slots Total skin slots, including hair.
   */
  constructor(names: readonly string[], slots = names.length) {
    this.data = new Float32Array((5 + slots * 3) * 4);
    this.indices = new Map(names.map((name, i) => [name, i]));
  }

  /**
   * Replace the complete affine override; unnamed joints have zero deltas. Validate before writing.
   *
   * @param names Names matching the supplied blocks.
   * @param affines Row-major delta blocks, or null.
   * @returns Nothing.
   */
  setJointAffines(names: readonly string[], affines: Float32Array | null): void {
    if (affines !== null) {
      if (affines.length !== names.length * 12)
        throw new Error('setJointAffines: expected 12 floats per name ([A-I | offset], row-major)');
      for (let i = 0; i < names.length; i++) {
        if (!this.indices.has(names[i]))
          throw new Error(`setJointAffines: unknown joint ${names[i]}`);
        for (let j = 0; j < i; j++)
          if (names[i] === names[j])
            throw new Error(`setJointAffines: duplicate joint ${names[i]}`);
      }
      for (const value of affines)
        if (!Number.isFinite(value)) throw new Error('setJointAffines: values must be finite');
    }
    this.data.fill(0, 20);
    this.data[0] = 0;
    if (affines === null) return;
    for (let i = 0; i < names.length; i++) {
      const joint = this.indices.get(names[i]);
      if (joint === undefined) throw new Error(`setJointAffines: unknown joint ${names[i]}`);
      const at = 20 + joint * 12;
      for (let k = 0; k < 12; k++) {
        const value = affines[i * 12 + k];
        this.data[at + k] = value;
        // Identity takes exactly the original shader path, including signed zeros.
        if (value !== 0) this.data[0] = 1;
      }
    }
  }
  /**
   * Copy a calibrated gaze frame unchanged; reject invalid input before changing the table.
   *
   * @param frame Calibrated eyes and fade, or null.
   * @returns Nothing.
   */
  setEyeShear(frame: EyeShear | null): void {
    if (frame !== null) {
      for (let k = 0; k < 2; k++) {
        const eye = k === 0 ? frame.left : frame.right;
        if (
          !(Math.fround(eye.radius) > 0) ||
          !Number.isFinite(Math.fround(eye.radius)) ||
          !finiteVector(eye.centre, 3) ||
          !finiteVector(eye.shear, 3)
        )
          throw new Error('setEyeShear: expected finite centre/shear and positive radius');
      }
      if (
        frame.fade &&
        (!finiteVector(frame.fade, 2) || Math.fround(frame.fade[0]) >= Math.fround(frame.fade[1]))
      )
        throw new Error('setEyeShear: fade must be two finite increasing radii');
    }
    this.eyeShearSet = frame !== null;
    this.data.fill(0, 1, 20);
    if (frame === null) return;
    this.data[2] = frame.fade?.[0] ?? 1;
    this.data[3] = frame.fade?.[1] ?? 1.35;
    for (let k = 0; k < 2; k++) {
      const eye = k === 0 ? frame.left : frame.right;
      for (let c = 0; c < 3; c++) {
        this.data[4 + k * 4 + c] = eye.centre[c];
        this.data[12 + k * 4 + c] = eye.shear[c];
        if (eye.shear[c] !== 0) this.data[1] = 1;
      }
      this.data[7 + k * 4] = eye.radius;
    }
  }
}

/**
 * Whether a supplied number survives the GPU's float32 uniform conversion.
 *
 * @param value Supplied scalar.
 * @returns Whether it is representable as a finite float32.
 */
function finiteFloat(value: number): boolean {
  return Number.isFinite(Math.fround(value));
}

/**
 * Validate vector dimensions even for callers outside TypeScript.
 *
 * @param value Supplied vector.
 * @param size Required dimension.
 * @returns Whether every component is a finite GPU scalar.
 */
function finiteVector(value: readonly number[], size: number): boolean {
  return value.length === size && value.every(finiteFloat);
}
