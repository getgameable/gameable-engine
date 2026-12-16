/** Fallback for nonpositive physics steps, seconds. */
export const MIN_PHYSICS_DT = 0.000001;

/** Reused validation state; malformed calls warn once per world. */
export class StepLimits {
  dt = 1 / 60;
  substeps = 1;
  private warned = false;

  /**
   * Clamp before any controller, vehicle or Jolt code observes the step.
   *
   * @param dt Requested seconds per step.
   * @param substeps Requested collision substeps.
   */
  validate(dt: number, substeps: number): void {
    if (
      !Number.isFinite(dt) ||
      dt <= 0 ||
      dt > 0.25 ||
      !Number.isInteger(substeps) ||
      substeps < 1 ||
      substeps > 16
    ) {
      if (!this.warned) {
        this.warned = true;
        console.warn(`GAMEABLE_BAD_PHYSICS_DT: ${String(dt)} (substeps: ${String(substeps)})`);
      }
      dt = dt > 0 ? Math.min(0.25, dt) : dt <= 0 ? MIN_PHYSICS_DT : 1 / 60;
      substeps = substeps >= 1 ? Math.min(16, Math.round(substeps)) : 1;
    }
    this.dt = dt;
    this.substeps = substeps;
  }
}
