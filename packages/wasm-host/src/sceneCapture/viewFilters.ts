import type { Engine } from '@gameable/core';
import type { MaterialValue } from '@gameable/sdk';
import type { Object3D } from 'three/webgpu';
import { CaptureVisibility } from '../view/captureVisibility';

interface ViewFilter {
  entity: number;
  seat: number;
  active: boolean;
  showOnly: boolean;
  hidden: number[];
  shown: number[];
}

/** Per-seat main-view visibility. Independent captures and page captures do not enter this transaction. */
export class MainViewFilters {
  private readonly filters: ViewFilter[] = [];
  private readonly hidden: Object3D[] = [];
  private readonly shown: Object3D[] = [];
  private readonly visibility = new CaptureVisibility();
  private readonly detach: (() => void) | undefined;
  constructor(
    private readonly engine: Engine,
    private readonly resolve: (entity: number) => Object3D | undefined,
    private readonly localPlayer: number | (() => number) = 0,
  ) {
    this.detach = engine.addRenderState?.(this);
  }
  /** Begin only around the engine's complete main-view render, including its auxiliary passes. */
  begin(): void {
    const seat = typeof this.localPlayer === 'function' ? this.localPlayer() : this.localPlayer;
    this.hidden.length = 0;
    this.shown.length = 0;
    let showOnly = false;
    for (let i = 0; i < this.filters.length; i++) {
      const filter = this.filters[i];
      if (!filter.active || filter.seat !== seat) continue;
      showOnly ||= filter.showOnly;
      this.resolveList(filter.hidden, this.hidden);
      if (filter.showOnly) this.resolveList(filter.shown, this.shown);
    }
    this.visibility.apply(this.engine.scene, showOnly ? this.shown : undefined, this.hidden);
  }
  /** The engine calls end in finally, including when rendering fails. */
  end(): void {
    this.visibility.restore();
  }
  private resolveList(ids: number[], out: Object3D[]): void {
    for (let i = 0; i < ids.length; i++) {
      const object = this.resolve(ids[i]);
      if (object) out.push(object);
    }
  }
  /** View filters use the same reserved, entity-owned material state as captures. */
  parameter(entity: number, name: string, value: MaterialValue): void {
    if (value.tag !== 'scalar' && value.tag !== 'boolean') return;
    let filter = this.filters.find((item) => item.entity === entity);
    if (!filter) {
      filter = { entity, seat: -1, active: true, showOnly: false, hidden: [], shown: [] };
      this.filters.push(filter);
    }
    if (name === 'destroy') {
      filter.active = !value.val;
      return;
    }
    if (name === 'seat') {
      filter.seat = Number(value.val);
      return;
    }
    if (name === 'showOnly') {
      filter.showOnly = Boolean(value.val);
      return;
    }
    let ids: number[];
    if (name.startsWith('hidden.')) ids = filter.hidden;
    else if (name.startsWith('shown.')) ids = filter.shown;
    else return;
    const id = Number(name.slice(name.indexOf('.') + 1));
    if (!Number.isInteger(id) || id <= 0) return;
    const index = ids.indexOf(id);
    if (value.val && index < 0) ids.push(id);
    if (!value.val && index >= 0) ids.splice(index, 1);
  }
  /** Forget destroyed controllers. */
  remove(entity: number): void {
    const index = this.filters.findIndex((filter) => filter.entity === entity);
    if (index >= 0) this.filters.splice(index, 1);
  }
  /** Detach before adapter teardown. */
  dispose(): void {
    this.end();
    this.detach?.();
    this.filters.length = 0;
  }
}
