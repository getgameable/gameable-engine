/**
 * The WebGPU character's re-sort gate (runtime.ts): the lift rewrites every gaussian every frame a pose plays, and a
 * re-sort of them all each of those frames was 4 ms a frame at 1.57 M points on an Intel Arc iGPU while
 * an idle sway moved them by millimetres. The order is made again when the pose or the face has moved enough for it to
 * matter, and at least four times a second. The camera's own moves re-sort a shared cloud by themselves (joined.ts).
 */
/**
 * When a character's draw order is due again on WebGPU: the first frame; a joint turned (a rotation entry of its skin
 * matrix moved over `rotation`: about 2.3 degrees, 4 cm at a metre's reach) or moved over `positionM` beside the whole
 * body's move (a move of the whole body keeps the order); an expression control or the lips' opening moved over
 * `control` / `openM` (the lips over the teeth); or `maxAgeMs` since the last order. The WebGL fallback's gate
 * (skinRules.ts `sortGate`, 0.1 and 0.04 m by each joint's reach) is the precedent; this one has no reach to weigh by
 * and so takes every joint as a metre long.
 */
export const WEBGPU_SORT_GATE = {
  rotation: 0.04,
  positionM: 0.04,
  control: 0.05,
  openM: 0.001,
  maxAgeMs: 250,
} as const;

/**
 * A character's gate, holding the pose, the face and the time its order was last made for.
 *
 * @param gate The thresholds.
 * @returns The gate: `due` once a frame, after the lift's dispatch.
 */
export function createSortGate(gate: typeof WEBGPU_SORT_GATE = WEBGPU_SORT_GATE) {
  let bones: Float32Array | null = null;
  let controls: Float32Array | null = null;
  let open: Float32Array | null = null;
  let at = -Infinity;
  // a frame since the last order moved the character below the thresholds (its order is owed at `maxAgeMs`)
  let pending = false;
  const moved = (now: Float32Array, then: Float32Array | null, by: number): boolean => {
    if (!then || then.length !== now.length) return true;
    for (let i = 0; i < now.length; i++) if (Math.abs(now[i] - then[i]) > by) return true;
    return false;
  };
  const posed = (now: Float32Array): boolean => {
    if (!bones || bones.length !== now.length) return true;
    const joints = Math.floor(now.length / 16);
    let mx = 0,
      my = 0,
      mz = 0;
    for (let j = 0; j < joints; j++) {
      mx += now[j * 16 + 12] - bones[j * 16 + 12];
      my += now[j * 16 + 13] - bones[j * 16 + 13];
      mz += now[j * 16 + 14] - bones[j * 16 + 14];
    }
    mx /= Math.max(1, joints);
    my /= Math.max(1, joints);
    mz /= Math.max(1, joints);
    for (let j = 0; j < joints; j++) {
      const b = j * 16;
      for (let k = 0; k < 11; k++) {
        if (k === 3 || k === 7) continue;
        if (Math.abs(now[b + k] - bones[b + k]) > gate.rotation) return true;
      }
      const dx = now[b + 12] - bones[b + 12] - mx,
        dy = now[b + 13] - bones[b + 13] - my,
        dz = now[b + 14] - bones[b + 14] - mz;
      if (dx * dx + dy * dy + dz * dz > gate.positionM * gate.positionM) return true;
    }
    return false;
  };
  return {
    /**
     * Whether a frame moved the character since its order was made without making a new one: a caller that skips
     * `due` on a frame equal to the last still owes this one its order at `maxAgeMs`, or the last small moves before
     * the character stood still would stay unsorted until the camera moved.
     */
    get pending(): boolean {
      return pending;
    },
    /**
     * Whether a new order is due, and if so take these as the order's own.
     *
     * @param nowBones The skin matrices now, 16 floats a joint.
     * @param nowControls The expression controls now.
     * @param nowOpen The lips' opening now.
     * @param nowMs The clock, ms.
     * @returns True when the caller should re-sort this frame.
     */
    due(
      nowBones: Float32Array,
      nowControls: Float32Array,
      nowOpen: Float32Array,
      nowMs: number,
    ): boolean {
      const due =
        nowMs - at > gate.maxAgeMs ||
        posed(nowBones) ||
        moved(nowControls, controls, gate.control) ||
        moved(nowOpen, open, gate.openM);
      pending = !due;
      if (!due) return false;
      bones = nowBones.slice();
      controls = nowControls.slice();
      open = nowOpen.slice();
      at = nowMs;
      return true;
    },
  };
}
