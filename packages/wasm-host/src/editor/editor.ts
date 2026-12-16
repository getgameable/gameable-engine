/**
 * The page's editor: the game paused, its actors listed, one picked with a
 * click and moved with a gizmo, so a person lays a level out by hand.
 *
 * The game runs in the guest; the page only draws it. So the editor works on
 * what the page has: the actors come out of a snapshot's header
 * (`peekSnapshotHeader`), a pick is a raycast over the scene's objects, and a
 * a move is written to the adapter's transform store (and the bodies under it)
 * as a host transform, which holds because a paused loop runs no step. An
 * actor is moved whole: its root and every component entity the page has,
 * each keeping its offset from the root. It is a preview: the guest's own
 * transforms come back when time resumes, so whoever drives the editor saves
 * the level file and reloads the game. {@link Editor.exit} puts every moved
 * thing back.
 *
 * The host loop makes one and publishes it as `window.__gameable.editor`
 * (`page.ts`), the way it publishes the playtest.
 */
import type { EditorCameraState } from './camera';
import { EditorViewportController } from './controller';
import { EditorViewport } from './viewport';
import { commandForKey } from './commands';
import type { Engine, TransformStore } from '@gameable/core';
import type { InputService } from '@gameable/input';
import type { PhysicsService } from '@gameable/physics-jolt';
import {
  peekSnapshotHeader,
  TRANSFORM_FLAGS,
  type ActorRow,
  type ActorSource,
} from '@gameable/sdk';
import {
  Euler,
  Group,
  Matrix4,
  Quaternion,
  Raycaster,
  Vector2,
  Vector3,
  type Object3D,
  type Scene,
} from 'three/webgpu';

/** The subset of the adapter the editor writes through. */
export interface EditorAdapter {
  /** The page's transform store: where an entity is drawn. */
  readonly transforms: TransformStore;
  /**
   * Write a transform the host authored.
   *
   * @param entity The entity.
   * @param flags `TRANSFORM_FLAGS` bits.
   * @param position xyz.
   * @param rotation xyzw.
   * @param scale xyz.
   */
  setTransformFromHost(
    entity: number,
    flags: number,
    position: ArrayLike<number>,
    rotation: ArrayLike<number>,
    scale: ArrayLike<number>,
  ): void;
  /**
   * @param entity An entity.
   * @returns The body driving it, if any.
   */
  bodyOfEntity(entity: number): number | undefined;
  /**
   * @param body A body id.
   * @returns The entity it drives, or 0.
   */
  entityOfBody(body: number): number;
  /**
   * Put a body somewhere.
   *
   * @param body The body.
   * @param position Where.
   * @param rotation Facing.
   * @param teleport Snap rather than interpolate.
   */
  setBodyTransform(
    body: number,
    position: { x: number; y: number; z: number },
    rotation: { x: number; y: number; z: number; w: number },
    teleport: boolean,
  ): void;
}

/** The gizmo and the orbit, as three's controls or a test's stand-ins. */
export interface EditorControls {
  /** The transform gizmo. */
  gizmo: {
    attach(object: Object3D): unknown;
    detach(): unknown;
    setMode(mode: 'translate' | 'rotate' | 'scale'): void;
    setTranslationSnap(snap: number | null): void;
    setRotationSnap(snap: number | null): void;
    setScaleSnap(snap: number | null): void;
    getHelper(): Object3D;
    addEventListener(
      type: 'objectChange' | 'dragging-changed',
      listener: (event: { value?: unknown }) => void,
    ): void;
    dispose(): void;
    readonly object: Object3D | undefined;
    readonly axis: string | null;
    readonly dragging: boolean;
  };
  /** The orbit camera. */
  orbit: {
    enabled: boolean;
    enableRotate?: boolean;
    target: Vector3;
    update(): unknown;
    dispose(): void;
  };
}

/** What the host loop gives the editor. */
export interface EditorHost {
  /** The engine: its scene, camera, renderer and graph. */
  engine: Engine;
  /** The adapter, for the transform store and the bodies. */
  adapter: EditorAdapter;
  /** The physics world, or null without one. */
  physics: PhysicsService | null;
  /** The input service, or null without one. */
  input: InputService | null;
  /** @returns The guest's state, for its actor rows. */
  snapshot(): Uint8Array;
  /** Shared pause ownership for the page. */
  pause: { push(reason: string): void; pop(reason: string): void };
  /**
   * Make the controls. Defaults to three's `OrbitControls` and `TransformControls`.
   *
   * @param engine The engine the controls drive.
   * @returns The controls.
   */
  controls?: (engine: Engine) => Promise<EditorControls>;
}

/** An actor as the editor lists it. */
export interface EditorActor {
  /** The actor's runtime id. */
  id: number;
  /** Its root entity: the object the page draws. */
  entity: number;
  /** Its class name. */
  class: string;
  /** Its name: the level entry's, the automatic one, or '' from code. */
  name: string;
  /** Its tags. */
  tags: string[];
  /** Its props, as the guest holds them. */
  props: Record<string, unknown>;
  /** True when a level file placed it: it can be moved and written back. */
  editable: boolean;
  /** The level entry that placed it, when one did. */
  source?: ActorSource;
  /** World position, as drawn. */
  position: [number, number, number];
  /** World rotation xyzw, as drawn. */
  rotation: [number, number, number, number];
  /** Degrees about +Y, zero facing +Z, from the rotation. */
  yaw: number;
  /** Scale, as drawn. */
  scale: [number, number, number];
}

/** A transform, or part of one, for {@link Editor.setTransform}. */
export interface EditorTransform {
  position?: readonly [number, number, number];
  rotation?: readonly [number, number, number, number];
  /** Degrees about +Y; ignored when `rotation` is given. */
  yaw?: number;
  scale?: readonly [number, number, number];
}

