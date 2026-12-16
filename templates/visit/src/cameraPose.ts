/** Vertical field of view in degrees for lenses and saved poses. */
export const FOV_RANGE = { min: 5, max: 115 } as const;

/** Orbit radius in metres for named views and saved poses. */
export const POSE_RADIUS_RANGE = { min: 0.2, max: 30 } as const;

/** A saved orbit around its target, in radians, metres and degrees. */
export interface VisitPose {
  yaw: number;
  elev: number;
  radius: number;
  fov: number;
  target: [number, number, number];
}

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** Whether the lens is within the visit camera's field-of-view range. */
export const isVisitFov = (value: unknown): value is number =>
  finite(value) && value >= FOV_RANGE.min && value <= FOV_RANGE.max;

/** Read a saved pose from seven numeric values in orbit order. */
export function poseFromNumbers(values: readonly unknown[]): VisitPose | null {
  const [yaw, elev, radius, fov, x, y, z] = values;
  if (
    values.length !== 7 ||
    !finite(yaw) ||
    !finite(elev) ||
    Math.abs(elev) > 1.56 ||
    !finite(radius) ||
    radius < POSE_RADIUS_RANGE.min ||
    radius > POSE_RADIUS_RANGE.max ||
    !isVisitFov(fov) ||
    !finite(x) ||
    !finite(y) ||
    !finite(z)
  ) {
    return null;
  }
  return { yaw, elev, radius, fov, target: [x, y, z] };
}
