import { Raycaster, Vector2, Vector3, type Object3D } from 'three/webgpu';
import type { EditorActor, EditorControls, EditorHost } from './editor';
import type { EditorCameraState } from './camera';
import type { EditorViewport } from './viewport';
import { EditorBookmarks } from './bookmarks';
import { EditorCameraSpeed } from './cameraSpeed';
import { EDITOR_COMMANDS, runEditorCommand } from './commands';
import { editorBounds, focusBox } from './focus';
import { boundsOf } from '../view/bounds';
import type { Bounds, CaptureOptions, CaptureResult, View, XYZ } from '../view/types';
import type { EditorView } from './ortho';

/** Editor navigation API shared with the shell; state is owned by the active page session. */
export abstract class EditorViewportController {
  protected session: EditorViewport | null = null;
  protected abstract get editorHost(): EditorHost | null;
  protected abstract get editorControls(): EditorControls | null;
  protected abstract requestCamera(camera: EditorCameraState): void;
  protected abstract entitiesOf(id: number): readonly number[];
  abstract get selected(): number | null;
  abstract get active(): boolean;
  abstract actors(): EditorActor[];
  abstract groundPoint(ndcX: number, ndcY: number): XYZ | null;
  abstract select(id: number | null): void;
  /** Ten page-session bookmarks. */
  readonly bookmarks = new EditorBookmarks(() => this.camera);
  /** Adjustable fly speed. */
  readonly cameraSpeed = new EditorCameraSpeed();
  /** Menu labels and default viewport bindings. */
  readonly commands = EDITOR_COMMANDS;
  /** Clip orthographic focus to the selection's depth. */
  clipToSelectionOnFocus = false;
  protected viewport(): EditorViewport {
    if (!this.session) throw new Error('editor: viewport is not active');
    return this.session;
  }
  /** The editor camera pose, lens and reset API. */
  get camera() {
    return this.viewport().camera;
  }
  /** Material diagnostic API. */
  get viewMode() {
    return this.viewport().viewMode;
  }
  /** Supported scene draw flags. */
  get showFlags() {
    return this.viewport().showFlags;
  }
  /** Public renderer exposure override. */
  get postProcess() {
    return this.viewport().postProcess;
  }
  /** Current piloted actor, or null. */
  get piloted(): number | null {
    return this.session?.pilot.id ?? null;
  }
  /** Select an orthographic axis or perspective; width is world units across the view. */
  orthoView(view: EditorView, width?: number): void {
    this.camera.set({ view, ...(width === undefined ? {} : { width }) });
  }
  /** Bounds of one actor and its components, or of the selection. */
  focusBounds(id: number | null = this.selected): Bounds | null {
    const host = this.editorHost;
    if (!host || id === null) return null;
    const roots: Object3D[] = [];
    for (const entity of this.entitiesOf(id)) {
      const root = host.engine.graph.get(entity);
      if (root) roots.push(root);
    }
    return editorBounds(roots);
  }
  /** Bounds of all live world renderables. */
  worldBounds(): Bounds | null {
    return this.editorHost ? boundsOf(this.editorHost.engine.scene) : null;
  }
  /** Frame an actor/entity, box or selection with the orbit target at its centre. */
  focus(target?: number | Pick<Bounds, 'min' | 'max'>): boolean {
    const host = this.editorHost;
    const controls = this.editorControls;
    if (!this.active || !host || !controls) return false;
    let bounds: Pick<Bounds, 'min' | 'max'> | null;
    if (typeof target === 'object') bounds = target;
    else {
      bounds = this.focusBounds(target);
      if (!bounds && target !== undefined) {
        const object = host.engine.graph.get(target);
        bounds = object ? editorBounds([object]) : null;
      }
    }
    if (!bounds) return false;
    focusBox(host, controls, this.camera, bounds, this.clipToSelectionOnFocus);
    return true;
  }
  /** Frame all live scene renderables. */
  frameAll(): boolean {
    const bounds = this.worldBounds();
    return bounds ? this.focus(bounds) : false;
  }
  /** Centre the orbit at a point while keeping its distance and facing. */
  centerAt(point: XYZ): void {
    const state = this.camera.get();
    const position = new Vector3(...state.position)
      .sub(new Vector3(...state.target))
      .add(new Vector3(...point));
    this.camera.set({ position: position.toArray(), target: point });
  }
  /** Hide an actor (selection by default) only in this editor session. */
  hide(id: number | null = this.selected, hidden = true): void {
    if (id !== null) this.viewport().visibility.hide(id, hidden);
  }
  /** Restore one actor's editor visibility, respecting game-hidden state and layer masks. */
  show(id: number | null = this.selected): void {
    this.hide(id, false);
  }
  /** Query the actor's temporary hide mask, including tags and level layers. */
  isHidden(id: number): boolean {
    return this.viewport().visibility.isHidden(id);
  }
  /** Toggle the actor's temporary hide mask. */
  toggleHidden(id: number | null = this.selected): void {
    if (id !== null) this.hide(id, !this.isHidden(id));
  }
  /** Hide unselected actors; an explicit list permits shell multi-selection. */
  isolate(ids: readonly number[] = this.selected === null ? [] : [this.selected]): void {
    if (ids.length) this.viewport().visibility.isolate(ids);
  }
  /** Clear actor and layer editor masks, preserving game-hidden state. */
  showAll(): void {
    this.viewport().visibility.showAll();
  }
  /** Tags and source level names act as editor visibility layers. */
  hideLayers(layer: string, hidden = true): void {
    this.viewport().visibility.hideLayers(layer, hidden);
  }
  /** Read the hidden editor layer names. */
  hiddenLayers(): string[] {
    return this.viewport().visibility.hiddenLayers();
  }
  /** Look through an editable actor or one of its component entities. */
  pilot(id: number, component?: number): void {
    const actor = this.actors().find((row) => row.id === id);
    if (!actor) throw new Error('editor: unknown pilot actor');
    if (component !== undefined && !this.entitiesOf(id).includes(component))
      throw new Error('editor: camera component does not belong to actor');
    const object =
      component === undefined ? undefined : this.editorHost?.engine.graph.get(component);
    if (component !== undefined && !object)
      throw new Error('editor: camera component is not drawn');
    this.viewport().pilot.start(actor, object);
  }
  /** Leave piloting and restore the pre-pilot viewport. */
  eject(): void {
    this.session?.pilot.eject();
    if (this.active) this.select(this.selected);
  }
  /**
   * Emit `{ type: 'cameraRequested', camera: EditorCameraState }` for shell authoring.
   * The copied camera contains world `position`, quaternion `rotation` (xyzw), orbit
   * `target`, `up`, vertical `fov` in degrees, `near`/`far`, `zoom`, projection `view`
   * and orthographic `width` in world units. The shell places and persists the actor.
   */
  createCamera(): void {
    this.requestCamera(this.camera.get());
  }
  /** Read/set the one-frame jump marker. */
  cameraCut(value?: boolean): boolean {
    return this.camera.cameraCut(value);
  }
  /** Execute a command while the editor is active. */
  executeCommand(id: string): boolean {
    // Dispatch requires only this controller's public API, shared by Editor.
    return runEditorCommand(this, id);
  }
  /** Read a world ray and ground hit through viewport NDC coordinates. */
  cursorRay(ndcX: number, ndcY: number): { origin: XYZ; direction: XYZ; point: XYZ | null } {
    const host = this.editorHost;
    if (!this.active || !host) throw new Error('editor: viewport is not active');
    const raycaster = new Raycaster();
    raycaster.setFromCamera(new Vector2(ndcX, ndcY), host.engine.camera);
    return {
      origin: raycaster.ray.origin.toArray(),
      direction: raycaster.ray.direction.toArray(),
      point: this.groundPoint(ndcX, ndcY),
    };
  }
  /** Photograph the current perspective editor pose through the existing page capture API. */
  screenshot(options: Pick<CaptureOptions, 'width' | 'height'> = {}): Promise<CaptureResult> {
    const state = this.camera.get();
    if (state.view !== 'perspective')
      throw new Error('editor: capture does not yet support orthographic projection');
    const view = (globalThis as { __gameable?: { view?: View } }).__gameable?.view;
    if (!view) throw new Error('editor: page capture is unavailable');
    const c = this.editorHost?.engine.camera;
    if (!c) throw new Error('editor: viewport is not active');
    const target = c.getWorldDirection(new Vector3()).add(c.position).toArray();
    return view.capture({ from: state.position, target, fovYDeg: c.getEffectiveFOV(), ...options });
  }
}
