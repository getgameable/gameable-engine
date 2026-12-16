import type { EditorHost } from './editor';

/** Exposure is the renderer's available public editor override. */
export class EditorPostProcess {
  private readonly exposure: number;
  constructor(private readonly host: EditorHost) {
    this.exposure = host.engine.renderer.toneMappingExposure;
  }
  /** Read effective exposure.
   *
   * @example
   * ```ts
   * editor.postProcess.get();
   * ```
   */
  get(): { exposure: number } {
    return { exposure: this.host.engine.renderer.toneMappingExposure };
  }
  /** Override exposure without touching the game's settings.
   *
   * @example
   * ```ts
   * editor.postProcess.set({ exposure: 1.2 });
   * ```
   */
  set(options: { exposure: number }): void {
    if (!Number.isFinite(options.exposure) || options.exposure < 0)
      throw new Error('editor: invalid exposure');
    this.host.engine.renderer.toneMappingExposure = options.exposure;
  }
  /** Inherit the entry exposure.
   *
   * @example
   * ```ts
   * editor.postProcess.reset();
   * ```
   */
  reset(): void {
    this.host.engine.renderer.toneMappingExposure = this.exposure;
  }
}
