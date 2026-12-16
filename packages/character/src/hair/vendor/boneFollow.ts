/**
 * The hook between the hair and the splat renderer, cut out of garmentTesting web/src/gaussians/capturedSplats.ts
 * (tools/sync_from_garmentTesting.py). HairSim implements BoneFollow; the renderer appends its `mats` as extra bones
 * after the rig's and skins `idx`'s gaussians with `joints` / `weights` instead of their own (see README).
 */

/** Gaussians of a BoneSplatSource that ride their own transforms (BoneSplatSource.setFollow). */
export interface BoneFollow {
  readonly idx: Int32Array;
  /** 12 per SLOT: the rows of its 3x4 (bind frame -> world), as the bones'. Without `joints`: one slot per gaussian of idx. */
  readonly mats: Float32Array;
  /**
   * SLOTTED (hair/hairSim.ts): 4 per gaussian of idx, the slots (into `mats`) it blends with `weights` (4 per gaussian),
   * as a bone's joints and weights: a few hundred strand bones carry 70k gaussians. Absent: gaussian k rides slot k alone.
   */
  readonly joints?: ArrayLike<number>;
  readonly weights?: ArrayLike<number>;
  /** Refresh `mats` from the source's bone matrices (12 per bone) and whatever else the gaussians follow. */
  update(boneMats: Float32Array): void;
}

/**
 * One follow from several (a source holds one): their gaussians and slots side by side. Slotted parts keep their own
 * joints / weights (offset to their slots); a plain part's gaussian k rides its slot k alone. All plain: plain.
 */
export function mergeFollows(parts: BoneFollow[]): BoneFollow {
  const total = parts.reduce((a, p) => a + p.idx.length, 0);
  const slots = parts.reduce((a, p) => a + p.mats.length / 12, 0);
  const idx = new Int32Array(total), mats = new Float32Array(slots * 12);
  const slotted = parts.some((p) => p.joints && p.weights);
  const joints = slotted ? new Int32Array(total * 4) : undefined, weights = slotted ? new Float32Array(total * 4) : undefined;
  let o = 0, s = 0;
  for (const p of parts) {
    idx.set(p.idx, o);
    if (joints && weights) {
      for (let k = 0; k < p.idx.length; k++) {
        if (p.joints && p.weights) for (let j = 0; j < 4; j++) { joints[(o + k) * 4 + j] = s + p.joints[k * 4 + j]; weights[(o + k) * 4 + j] = p.weights[k * 4 + j]; }
        else { joints[(o + k) * 4] = s + k; weights[(o + k) * 4] = 1; }
      }
    }
    o += p.idx.length;
    s += p.mats.length / 12;
  }
  const update = (M: Float32Array): void => {
    let k = 0;
    for (const p of parts) { p.update(M); mats.set(p.mats, k * 12); k += p.mats.length / 12; }
  };
  return joints && weights ? { idx, mats, joints, weights, update } : { idx, mats, update };
}