/** What the editor tells a listener. */
export type EditorEvent =
  | { type: 'entered' }
  | { type: 'exited' }
  | { type: 'cameraRequested'; camera: EditorCameraState }
  | { type: 'piloted'; id: number | null }
  | { type: 'navigation'; moving: boolean }
  | { type: 'selected'; id: number | null }
  | {
      type: 'changed';
      id: number;
      /** The parts the edit moved: a yaw from an inspector is `['rotation']`, the rest is as it was. */
      what: EditorTransformPart[];
      position: [number, number, number];
      rotation: [number, number, number, number];
      yaw: number;
      scale: [number, number, number];
    }
  | {
      type: 'contextmenu';
      /** The actor under the pointer, or null. */
      id: number | null;
      /** Pointer position in the page's CSS pixels. */
      x: number;
      y: number;
      /** The surface under the pointer, or null. */
      ground: [number, number, number] | null;
    }
  | {
      /** A click on something that is no actor: scenery the game spawned from code, or the page's own objects. */
      type: 'missed';
      /** The guest entity it belongs to, or 0 for the page's own (the world, a splat). */
      entity: number;
      /** Pointer position in the page's CSS pixels. */
      x: number;
      y: number;
    }
  | { type: 'levelRequested'; name: string };

/** What the guest says about its levels, from the snapshot's `levels` part. */
export interface EditorLevels {
  /** Every declared level, in declaration order. */
  names: string[];
  /** The loaded one, or null. */
  current: string | null;
  /** The loaded level's place, or null. */
  place: string | null;
}

/** The transform gizmo's modes. */
export type EditorTransformMode = 'translate' | 'rotate' | 'scale';

/** A part of a transform, as a `changed` event names what an edit moved. */
export type EditorTransformPart = 'position' | 'rotation' | 'scale';

/** The part each gizmo mode moves. */
const MODE_PART: Record<EditorTransformMode, EditorTransformPart> = {
  translate: 'position',
  rotate: 'rotation',
  scale: 'scale',
};

const ALL = TRANSFORM_FLAGS.POSITION | TRANSFORM_FLAGS.ROTATION | TRANSFORM_FLAGS.SCALE;
const WRITE = ALL | TRANSFORM_FLAGS.TELEPORT;
/** The keys that fly the orbit camera, each a direction in the camera's frame: right, up, forward. */
const FLY_KEYS: Record<string, readonly [number, number, number]> = {
  KeyW: [0, 0, 1],
  ArrowUp: [0, 0, 1],
  KeyS: [0, 0, -1],
  ArrowDown: [0, 0, -1],
  KeyA: [-1, 0, 0],
  ArrowLeft: [-1, 0, 0],
  KeyD: [1, 0, 0],
  ArrowRight: [1, 0, 0],
  KeyE: [0, 1, 0],
  PageUp: [0, 1, 0],
  KeyQ: [0, -1, 0],
  PageDown: [0, -1, 0],
};
/** The slowest the keys fly, in metres per second; the orbit's distance per second otherwise. */
/** How much faster Shift flies. */
const FLY_SHIFT = 4;
/** Where keys type text: a key pressed there is the text's, not the camera's. */
const TYPING = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const FLY_FWD = new Vector3();
const FLY_RIGHT = new Vector3();
const FLY_MOVE = new Vector3();
const WORLD_UP = new Vector3(0, 1, 0);

/** A press that moves less than this before release is a click, not an orbit. */
const CLICK_PX = 4;
const TRANSLATION_SNAP = 0.25;
const ROTATION_SNAP = (15 * Math.PI) / 180;
const SCALE_SNAP = 0.1;
/** Any body layer: the ground under a pointer is whatever is there. */
const ANY_LAYER = 0xffff;
const RAY_REACH = 1000;
/**
 * How many frames `enter()` waits for a just-loaded game's actors to reach the
 * page before pausing anyway (a game that places nothing never does).
 */
const PLACE_FRAMES = 120;
const DEG = 180 / Math.PI;

/** Where an entity was before the editor moved it, or where it is now. */
interface Kept {
  position: [number, number, number];
  rotation: [number, number, number, number];
  scale: [number, number, number];
}

/** The folded game state the snapshot header carries. */
interface FoldedState {
  __gameableActors?: number;
  actors?: { rows?: ActorRow[] };
  levels?: { current?: string | null; names?: string[]; place?: string | null };
}

/**
 * Yaw in degrees about +Y, zero facing +Z, of a quaternion: the inverse of the
 * SDK's `yawRotation`.
 *
 * @param q xyzw.
 * @returns Degrees in (-180, 180].
 */
const YAW_Q = new Quaternion();
const YAW_E = new Euler();
/** Scratch for composing an actor's components from its root; a drag must not allocate. */
const ROOT_M = new Matrix4();
const CHILD_M = new Matrix4();
const C_P = new Vector3();
const C_Q = new Quaternion();
const C_S = new Vector3();
const S_P = new Vector3();
const S_Q = new Quaternion();
const S_S = new Vector3();
function yawOf(q: ArrayLike<number>): number {
  YAW_Q.set(q[0], q[1], q[2], q[3]);
  YAW_E.setFromQuaternion(YAW_Q, 'YXZ');
  return Math.round(YAW_E.y * DEG * 1000) / 1000;
}

/**
 * Where the fly keys are heard: the canvas's window, since a canvas has no
 * focus of its own, or the canvas itself where there is no window (a test).
 *
 * @param canvas The renderer's canvas.
 * @returns The event target.
 */
function keyTargetOf(canvas: EventTarget): EventTarget {
  const view = (canvas as { ownerDocument?: { defaultView?: EventTarget | null } }).ownerDocument
    ?.defaultView;
  return view ?? canvas;
}

/**
 * three's controls, loaded when the editor is first entered so a page that
 * never edits never loads them.
 *
 * @param engine The engine.
 * @returns The controls.
 */
