/** Editor fly speed; distance scaling preserves the previous navigation by default. */
export class EditorCameraSpeed {
  private base = 2;
  private scalar = 1;
  private distanceBased = true;
  /** Read the speed controls.
   *
   * @example
   * ```ts
   * editor.cameraSpeed.get();
   * ```
   */
  get(): { speed: number; scalar: number; distanceBased: boolean } {
    return { speed: this.base, scalar: this.scalar, distanceBased: this.distanceBased };
  }
  /** Set metres/second, multiplier and optional distance scaling.
   *
   * @example
   * ```ts
   * editor.cameraSpeed.set({ speed: 4, scalar: 2 });
   * ```
   */
  set(options: { speed?: number; scalar?: number; distanceBased?: boolean }): void {
    const speed = options.speed ?? this.base;
    const scalar = options.scalar ?? this.scalar;
    if (!Number.isFinite(speed) || speed <= 0 || !Number.isFinite(scalar) || scalar <= 0)
      throw new Error('editor: camera speed and scalar must be positive');
    this.base = speed;
    this.scalar = scalar;
    this.distanceBased = options.distanceBased ?? this.distanceBased;
  }
  at(distance: number): number {
    return (this.distanceBased ? Math.max(this.base, distance) : this.base) * this.scalar;
  }
}
