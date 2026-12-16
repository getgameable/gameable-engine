import { MainViewFilters } from './viewFilters';
import type { Engine } from '@gameable/core';
import type { MaterialValue, PostCmd, SceneCapturePostProcess } from '@gameable/sdk';
import type { Object3D, Texture } from 'three/webgpu';
import { CaptureBindings } from './bindings';
import { CaptureRender } from './render';

const PREFIX = 'sceneCapture.';
const priorityOrder = (a: CaptureRender, b: CaptureRender): number =>
  b.parameters.config.priority - a.parameters.config.priority || a.entity - b.entity;

/** Host-owned capture lifetime, render scheduling and texture readers. */
export class SceneCaptures {
  private readonly mainPost: SceneCapturePostProcess = {
    exposure: 1,
    contrast: 1,
    saturation: 1,
    vignette: 0,
    tint: { x: 1, y: 1, z: 1 },
  };
  private orderDirty = false;
  private readonly destroyed = new Set<number>();
  private readonly captures = new Map<number, CaptureRender>();
  private readonly ordered: CaptureRender[] = [];
  private readonly bindings = new CaptureBindings();
  private readonly texture = (entity: number): Texture | undefined =>
    this.captures.get(entity)?.ensureTarget().texture;
  private readonly views: MainViewFilters;
  constructor(
    private readonly engine: Engine,
    private readonly resolve: (entity: number) => Object3D | undefined,
    localPlayer?: number | (() => number),
  ) {
    this.views = new MainViewFilters(engine, resolve, localPlayer);
  }

  /** Return false for ordinary material uniforms, which retain their previous behavior. */
  parameter(entity: number, name: string, value: MaterialValue): boolean {
    if (!name.startsWith(PREFIX)) return false;
    const field = name.slice(PREFIX.length);
    if (field.startsWith('view.')) {
      this.views.parameter(entity, field.slice(5), value);
      return true;
    }
    if (field.startsWith('bind.')) {
      const slot = Number(field.slice(5));
      if (
        value.tag === 'scalar' &&
        Number.isInteger(slot) &&
        slot >= 0 &&
        Number.isInteger(value.val)
      )
        this.bindings.set(entity, slot, value.val);
      return true;
    }
    if (field === 'destroy') {
      if (value.tag === 'boolean' && value.val) {
        this.remove(entity);
        this.destroyed.add(entity);
      } else this.destroyed.delete(entity);
      return true;
    }
    if (this.destroyed.has(entity)) return true;
    let capture = this.captures.get(entity);
    if (!capture) {
      capture = new CaptureRender(entity);
      this.captures.set(entity, capture);
      this.ordered.push(capture);
      this.orderDirty = true;
    }
    capture.parameters.apply(field, value);
    if (field === 'priority' || field.startsWith('priority.')) this.orderDirty = true;
    return true;
  }
  /** Render each demanded capture once per rendered host frame, in dependency priority order. */
  update(): void {
    this.bindings.update(this.resolve, this.texture);
    if (this.orderDirty) {
      this.ordered.sort(priorityOrder);
      this.orderDirty = false;
    }
    for (let i = 0; i < this.ordered.length; i++) {
      const capture = this.ordered[i];
      const readers = this.bindings.readers(capture.entity);
      if (readers === 0 || !capture.parameters.config.enabled) continue;
      const root = this.resolve(capture.entity);
      if (!root) continue;
      capture.prepare(this.engine, root);
      if (capture.needsRender(readers)) {
        this.bindings.feedback(capture.entity, capture.feedback);
        capture.render(this.engine, this.resolve, this.mainPost);
      }
    }
  }
  /** Retain the supported active-camera grading subset for capture inheritance. */
  setPost(command: PostCmd): void {
    const current = this.mainPost;
    if (command.reset) {
      current.exposure = 1;
      current.contrast = 1;
      current.saturation = 1;
      current.vignette = 0;
    }
    for (const key of ['exposure', 'contrast', 'saturation', 'vignette'] as const)
      if (command[key] !== undefined) current[key] = command[key];
    if (command.reset && current.tint) {
      current.tint.x = 1;
      current.tint.y = 1;
      current.tint.z = 1;
    }
    if (command.tint && current.tint) {
      current.tint.x = command.tint.x;
      current.tint.y = command.tint.y;
      current.tint.z = command.tint.z;
    }
    for (let i = 0; i < this.ordered.length; i++)
      if (this.ordered[i].parameters.config.inheritPostProcess)
        this.ordered[i].parameters.version++;
  }
  /** Destroying an owner or reader restores original materials and disposes target resources. */
  remove(entity: number): void {
    this.views.remove(entity);
    this.bindings.remove(entity);
    const capture = this.captures.get(entity);
    if (!capture) return;
    capture.dispose();
    this.captures.delete(entity);
    const index = this.ordered.indexOf(capture);
    if (index >= 0) this.ordered.splice(index, 1);
  }
  /** Adapter shutdown releases captures before borrowed entity materials disappear. */
  dispose(): void {
    this.views.dispose();
    this.bindings.dispose();
    for (let i = 0; i < this.ordered.length; i++) this.ordered[i].dispose();
    this.ordered.length = 0;
    this.captures.clear();
    this.destroyed.clear();
  }
}