async function threeControls(engine: Engine): Promise<EditorControls> {
  const [{ OrbitControls }, { TransformControls }] = await Promise.all([
    import('three/addons/controls/OrbitControls.js'),
    import('three/addons/controls/TransformControls.js'),
  ]);
  const orbit = new OrbitControls(engine.camera, engine.renderer.domElement);
  orbit.enableDamping = false;
  const gizmo = new TransformControls(engine.camera, engine.renderer.domElement);
  return { orbit, gizmo: gizmo as unknown as EditorControls['gizmo'] };
}

/**
 * The editor. Make one with {@link createEditor}; the host loop attaches it.
 *
 * @example
 * ```ts
 * import { editorOf } from 'gameable/host';
 *
 * const editor = editorOf();
 * await editor?.enter();
 * const door = editor?.actors().find((a) => a.class === 'Door');
 * if (door) editor?.select(door.id);
 * ```
 */
export class Editor extends EditorViewportController {
  protected get editorHost(): EditorHost | null {
    return this.host;
  }
  protected get editorControls(): EditorControls | null {
    return this.controls;
  }
  protected requestCamera(camera: EditorCameraState): void {
    this.emit({ type: 'cameraRequested', camera });
  }
  protected entitiesOf(id: number): readonly number[] {
    this.actors();
    const actor = this.byId.get(id);
    return actor ? [actor.entity, ...(this.componentsOf.get(id) ?? [])] : [];
  }
  private host: EditorHost | null = null;
  private controls: EditorControls | null = null;
  private readonly listeners = new Set<(event: EditorEvent) => void>();
  private rows: EditorActor[] | null = null;
  private readonly byEntity = new Map<number, EditorActor>();
  private readonly byId = new Map<number, EditorActor>();
  /** Where every moved entity was, root and components alike. */
  private readonly kept = new Map<number, Kept>();
  /** Per moved actor, each component entity's offset from the root. */
  private readonly offsets = new Map<number, Map<number, Matrix4>>();
  /** Per actor id, its component entities other than the root. */
  private readonly componentsOf = new Map<number, number[]>();
  /** What the gizmo holds: it stands where the selected actor's root is. */
  private readonly handle = new Group();
  /** The orbit's camera pose, kept across the adapter's own camera write. */
  private held: { position: Vector3; quaternion: Quaternion } | null = null;
  /** Bumped by every exit: an enter still loading the controls then stands down. */
  private epoch = 0;
  private inputWasSuspended = false;
  private levelsPart: EditorLevels = { names: [], current: null, place: null };
  private savedCamera: { position: Vector3; quaternion: [number, number, number, number] } | null =
    null;
  private mode: EditorTransformMode = 'translate';
  private snapping = false;
  private colliders = false;
  private savedTabIndex: number | null = null;
  private pressed: { x: number; y: number; onGizmo: boolean } | null = null;
  /** The fly keys held down, by `KeyboardEvent.code`. */
  private readonly flying = new Set<string>();
  private flyFast = false;
  private navigating = false;
  private readonly navigationPosition = new Vector3();
  private readonly navigationRotation = new Quaternion();
  /** Whether the viewport changed pose on the last frame. */
  get fly(): { moving: boolean } {
    return { moving: this.navigating };
  }
  private viewportFocused(): boolean {
    const canvas = this.host?.engine.renderer.domElement;
    const doc = (canvas as { ownerDocument?: Document } | undefined)?.ownerDocument;
    return !!canvas && (!doc || doc.activeElement === canvas);
  }
  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this.active || !this.viewportFocused()) return;
    const target = event.target as { tagName?: string; isContentEditable?: boolean } | null;
    if (target && (TYPING.has(target.tagName ?? '') || target.isContentEditable)) return;
    const command = commandForKey(event);
    if (command) {
      this.executeCommand(command);
      event.preventDefault();
      return;
    }
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    this.flyFast = event.shiftKey;
    if (!Object.hasOwn(FLY_KEYS, event.code)) return;
    this.flying.add(event.code);
    event.preventDefault();
  };
  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.flyFast = event.shiftKey;
    this.flying.delete(event.code);
  };
  /** The window lost focus: a key held then sends no keyup, so the camera would fly on by itself. */
  private readonly onBlur = (): void => {
    this.flying.clear();
    this.flyFast = false;
  };
  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();
  private readonly p3 = [0, 0, 0];
  private readonly q4 = [0, 0, 0, 1];
  private entering: Promise<void> | null = null;
  /** Resolved on the next frame: `enter()` waits a frame at a time this way. */
  private frameWaiters: (() => void)[] = [];
  private readonly onPointerDown = (event: PointerEvent): void => {
    const canvas = this.host?.engine.renderer.domElement;
    if (canvas?.ownerDocument) {
      if (canvas.tabIndex < 0) canvas.tabIndex = 0;
      canvas.focus({ preventScroll: true });
    }
    this.pressed = {
      x: event.clientX,
      y: event.clientY,
      onGizmo: this.controls?.gizmo.axis != null,
    };
  };
  private readonly onPointerUp = (event: PointerEvent): void => {
    const was = this.pressed;
    this.pressed = null;
    if (was === null || was.onGizmo || event.button !== 0) return;
    if (Math.hypot(event.clientX - was.x, event.clientY - was.y) > CLICK_PX) return;
    const [x, y] = this.toNdc(event.clientX, event.clientY);
    const actor = this.pick(x, y);
    this.select(actor?.id ?? null);
    if (actor === null) {
      const entity = this.entityUnder(x, y);
      if (entity !== null)
        this.emit({ type: 'missed', entity, x: event.clientX, y: event.clientY });
    }
  };
  private readonly onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
    const [x, y] = this.toNdc(event.clientX, event.clientY);
    this.emit({
      type: 'contextmenu',
      id: this.pick(x, y)?.id ?? null,
      x: event.clientX,
      y: event.clientY,
      ground: this.groundPoint(x, y),
    });
  };

  /** Whether edit mode is on. */
  get active(): boolean {
    return this.controls !== null;
  }

  /** The selected actor's id, or null. */
  get selected(): number | null {
    return this.selectedId;
  }
  private selectedId: number | null = null;

  /** The gizmo's mode. */
  get transformMode(): EditorTransformMode {
    return this.mode;
  }

  /**
   * Take the host. The host loop calls this in its init.
   *
   * @param host The engine, the adapter and the rest.
   */
  attach(host: EditorHost): void {
    this.host = host;
  }

  /** Leave edit mode if on, and forget the host. The host loop calls this on dispose. */
  detach(): void {
    this.exit();
    this.host = null;
  }

  /**
   * Listen.
   *
   * @param listener The listener.
   * @returns A function that stops listening.
   */
  on(listener: (event: EditorEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Pause the game and put the gizmo and the orbit on the page. Nothing moves
   * until {@link Editor.exit}.
   *
   * @returns Once the controls are up.
   * @throws {Error} When no host loop has attached the editor, or the page has no renderer.
   */
  enter(): Promise<void> {
    if (this.entering) return this.entering;
    if (this.active) return Promise.resolve();
    const host = this.host;
    if (host === null)
      throw new Error('gameable: the editor has no game: no host loop attached it');
    if ((host.engine as Partial<Engine>).renderer === undefined)
      throw new Error('gameable: the editor needs a page with a renderer');
    this.epoch += 1;
    const epoch = this.epoch;
    const entering = (async () => {
      const controls = await (host.controls ?? threeControls)(host.engine);
      // Right after a load the guest has its actors before the page has their
      // transforms (they come with the first steps): pausing now would list
      // every actor at the origin, so wait for them first.
      await this.placed(epoch);
      if (epoch !== this.epoch) {
        // exit() came while the controls loaded: stand down, never pause.
        controls.gizmo.dispose();
        controls.orbit.dispose();
        return;
      }
      host.pause.push('editor');
      this.inputWasSuspended = host.input?.suspended ?? false;
      if (!this.inputWasSuspended) host.input?.suspend();
      this.held = null;
      const camera = host.engine.camera;
      this.savedCamera = {
        position: camera.position.clone(),
        quaternion: [
          camera.quaternion.x,
          camera.quaternion.y,
          camera.quaternion.z,
          camera.quaternion.w,
        ],
      };
      // The orbit starts from where the game's camera looks.
      controls.orbit.target
        .copy(camera.position)
        .add(camera.getWorldDirection(new Vector3()).multiplyScalar(4));
      controls.gizmo.setMode(this.mode);
      this.applySnap(controls);
      controls.gizmo.addEventListener('dragging-changed', (event) => {
        controls.orbit.enabled = !(event.value as boolean);
      });
      controls.gizmo.addEventListener('objectChange', () => {
        const actor = this.selectedId === null ? undefined : this.byId.get(this.selectedId);
        if (actor)
          this.moveTo(actor, this.handle.position, this.handle.quaternion, this.handle.scale, [
            MODE_PART[this.mode],
          ]);
      });
      host.engine.scene.add(this.handle);
      host.engine.scene.add(controls.gizmo.getHelper());
      const canvas = host.engine.renderer.domElement;
      const doc = (canvas as { ownerDocument?: Document }).ownerDocument;
      this.savedTabIndex = doc ? canvas.tabIndex : null;
      canvas.addEventListener('pointerdown', this.onPointerDown);
      canvas.addEventListener('pointerup', this.onPointerUp);
      canvas.addEventListener('contextmenu', this.onContextMenu);
      const keys = keyTargetOf(canvas);
      keys.addEventListener('keydown', this.onKeyDown as EventListener);
      keys.addEventListener('keyup', this.onKeyUp as EventListener);
      keys.addEventListener('blur', this.onBlur);
      this.controls = controls;
      this.rows = null;
      controls.gizmo.getHelper().userData.debug = true;
      this.navigationPosition.copy(camera.position);
      this.navigationRotation.copy(camera.quaternion);
      this.session = new EditorViewport(
        this,
        host,
        controls,
        (id) => this.entitiesOf(id),
        (id) => {
          this.emit({ type: 'piloted', id });
        },
      );
      if (this.colliders) this.session.colliders.set(true);
      this.emit({ type: 'entered' });
    })().finally(() => {
      if (this.entering === entering) this.entering = null;
    });
    this.entering = entering;
    return entering;
  }

  /**
   * Put every moved thing back, restore the camera, take the controls off the
   * page and let time run again. Nothing is kept: a layout is kept by saving
   * the level file and reloading the game. A body the editor moved is put
   * back as a teleport, so one that was moving when the game paused is at
   * rest afterwards. Called while {@link Editor.enter} is still loading the
   * controls, it cancels that enter.
   */
  exit(): void {
    this.epoch += 1;
    this.entering = null;
    const controls = this.controls;
    const host = this.host;
    if (controls === null || host === null) return;
    this.session?.dispose();
    this.session = null;
    this.navigating = false;
    for (const [entity, was] of this.kept)
      this.writeEntity(entity, was.position, was.rotation, was.scale);
    this.kept.clear();
    this.offsets.clear();
    controls.gizmo.detach();
    this.selectedId = null;
    const canvas = host.engine.renderer.domElement;
    if (this.savedTabIndex !== null) canvas.tabIndex = this.savedTabIndex;
    this.savedTabIndex = null;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('contextmenu', this.onContextMenu);
    const keys = keyTargetOf(canvas);
    keys.removeEventListener('keydown', this.onKeyDown as EventListener);
    keys.removeEventListener('keyup', this.onKeyUp as EventListener);
    keys.removeEventListener('blur', this.onBlur);
    this.flying.clear();
    this.flyFast = false;
    host.engine.scene.remove(this.handle);
    host.engine.scene.remove(controls.gizmo.getHelper());
    controls.gizmo.dispose();
    controls.orbit.dispose();
    if (this.savedCamera) {
      const camera = host.engine.camera;
      camera.position.copy(this.savedCamera.position);
      const q = this.savedCamera.quaternion;
      camera.quaternion.set(q[0], q[1], q[2], q[3]);
      camera.updateMatrixWorld(true);
      this.savedCamera = null;
    }
    this.held = null;
    if (!this.inputWasSuspended) host.input?.resume();
    host.pause.pop('editor');
    this.controls = null;
    this.rows = null;
    this.emit({ type: 'exited' });
  }

  /** Read the guest's actors again: after a prop changed, say. */
  refresh(): void {
    this.rows = null;
  }

  /**
   * Every actor the guest has, with where the page draws it.
   *
   * @returns The actors, in spawn order.
   */
  actors(): EditorActor[] {
    if (this.rows === null) this.rows = this.readRows();
    for (const actor of this.rows) this.readTransform(actor);
    return this.rows.map((actor) => ({ ...actor }));
  }

  /**
   * The class names the running game's actors have.
   *
   * @returns Unique names, in first-seen order.
   */
  classes(): string[] {
    return [...new Set(this.actors().map((actor) => actor.class))];
  }

  /**
   * The actor drawn under a point of the canvas.
   *
   * @param ndcX -1 (left) to 1 (right).
   * @param ndcY -1 (bottom) to 1 (top).
   * @returns The actor, or null.
   */
  pick(ndcX: number, ndcY: number): EditorActor | null {
    const host = this.host;
    if (host === null) return null;
    this.actors();
    this.ndc.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndc, host.engine.camera);
    const gizmoHelper = this.controls?.gizmo.getHelper();
    for (const hit of this.raycaster.intersectObjects(host.engine.graph.root.children, true)) {
      if (gizmoHelper && this.under(hit.object, gizmoHelper)) continue;
      if (!this.drawn(hit.object)) continue;
      const actor = this.actorOf(hit.object);
      if (actor) return { ...actor };
    }
    // Something drawn by nothing but a body (a trigger volume): the physics ray finds it.
    const hit = this.castRay(ndcX, ndcY);
    if (hit !== null) {
      const actor = this.byEntity.get(host.adapter.entityOfBody(hit.body));
      const root = actor ? host.engine.graph.get(actor.entity) : undefined;
      if (actor && (!root || this.drawn(root)) && !this.session?.visibility.isHidden(actor.id))
        return { ...actor };
    }
    return null;
  }

  /**
   * Select an actor: the gizmo attaches to it when a level placed it. It
   * holds the editor's handle, stood where the actor's root is, since a root
   * may be an empty component with nothing drawn for it.
   *
   * @param id The actor's id, or null for none.
   */
  select(id: number | null): void {
    const host = this.host;
    const controls = this.controls;
    if (host === null || controls === null) return;
    this.actors();
    const actor = id === null ? undefined : this.byId.get(id);
    controls.gizmo.detach();
    this.selectedId = actor?.id ?? null;
    if (actor?.editable) {
      this.placeHandle(actor);
      controls.gizmo.attach(this.handle);
    }
    this.emit({ type: 'selected', id: this.selectedId });
  }

  /**
   * Switch the gizmo between moving, turning and scaling.
   *
   * @param mode The mode.
   */
  setTransformMode(mode: EditorTransformMode): void {
    this.mode = mode;
    this.controls?.gizmo.setMode(mode);
  }

  /**
   * Snap moves to a quarter metre, turns to 15 degrees and scales to a tenth.
   *
   * @param on Whether to snap.
   */
  snap(on: boolean): void {
    this.snapping = on;
    if (this.controls) this.applySnap(this.controls);
  }

  /**
   * Move, turn or scale an actor from numbers (an inspector's fields), the
   * way the gizmo would.
   *
   * @param id The actor's id.
   * @param transform What to change.
   */
  setTransform(id: number, transform: EditorTransform): void {
    const host = this.host;
    if (host === null || !this.active) return;
    this.actors();
    const actor = this.byId.get(id);
    if (!actor?.editable) return;
    const { position, rotation, yaw, scale } = transform;
    S_P.set(actor.position[0], actor.position[1], actor.position[2]);
    S_Q.set(actor.rotation[0], actor.rotation[1], actor.rotation[2], actor.rotation[3]);
    S_S.set(actor.scale[0], actor.scale[1], actor.scale[2]);
    if (position) S_P.set(position[0], position[1], position[2]);
    if (rotation) S_Q.set(rotation[0], rotation[1], rotation[2], rotation[3]);
    else if (yaw !== undefined) {
      const half = (yaw * Math.PI) / 360;
      S_Q.set(0, Math.sin(half), 0, Math.cos(half));
    }
    if (scale) S_S.set(scale[0], scale[1], scale[2]);
    const what: EditorTransformPart[] = [];
    if (position) what.push('position');
    if (rotation || yaw !== undefined) what.push('rotation');
    if (scale) what.push('scale');
    this.moveTo(actor, S_P, S_Q, S_S, what);
    if (actor.id === this.selectedId) this.placeHandle(actor);
  }

  /**
   * The surface under a point of the canvas: where a new thing goes.
   *
   * @param ndcX -1 (left) to 1 (right).
   * @param ndcY -1 (bottom) to 1 (top).
   * @returns The point, or null when the ray meets nothing.
   */
  groundPoint(ndcX: number, ndcY: number): [number, number, number] | null {
    const hit = this.castRay(ndcX, ndcY);
    if (hit !== null) return [hit.px, hit.py, hit.pz];
    const host = this.host;
    if (host === null) return null;
    // No physics (or nothing there): the y = 0 plane.
    this.ndc.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndc, host.engine.camera);
    const { origin, direction } = this.raycaster.ray;
    if (Math.abs(direction.y) < 1e-6) return null;
    const t = -origin.y / direction.y;
    if (t < 0) return null;
    return [origin.x + direction.x * t, 0, origin.z + direction.z * t];
  }

  /**
   * Draw every body's shape as a wireframe, so a collider that does not match
   * its mesh shows.
   *
   * @param on Whether to draw them.
   */
  showColliders(on: boolean): void {
    this.colliders = on;
    this.session?.colliders.set(on);
  }

  /**
   * The levels the game declares and the one loaded.
   *
   * @returns Names, the current one and its place.
   */
  levels(): EditorLevels {
    this.actors();
    return { ...this.levelsPart, names: [...this.levelsPart.names] };
  }

  /**
   * Ask for another level. The editor does not load it: the page's driver
   * does, by reloading the game with `{"level": name}` in its options.
   *
   * @param name The level's name.
   */
  loadLevel(name: string): void {
    this.emit({ type: 'levelRequested', name });
  }

  /**
   * Remember the orbit's camera pose. The host loop calls this once per frame
   * before the adapter, which writes the camera from its own transform slot
   * every frame and would otherwise undo the orbit.
   */
  holdCamera(): void {
    const host = this.host;
    if (host === null || !this.active) return;
    const camera = host.engine.camera;
    this.held ??= { position: new Vector3(), quaternion: new Quaternion() };
    this.held.position.copy(camera.position);
    this.held.quaternion.copy(camera.quaternion);
  }

  /**
   * Put the orbit's camera pose back, fly it by the keys held down and
   * advance the orbit. The host loop calls this once per frame, after
   * interpolation.
   *
   * @param dt Seconds since the last frame, for the fly keys.
   */
  update(dt = 0): void {
    const waiters = this.frameWaiters;
    if (waiters.length) {
      this.frameWaiters = [];
      for (const resolve of waiters) resolve();
    }
    const host = this.host;
    const controls = this.controls;
    if (host === null || controls === null) return;
    if (this.held) {
      host.engine.camera.position.copy(this.held.position);
      host.engine.camera.quaternion.copy(this.held.quaternion);
    }
    if (!this.viewportFocused()) this.onBlur();
    this.session?.camera.apply();
    this.flyCamera(dt, host, controls);
    controls.orbit.update();
    this.session?.camera.apply();
    this.session?.pilot.update();
    const camera = host.engine.camera;
    const moving =
      camera.position.distanceToSquared(this.navigationPosition) > 1e-16 ||
      1 - Math.abs(camera.quaternion.dot(this.navigationRotation)) > 1e-14;
    this.navigationPosition.copy(camera.position);
    this.navigationRotation.copy(camera.quaternion);
    if (moving !== this.navigating) {
      this.navigating = moving;
      this.emit({ type: 'navigation', moving });
    }
    this.session?.camera.endFrame();
  }

  /**
   * Move the camera and the orbit's target together by the fly keys held
   * down (W A S D and the arrows along the view, Q and E or Page Down and
   * Page Up along the world's up): the orbit's distance per second, at least
   * two metres per second, and {@link FLY_SHIFT} times that with Shift.
   *
   * @param dt Seconds since the last frame.
   * @param host The host.
   * @param controls The controls.
   */
  private flyCamera(dt: number, host: EditorHost, controls: EditorControls): void {
    if (this.flying.size === 0 || dt <= 0 || controls.gizmo.dragging) return;
    const camera = host.engine.camera;
    camera.getWorldDirection(FLY_FWD);
    FLY_RIGHT.crossVectors(FLY_FWD, WORLD_UP);
    if (FLY_RIGHT.lengthSq() < 1e-6) FLY_RIGHT.set(1, 0, 0).applyQuaternion(camera.quaternion);
    FLY_RIGHT.normalize();
    FLY_MOVE.set(0, 0, 0);
    for (const code of this.flying) {
      const [x, y, z] = FLY_KEYS[code];
      FLY_MOVE.addScaledVector(FLY_RIGHT, x)
        .addScaledVector(WORLD_UP, y)
        .addScaledVector(FLY_FWD, z);
    }
    if (FLY_MOVE.lengthSq() < 1e-12) return;
    const speed =
      this.cameraSpeed.at(camera.position.distanceTo(controls.orbit.target)) *
      (this.flyFast ? FLY_SHIFT : 1);
    FLY_MOVE.normalize().multiplyScalar(speed * dt);
    camera.position.add(FLY_MOVE);
    controls.orbit.target.add(FLY_MOVE);
  }

  /** @returns Resolves on the host loop's next `update()`. */
  private nextFrame(): Promise<void> {
    return new Promise((resolve) => {
      this.frameWaiters.push(resolve);
    });
  }

  /**
   * @returns Whether the page has a transform for the level's actors: all
   * arrive with one step, so one placed editable actor says they are there.
   */
  private anyPlaced(): boolean {
    const host = this.host;
    if (host === null) return true;
    const editable = this.readRows().filter((actor) => actor.editable);
    return (
      editable.length === 0 ||
      editable.some(
        (actor) =>
          host.engine.graph.get(actor.entity) !== undefined ||
          host.adapter.transforms.has(actor.entity),
      )
    );
  }

  /**
   * Wait, a frame at a time, until the level's actors are placed on the page,
   * for at most {@link PLACE_FRAMES} frames, or until an exit cancels the enter.
   *
   * @param epoch The enter's epoch.
   */
  private async placed(epoch: number): Promise<void> {
    for (
      let frame = 0;
      frame < PLACE_FRAMES && epoch === this.epoch && !this.anyPlaced();
      frame += 1
    )
      await this.nextFrame();
  }

  /**
   * @param event What happened.
   */
  private emit(event: EditorEvent): void {
    if (event.type === 'changed') this.session?.pilot.actorChanged(event.id);
    if (event.type === 'selected' || event.type === 'changed') this.session?.showFlags.refresh();
    for (const listener of this.listeners) listener(event);
  }

  /**
   * @param controls The controls to set the snaps on.
   */
  private applySnap(controls: EditorControls): void {
    controls.gizmo.setTranslationSnap(this.snapping ? TRANSLATION_SNAP : null);
    controls.gizmo.setRotationSnap(this.snapping ? ROTATION_SNAP : null);
    controls.gizmo.setScaleSnap(this.snapping ? SCALE_SNAP : null);
  }

  /**
   * Canvas pixels to normalised device coordinates.
   *
   * @param clientX Page x.
   * @param clientY Page y.
   * @returns ndc x and y.
   */
  private toNdc(clientX: number, clientY: number): [number, number] {
    const rect = this.host?.engine.renderer.domElement.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return [0, 0];
    return [
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    ];
  }

  /**
   * @param ndcX -1 to 1.
   * @param ndcY -1 to 1.
   * @returns The closest physics hit along the ray through the point, or null.
   */
  private castRay(
    ndcX: number,
    ndcY: number,
  ): { body: number; px: number; py: number; pz: number } | null {
    const host = this.host;
    if (host === null || host.physics === null) return null;
    this.ndc.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndc, host.engine.camera);
    const { origin, direction } = this.raycaster.ray;
    return host.physics.raycast(
      [origin.x, origin.y, origin.z],
      [direction.x, direction.y, direction.z],
      RAY_REACH,
      ANY_LAYER,
    );
  }

  /**
   * @param object A scene object.
   * @param root Another.
   * @returns Whether `object` is `root` or under it.
   */
  private under(object: Object3D, root: Object3D): boolean {
    for (let o: Object3D | null = object; o !== null; o = o.parent) if (o === root) return true;
    return false;
  }

  /**
   * What a click hit that is no actor: the guest entity of scenery the game
   * spawned from code or of a body with nothing drawn, 0 for the page's own
   * objects, null when it hit nothing.
   *
   * @param ndcX -1 (left) to 1 (right).
   * @param ndcY -1 (bottom) to 1 (top).
   * @returns The entity, 0 or null.
   */
  private entityUnder(ndcX: number, ndcY: number): number | null {
    const host = this.host;
    if (host === null) return null;
    this.ndc.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndc, host.engine.camera);
    const gizmoHelper = this.controls?.gizmo.getHelper();
    for (const hit of this.raycaster.intersectObjects(host.engine.graph.root.children, true)) {
      if (gizmoHelper && this.under(hit.object, gizmoHelper)) continue;
      if (!this.drawn(hit.object)) continue;
      for (let o: Object3D | null = hit.object; o !== null; o = o.parent) {
        const entity = host.engine.graph.idOf(o);
        if (entity !== 0) return entity;
      }
      return 0;
    }
    const hit = this.castRay(ndcX, ndcY);
    return hit === null ? null : host.adapter.entityOfBody(hit.body);
  }

  /**
   * The actor an object belongs to: the first entity up its parents that an
   * actor's component is.
   *
   * @param object A scene object.
   * @returns The actor, or undefined.
   */
  private drawn(object: Object3D): boolean {
    for (let node: Object3D | null = object; node; node = node.parent)
      if (!node.visible) return false;
    return true;
  }

  private actorOf(object: Object3D): EditorActor | undefined {
    const graph = this.host?.engine.graph;
    if (!graph) return undefined;
    for (let o: Object3D | null = object; o !== null; o = o.parent) {
      const entity = graph.idOf(o);
      if (entity !== 0) {
        const actor = this.byEntity.get(entity);
        if (actor) return actor;
      }
    }
    return undefined;
  }

  /**
   * Read the guest's actors from a snapshot's header.
   *
   * @returns The actors, without their transforms yet.
   */
  private readRows(): EditorActor[] {
    this.byEntity.clear();
    this.byId.clear();
    const host = this.host;
    if (host === null) return [];
    let user: FoldedState | undefined;
    try {
      user = peekSnapshotHeader(host.snapshot()).user as FoldedState | undefined;
    } catch {
      return [];
    }
    const folded = user?.__gameableActors === 1 ? user : undefined;
    const levels = folded?.levels;
    this.levelsPart = {
      names: Array.isArray(levels?.names) ? levels.names : [],
      current: typeof levels?.current === 'string' ? levels.current : null,
      place: typeof levels?.place === 'string' ? levels.place : null,
    };
    const rows = folded?.actors?.rows ?? [];
    const actors: EditorActor[] = [];
    for (const row of rows) {
      const actor: EditorActor = {
        id: row.id,
        entity: row.entity,
        class: row.class,
        name: row.name,
        tags: [...row.tags],
        props: { ...(row.props as Record<string, unknown>) },
        editable: row.source !== undefined,
        ...(row.source ? { source: { ...row.source } } : {}),
        position: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        yaw: 0,
        scale: [1, 1, 1],
      };
      actors.push(actor);
      this.byId.set(actor.id, actor);
      for (const entity of Object.values(row.components)) this.byEntity.set(entity, actor);
      this.byEntity.set(row.entity, actor);
      this.componentsOf.set(
        actor.id,
        Object.values(row.components).filter((entity) => entity !== row.entity),
      );
    }
    return actors;
  }

  /**
   * Fill an actor's transform from where the page draws it.
   *
   * @param actor The actor.
   */
  private readTransform(actor: EditorActor): void {
    const host = this.host;
    if (host === null) return;
    const object = host.engine.graph.get(actor.entity);
    if (object) {
      actor.position = [object.position.x, object.position.y, object.position.z];
      actor.rotation = [
        object.quaternion.x,
        object.quaternion.y,
        object.quaternion.z,
        object.quaternion.w,
      ];
      actor.scale = [object.scale.x, object.scale.y, object.scale.z];
    } else if (host.adapter.transforms.has(actor.entity)) {
      const p = host.adapter.transforms.getPosition(actor.entity, this.p3);
      const q = host.adapter.transforms.getQuaternion(actor.entity, this.q4);
      actor.position = [p[0], p[1], p[2]];
      actor.rotation = [q[0], q[1], q[2], q[3]];
    }
    actor.yaw = yawOf(actor.rotation);
  }

  /**
   * Stand the handle where an actor's root is, so the gizmo picks up from there.
   *
   * @param actor The actor.
   */
  private placeHandle(actor: EditorActor): void {
    this.readTransform(actor);
    this.handle.position.set(actor.position[0], actor.position[1], actor.position[2]);
    this.handle.quaternion.set(
      actor.rotation[0],
      actor.rotation[1],
      actor.rotation[2],
      actor.rotation[3],
    );
    this.handle.scale.set(actor.scale[0], actor.scale[1], actor.scale[2]);
  }

  /**
   * Where an entity is on the page: its object when one is drawn, else the store.
   *
   * @param entity The entity.
   * @returns Its transform, or null when the page has nothing for it.
   */
  private transformOf(entity: number): Kept | null {
    const host = this.host;
    if (host === null) return null;
    const object = host.engine.graph.get(entity);
    if (object)
      return {
        position: [object.position.x, object.position.y, object.position.z],
        rotation: [
          object.quaternion.x,
          object.quaternion.y,
          object.quaternion.z,
          object.quaternion.w,
        ],
        scale: [object.scale.x, object.scale.y, object.scale.z],
      };
    if (!host.adapter.transforms.has(entity)) return null;
    const p = host.adapter.transforms.getPosition(entity, this.p3);
    const q = host.adapter.transforms.getQuaternion(entity, this.q4);
    return { position: [p[0], p[1], p[2]], rotation: [q[0], q[1], q[2], q[3]], scale: [1, 1, 1] };
  }

  /**
   * The first move of an actor: keep where its root and components are, and
   * each component's offset from the root, so they move as one.
   *
   * @param actor The actor.
   * @param root Where its root is.
   */
  private keep(actor: EditorActor, root: Kept): void {
    this.kept.set(actor.entity, root);
    // Preserve the requested S_* pose passed to moveTo while recording offsets.
    ROOT_M.compose(
      C_P.set(root.position[0], root.position[1], root.position[2]),
      C_Q.set(root.rotation[0], root.rotation[1], root.rotation[2], root.rotation[3]),
      C_S.set(root.scale[0], root.scale[1], root.scale[2]),
    ).invert();
    const offsets = new Map<number, Matrix4>();
    for (const entity of this.componentsOf.get(actor.id) ?? []) {
      const was = this.transformOf(entity);
      if (was === null) continue;
      this.kept.set(entity, was);
      CHILD_M.compose(
        C_P.set(was.position[0], was.position[1], was.position[2]),
        C_Q.set(was.rotation[0], was.rotation[1], was.rotation[2], was.rotation[3]),
        C_S.set(was.scale[0], was.scale[1], was.scale[2]),
      );
      offsets.set(entity, new Matrix4().multiplyMatrices(ROOT_M, CHILD_M));
    }
    this.offsets.set(actor.id, offsets);
  }

  /**
   * An actor moved (the gizmo, or `setTransform`): keep where it was the
   * first time, write its root and components through, and say so.
   *
   * @param actor The actor.
   * @param position The root's new position.
   * @param quaternion The root's new rotation.
   * @param scale The root's new scale.
   * @param what The parts the edit moved, for the event.
   */
  private moveTo(
    actor: EditorActor,
    position: Vector3,
    quaternion: Quaternion,
    scale: Vector3,
    what: EditorTransformPart[],
  ): void {
    if (!this.kept.has(actor.entity)) {
      const root = this.transformOf(actor.entity);
      if (root === null) return;
      this.keep(actor, root);
    }
    this.writeEntity(
      actor.entity,
      [position.x, position.y, position.z],
      [quaternion.x, quaternion.y, quaternion.z, quaternion.w],
      [scale.x, scale.y, scale.z],
    );
    const offsets = this.offsets.get(actor.id);
    if (offsets?.size) {
      ROOT_M.compose(position, quaternion, scale);
      for (const [entity, offset] of offsets) {
        CHILD_M.multiplyMatrices(ROOT_M, offset).decompose(C_P, C_Q, C_S);
        this.writeEntity(
          entity,
          [C_P.x, C_P.y, C_P.z],
          [C_Q.x, C_Q.y, C_Q.z, C_Q.w],
          [C_S.x, C_S.y, C_S.z],
        );
      }
    }
    this.readTransform(actor);
    this.emit({
      type: 'changed',
      id: actor.id,
      what,
      position: actor.position,
      rotation: actor.rotation,
      yaw: actor.yaw,
      scale: actor.scale,
    });
  }

  /**
   * Write an entity's transform to its object, the store and its body, as a teleport.
   *
   * @param entity The entity.
   * @param position xyz.
   * @param rotation xyzw.
   * @param scale xyz.
   */
  private writeEntity(
    entity: number,
    position: readonly [number, number, number],
    rotation: readonly [number, number, number, number],
    scale: readonly [number, number, number],
  ): void {
    const host = this.host;
    if (host === null) return;
    const object = host.engine.graph.get(entity);
    if (object) {
      object.position.set(position[0], position[1], position[2]);
      object.quaternion.set(rotation[0], rotation[1], rotation[2], rotation[3]);
      object.scale.set(scale[0], scale[1], scale[2]);
    }
    host.adapter.setTransformFromHost(entity, WRITE, position, rotation, scale);
    const body = host.adapter.bodyOfEntity(entity);
    if (body !== undefined)
      host.adapter.setBodyTransform(
        body,
        { x: position[0], y: position[1], z: position[2] },
        { x: rotation[0], y: rotation[1], z: rotation[2], w: rotation[3] },
        true,
      );
  }
}

/**
 * Make an editor. The host loop does this and publishes it.
 *
 * @returns The editor, not yet attached.
 * @example
 * ```ts
 * import { createEditor, publishEditor } from 'gameable/host';
 *
 * publishEditor(createEditor());
 * ```
 */
export function createEditor(): Editor {
  return new Editor();
}

/** The scene type, re-exported for a host that draws the colliders. */
export type { Scene };
