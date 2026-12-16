import {
  Vector3,
  type LOD,
  type Object3D,
  type Scene,
  type PerspectiveCamera,
  type OrthographicCamera,
} from 'three/webgpu';

interface Saved {
  lod: LOD;
  auto: boolean;
  visible: boolean[];
}
/** Capture-specific LOD selection, restoring main-view LOD visibility after rendering. */
export class CaptureLod {
  private readonly active: (Saved | undefined)[] = [];
  private readonly eye = new Vector3();
  private readonly position = new Vector3();
  private count = 0;
  private factor = 1;
  private readonly visit = (object: Object3D): void => {
    const lod = object as LOD;
    if (!(lod as unknown as { isLOD?: boolean }).isLOD) return;
    let saved = this.active[this.count];
    if (!saved) {
      saved = { lod, auto: lod.autoUpdate, visible: [] };
      this.active[this.count] = saved;
    }
    saved.lod = lod;
    saved.auto = lod.autoUpdate;
    for (let i = 0; i < lod.children.length; i++) saved.visible[i] = lod.children[i].visible;
    this.active[this.count++] = saved;
    lod.autoUpdate = false;
    lod.getWorldPosition(this.position);
    const distance = this.eye.distanceTo(this.position) * this.factor;
    let selected = 0;
    for (let i = 1; i < lod.levels.length; i++) {
      const level = lod.levels[i];
      const threshold = level.distance * (level.object.visible ? 1 - level.hysteresis : 1);
      if (distance < threshold) break;
      selected = i;
    }
    // Select through public level objects, leaving getCurrentLevel's main-view bookkeeping intact.
    for (let i = 0; i < lod.levels.length; i++) lod.levels[i].object.visible = i === selected;
  };
  /** Adjust distance for this capture only; no camera projection or private LOD state changes. */
  apply(scene: Scene, camera: PerspectiveCamera | OrthographicCamera, factor: number): void {
    camera.getWorldPosition(this.eye);
    this.factor = factor / camera.zoom;
    scene.traverse(this.visit);
  }
  /** Restore automatic selection and the exact prior child visibility. */
  restore(): void {
    for (let i = 0; i < this.count; i++) {
      const saved = this.active[i];
      if (!saved) continue;
      saved.lod.autoUpdate = saved.auto;
      for (let k = 0; k < saved.lod.children.length; k++)
        saved.lod.children[k].visible = saved.visible[k];
    }
    this.count = 0;
  }
}
