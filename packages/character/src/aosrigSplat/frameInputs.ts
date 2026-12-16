/**
 * Mutable CPU inputs read by a character's deformation and optional mouth passes.
 *
 * @example
 * const camera: DeformationFrameInputs['camera'] = new Float64Array([0, 0, 2]);
 */
export interface DeformationFrameInputs {
  controls: Float32Array;
  matrices: Float32Array;
  weights: Float32Array;
  axes: Float32Array;
  lipOpen: Float32Array;
  /** Doubles preserve exact camera positions, including changes smaller than a float32 ULP. */
  camera: Float64Array;
  /** Mouth options, camera matrices, object transform and viewport, when a mouth exists. */
  mouth: Float64Array;
  hidden: boolean;
  bandCap: boolean;
  corrective: boolean;
}

const lanes = ['controls', 'matrices', 'weights', 'axes', 'lipOpen', 'camera', 'mouth'] as const;

/**
 * Copies the last dispatched inputs; unchanged frames allocate nothing.
 *
 * @example
 * const zero = new Float32Array(0);
 * const inputs: DeformationFrameInputs = {
 *   controls: zero, matrices: zero, weights: zero, axes: zero, lipOpen: zero,
 *   camera: new Float64Array([0, 0, 2]), mouth: new Float64Array(0),
 *   hidden: false, bandCap: true, corrective: false,
 * };
 * const frames = new FrameInputs(inputs);
 * console.log(frames.changed(inputs)); // true on the first frame
 * console.log(frames.changed(inputs)); // false until an input changes
 */
export class FrameInputs {
  private valid = false;
  private readonly previous: DeformationFrameInputs;

  /** Allocate snapshots once; compare camera position only when deformation reads it. */
  constructor(
    inputs: DeformationFrameInputs,
    private readonly readsCamera = true,
  ) {
    this.previous = {
      controls: inputs.controls.slice(),
      matrices: inputs.matrices.slice(),
      weights: inputs.weights.slice(),
      axes: inputs.axes.slice(),
      lipOpen: inputs.lipOpen.slice(),
      camera: inputs.camera.slice(),
      mouth: inputs.mouth.slice(),
      hidden: inputs.hidden,
      bandCap: inputs.bandCap,
      corrective: inputs.corrective,
    };
  }

  /** Force the next frame to dispatch, for example after compiling its pipelines. */
  invalidate(): void {
    this.valid = false;
  }

  /** Compare exactly and copy every input only when a dispatch is needed. */
  changed(next: DeformationFrameInputs): boolean {
    const previous = this.previous;
    let changed =
      !this.valid ||
      next.hidden !== previous.hidden ||
      next.bandCap !== previous.bandCap ||
      next.corrective !== previous.corrective;
    for (const lane of lanes) {
      const a = previous[lane];
      const b = next[lane];
      if (a.length !== b.length) throw new Error('FrameInputs: input dimensions changed');
      if (lane === 'camera' && !this.readsCamera) continue;
      for (let i = 0; i < a.length && !changed; i++) if (a[i] !== b[i]) changed = true;
    }
    if (!changed) return false;
    for (const lane of lanes) previous[lane].set(next[lane]);
    previous.hidden = next.hidden;
    previous.bandCap = next.bandCap;
    previous.corrective = next.corrective;
    this.valid = true;
    return true;
  }
}
