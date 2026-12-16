// The garment tools' own splat renderer is not here (the engine draws the points); this is the one interface of it
// the gaussian layer names (`gaussianLayer.ts`), copied as is.
export interface SplatSource {
  readonly count: number;
  /** 3 per gaussian. */
  readonly centres: Float32Array;
  /** 9 per gaussian: the three world axes, each scaled by its sigma; axis 1 is the one lit as the surface normal. */
  readonly axes: Float32Array;
  /** 4 per gaussian: linear rgb and alpha. */
  readonly colours: Float32Array;
  /** true: the colour is albedo, light it with the scene; false: draw it as captured. */
  readonly relight: boolean;
}
