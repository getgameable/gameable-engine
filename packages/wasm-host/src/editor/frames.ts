/** Canvas-aligned aspect and safe-frame previews owned entirely by the editor. */
export class EditorFrames {
  private root: HTMLDivElement | null = null;
  private aspectFrame: HTMLDivElement | null = null;
  private safeFrame: HTMLDivElement | null = null;
  private aspect = false;
  private safe = false;
  private ratio = 16 / 9;
  private flipped = false;
  private readonly resize = () => {
    this.layout();
  };
  constructor(private readonly canvas: HTMLCanvasElement) {}

  set(aspect: boolean, safe: boolean): void {
    this.aspect = aspect;
    this.safe = safe;
    if (!aspect && !safe) {
      this.dispose();
      return;
    }
    const doc = (this.canvas as { ownerDocument?: Document }).ownerDocument;
    if (!this.root && doc) {
      this.root = doc.createElement('div');
      this.root.style.cssText = 'position:fixed;pointer-events:none;overflow:hidden;z-index:10';
      this.aspectFrame = doc.createElement('div');
      this.aspectFrame.style.cssText =
        'position:absolute;box-sizing:border-box;border:1px solid #5f6069;box-shadow:0 0 0 100vmax #141519';
      this.safeFrame = doc.createElement('div');
      this.safeFrame.style.cssText =
        'position:absolute;box-sizing:border-box;border:1px solid #74ecc6';
      this.root.append(this.aspectFrame, this.safeFrame);
      doc.body.append(this.root);
      doc.defaultView?.addEventListener('resize', this.resize);
    }
    this.layout();
  }
  configure(ratio: number, flipped = false): void {
    if (!Number.isFinite(ratio) || ratio <= 0) throw new Error('editor: invalid preview aspect');
    this.ratio = ratio;
    this.flipped = flipped;
    this.layout();
  }
  get(): { ratio: number; flipped: boolean } {
    return { ratio: this.ratio, flipped: this.flipped };
  }
  private layout(): void {
    if (!this.root || !this.aspectFrame || !this.safeFrame) return;
    const rect = this.canvas.getBoundingClientRect();
    const style = this.root.style;
    style.left = `${String(rect.left)}px`;
    style.top = `${String(rect.top)}px`;
    style.width = `${String(rect.width)}px`;
    style.height = `${String(rect.height)}px`;
    const ratio = this.flipped ? 1 / this.ratio : this.ratio;
    const width = Math.min(rect.width, rect.height * ratio);
    const height = width / ratio;
    for (const [frame, scale, enabled] of [
      [this.aspectFrame, 1, this.aspect],
      [this.safeFrame, 0.9, this.safe],
    ] as const) {
      frame.style.display = enabled ? '' : 'none';
      frame.style.left = `${String((rect.width - width * scale) / 2)}px`;
      frame.style.top = `${String((rect.height - height * scale) / 2)}px`;
      frame.style.width = `${String(width * scale)}px`;
      frame.style.height = `${String(height * scale)}px`;
    }
  }
  dispose(): void {
    const doc = (this.canvas as { ownerDocument?: Document }).ownerDocument;
    doc?.defaultView?.removeEventListener('resize', this.resize);
    this.root?.remove();
    this.root = null;
    this.aspectFrame = null;
    this.safeFrame = null;
  }
}
