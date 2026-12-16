import type { Object3D } from 'three/webgpu';
import type { EditorActor, EditorHost } from './editor';

/** Compose independent editor masks without changing game visibility. */
export class EditorVisibility {
  private readonly saved = new Map<Object3D, boolean>();
  private readonly masks = new Map<Object3D, Set<string>>();
  private readonly actors = new Set<number>();
  private readonly layers = new Set<string>();
  constructor(
    private readonly host: EditorHost,
    private readonly rows: () => EditorActor[],
    private readonly entities: (id: number) => readonly number[],
  ) {}

  mask(object: Object3D, reason: string, hidden: boolean): void {
    let reasons = this.masks.get(object);
    if (hidden) {
      if (!this.saved.has(object)) this.saved.set(object, object.visible);
      if (!reasons) {
        reasons = new Set();
        this.masks.set(object, reasons);
      }
      reasons.add(reason);
    } else reasons?.delete(reason);
    if (reasons?.size) object.visible = false;
    else if (this.saved.has(object)) {
      object.visible = this.saved.get(object) ?? false;
      this.saved.delete(object);
      this.masks.delete(object);
    }
  }

  /** Hide/show actor roots and every separately drawn component entity. */
  hide(id: number, hidden = true): void {
    if (hidden) this.actors.add(id);
    else this.actors.delete(id);
    this.apply();
  }
  isHidden(id: number): boolean {
    const actor = this.rows().find((row) => row.id === id);
    return (
      this.actors.has(id) ||
      (actor !== undefined &&
        (actor.tags.some((tag) => this.layers.has(tag)) ||
          (actor.source !== undefined && this.layers.has(actor.source.level))))
    );
  }
  hideLayers(layer: string, hidden = true): void {
    if (hidden) this.layers.add(layer);
    else this.layers.delete(layer);
    this.apply();
  }
  hiddenLayers(): string[] {
    return [...this.layers];
  }
  showAll(): void {
    this.actors.clear();
    this.layers.clear();
    this.apply();
  }
  isolate(ids: readonly number[]): void {
    this.actors.clear();
    for (const actor of this.rows()) if (!ids.includes(actor.id)) this.actors.add(actor.id);
    this.apply();
  }
  private apply(): void {
    const rows = this.rows();
    const hidden = new Set<number>();
    for (const actor of rows) {
      if (
        this.actors.has(actor.id) ||
        actor.tags.some((tag) => this.layers.has(tag)) ||
        (actor.source !== undefined && this.layers.has(actor.source.level))
      )
        hidden.add(actor.id);
    }
    for (const actor of rows)
      for (const entity of this.entities(actor.id)) {
        const object = this.host.engine.graph.get(entity);
        if (object) this.mask(object, 'actor', hidden.has(actor.id));
      }
  }
  restore(): void {
    for (const [object, visible] of this.saved) object.visible = visible;
    this.saved.clear();
    this.masks.clear();
    this.actors.clear();
    this.layers.clear();
  }
}
