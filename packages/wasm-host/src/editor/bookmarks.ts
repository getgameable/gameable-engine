import type { EditorCameraState, ViewportCamera } from './camera';

/** Ten page-session bookmarks. None are serialized into the game. */
export class EditorBookmarks {
  private readonly slots = new Map<number, { name: string; camera: EditorCameraState }>();
  constructor(private readonly camera: () => ViewportCamera) {}
  private validate(slot: number): void {
    if (!Number.isInteger(slot) || slot < 0 || slot > 9)
      throw new Error('editor: bookmark must be 0–9');
  }
  /** Save a copied camera pose.
   *
   * @example
   * ```ts
   * editor.bookmarks.set(0, 'Entrance');
   * ```
   */
  set(slot: number, name = ''): void {
    this.validate(slot);
    this.slots.set(slot, { name, camera: this.camera().get() });
  }
  /** Restore pose, projection, width and lens.
   *
   * @example
   * ```ts
   * editor.bookmarks.jump(0);
   * ```
   */
  jump(slot: number): boolean {
    this.validate(slot);
    const bookmark = this.slots.get(slot);
    if (!bookmark) return false;
    this.camera().set(bookmark.camera);
    return true;
  }
  /** Remove one slot.
   *
   * @example
   * ```ts
   * editor.bookmarks.clear(0);
   * ```
   */
  clear(slot: number): void {
    this.validate(slot);
    this.slots.delete(slot);
  }
  /** Remove every slot.
   *
   * @example
   * ```ts
   * editor.bookmarks.clearAll();
   * ```
   */
  clearAll(): void {
    this.slots.clear();
  }
  /** Pack occupied slots in their existing order.
   *
   * @example
   * ```ts
   * editor.bookmarks.compact();
   * ```
   */
  compact(): void {
    const values = [...this.slots.entries()].sort(([a], [b]) => a - b).map(([, value]) => value);
    this.slots.clear();
    values.forEach((value, slot) => this.slots.set(slot, value));
  }
  /** List occupied slots without exposing stored poses.
   *
   * @example
   * ```ts
   * editor.bookmarks.list();
   * ```
   */
  list(): { slot: number; name: string }[] {
    return [...this.slots]
      .sort(([a], [b]) => a - b)
      .map(([slot, value]) => ({ slot, name: value.name }));
  }
}
