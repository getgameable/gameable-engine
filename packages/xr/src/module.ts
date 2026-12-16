/**
 * The `xr` engine module: one shared part any game switches on. It shows "Enter VR" on a headset and "View in
 * your room" on a phone whose browser can (nothing on a laptop), runs the session, lets the headset track the head,
 * maps the controllers onto the game's existing input, places the content on a real floor or table on a phone (a
 * tap puts it there, two fingers resize and turn it), and shows the test readout.
 *
 * The scene never moves: the camera gets a parent, the rig (`views.ts`), whose transform puts the content where the
 * viewer should see it. Entering reparents the camera into the rig; leaving puts it back, exactly as it was. Four
 * views: life-size and tabletop stand the content in front of the viewer; over the shoulder and through the eyes
 * follow the game's hero (`follow`) by the comfort rules (`comfort.ts`: hold, then glide or snap, narrowed while
 * moving, the real floor always the floor). The panel and the page's view switch offer only the views the game lists.
 * A fixed view reads `content()` every frame (a hero walking through rooms on a table stays on the table), and the
 * stick's walk and turns go through the real target, so the two never undo each other. A trigger pull off the
 * panel (or a phone's tap) reaches the game first as a ray (`press`), then as its click.
 *
 * Needs `createEngine({ xr: true })` (the loop on the renderer's clock) and, on a Quest or an Android phone, the
 * WebGL backend ({@link pickXrBackend}): the module says so in `support`/`available` rather than failing.
 */
import type { EngineContext, EngineModule, HostContext } from '@gameable/core';
import { SPLAT_LAYER_FLAG } from '@gameable/core';
import {
  BufferGeometry,
  CanvasTexture,
  SRGBColorSpace,
  CircleGeometry,
  Color,
  DoubleSide,
  PlaneGeometry,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  RingGeometry,
  Vector3,
  type Object3D,
  type PerspectiveCamera,
  type WebGPURenderer,
} from 'three/webgpu';

import { buttonRow, pillButton, XR_WORDS, type XrWords } from './buttons.js';
import {
  catchUp,
  COMFORT_DEFAULTS,
  createFollowState,
  narrowStep,
  type ComfortOptions,
  type FollowState,
} from './comfort.js';
import { clickCanvas, createKeyPresser, snapTurn, stickKeys, type SnapTurn } from './controls.js';
import { rayFloorHit, tapAction } from './floor.js';
import { createNarrow, type XrNarrow } from './narrow.js';
import {
  createPanel,
  PANEL_HANDLE,
  type PanelAngles,
  type PanelButton,
  type XrPanel,
} from './panel.js';
import { createTelemetry, type XrTelemetry, type XrTelemetryOptions } from './telemetry.js';
import { createLevers, type LeverId, type XrLeverHooks, type XrLevers } from './levers.js';
import { countPoints, createReadout, readGpuMs, type XrReadout, type XrStats } from './readout.js';
import {
  canEnter,
  detectXrSupport,
  framebufferScaleFor,
  viewsByDevice,
  type XrSupport,
} from './support.js';
import {
  applyGesture,
  fingers,
  followRig,
  headsetTarget,
  placedTarget,
  rigFor,
  SHOULDER_DEFAULTS,
  XR_VIEWS,
  type ContentFrame,
  type RealTarget,
  type RigPose,
  type ShoulderNumbers,
  type Vec3,
  type ViewNumbers,
  type XrView,
} from './views.js';

/** What the module reads of a scene's fog (three's `Fog` has near and far, `FogExp2` a density). */
interface FogLike {
  near?: number;
  far?: number;
  density?: number;
}

/** A headset view or a phone's camera view. */
export type XrMode = 'vr' | 'ar';

/** The two views that follow the game's hero. */
export type FollowView = 'overShoulder' | 'throughEyes';

/** The distances behind the fixed views, and how far behind the shoulder the over-the-shoulder view stands. */
export type XrNumbers = ViewNumbers & { readonly shoulder?: ShoulderNumbers };

/** What a game tells a following view (over the shoulder, through the eyes) about its hero. */
export interface XrFollow {
  /**
   * Where the hero stands this frame: the FLOOR point under it (scene units) and the yaw it faces (the game's own
   * look, so the stick's forward is the hero's forward), or null to hold the last. Read every frame while such a
   * view is on. The module adds the shoulder's offset itself for `overShoulder` (`numbers.shoulder`: 1.6 m back,
   * 0.45 m right) unless the sample names its own `offset`: where the viewer stands from the point in the view's
   * frame, metres right, up and back (`[0.35, 0, 1.7]` behind a shoulder; `[0, 0, -0.25]` a hand ahead of the
   * eyes); it turns with the facing. Its `up` raises the floor the viewer stands on (the real floor stays the
   * floor: a person sees from their own height above it).
   */
  readonly at: (view: FollowView) => { at: Vec3; facing: number; offset?: Vec3 } | null;
  /**
   * Turn the hero's look by this yaw (radians, positive left): the right stick's turn goes to the game, so the
   * hero and the view turn together and walking stays in the direction looked. A game that looks with the locked
   * mouse passes `(r) => input.look(-r / sensitivity, 0)` (the input module's look turn, in the mouse's pixels).
   * Without it the rig turns, and the next catch-up undoes it.
   */
  readonly turn?: (radians: number) => void;
}

/** What a game sets up: which views it offers, where its content stands, what to show in a room. */
export interface XrOptions {
  /**
   * The views offered in each mode, the first the default; the in-headset panel and the page's view button offer
   * these and no others. Defaults to life-size then tabletop in both. A following view (`overShoulder`,
   * `throughEyes`) needs `follow`.
   */
  readonly views?: { readonly vr?: readonly XrView[]; readonly ar?: readonly XrView[] };
  /**
   * Where the content stands and faces in the scene, read when a view starts and when it is placed. Defaults to
   * the origin facing +z.
   */
  readonly content?: () => ContentFrame;
  /** Where the hero stands each frame, for the following views; and how the stick turns it. */
  readonly follow?: XrFollow;
  /**
   * Comfort in a headset: turns smoothly (default) or in steps; a following view's catch-up as a glide (default) or
   * a snap; the view narrowed while it moves (default on). Every default is the safe one.
   */
  readonly comfort?: ComfortOptions;
  /**
   * The distances behind the fixed views, and how far behind the shoulder the over-the-shoulder view stands. A
   * function is asked whenever a fixed view is applied (a selector's hall at a tenth of its size, a game's rooms
   * at a twentieth).
   */
  readonly numbers?: XrNumbers | (() => XrNumbers);
  /**
   * What stays visible in a phone's camera view: `'characters'` (the default) keeps the studio characters (the
   * objects the character bridge flags, or any object with `userData.xrKeep = true`) and the lights, and hides
   * the rest (the place, floors, walls, the sky); `'all'` keeps everything. A function is asked when the view
   * starts (a game whose selector wants the heroes alone and whose rooms want everything).
   */
  readonly arShow?: 'all' | 'characters' | (() => 'all' | 'characters');
  /**
   * The buttons: `false` for none (the page makes its own and calls `enter`), or where they go (a `container`: the
   * buttons flow inside it with the page's own; none: a row floating along the bottom) and their words.
   */
  readonly buttons?: false | { readonly container?: HTMLElement; readonly words?: XrWords };
  /** The test readout (frames a second, points, eyes). Default `false`. */
  readonly readout?: boolean;
  /**
   * Plain words for a fault the page can see in its characters' own stats ("drawing order broken: Elara"), or ''
   * when all is well; read every frame, shown as a red line on the card and the page's readout.
   */
  readonly warning?: () => string;
  /**
   * The page's own controls for the in-headset panel (a headset shows no page): Start talking, the microphone.
   * Each mirrors a page button's words and presses it. The module adds the size switch and Leave itself. A
   * function is asked when the view starts and on every `refreshPanel()` (a game whose controls change with
   * its phase: choosing a hero, then playing).
   */
  readonly panel?: readonly PanelButton[] | (() => readonly PanelButton[]);
  /**
   * The headset-to-desk log: every few seconds the page sends the session's state, the frame budget, the drawing
   * size, the inputs and every event to this address (`POST`, JSON lines). Off when omitted.
   */
  readonly telemetry?: XrTelemetryOptions;
  /**
   * The test levers, each a button on the page and on the in-headset panel, the setting in force on the card. The
   * drawing-size and foveation levers need nothing from the page; the detail and points levers need the page's hooks.
   * Nothing moves by itself: the defaults stay as they are until a person presses.
   */
  readonly levers?: XrLeverHooks | false;
  /** Where the levers start (a headset test order: the lightest first); the defaults when omitted. */
  readonly leversStart?: Partial<Record<LeverId, string>>;
  /** Remember the levers for the tab under this key. */
  readonly leversRemember?: string;
  /**
   * The safety net: leave the headset view by itself when it draws fewer than `minFps` frames a second for
   * `forSeconds` (default 15 for 6), or when no frame comes for `stallSeconds` (default 5). Measured on timers,
   * not on drawn frames, so it works when the graphics card is starved. `false` turns it off.
   */
  readonly watchdog?: false | { minFps?: number; forSeconds?: number; stallSeconds?: number };
  /**
   * The page says it is loading (a level or a place on its way, the first character not yet standing): the safety
   * net waits while this answers true. Loading is not a stall (a phone's room view was once left while its room
   * was loading, at 0 frames a second).
   */
  readonly busy?: () => boolean;
  /**
   * Walking in a headset's fixed views: `'rig'` (the default) moves the person with the left stick along the way
   * they face, at `speed` metres a second, never through the content (`obstacles`, 0.5 m short); on a table view
   * the stick moves the table instead. `'keys'` presses W A S D for a game that walks itself; `'none'` neither. In
   * the following views the left stick is always the game's W A S D (the hero walks, the view follows). A
   * function is asked each frame (a game whose hall walks the person and whose rooms walk the hero).
   */
  readonly walk?: 'rig' | 'keys' | 'none' | (() => 'rig' | 'keys' | 'none');
  /** Walking speed, metres a second. Default 1.5. */
  readonly speed?: number;
  /** World points the person cannot walk into (the characters' feet). Defaults to the content's anchor. */
  readonly obstacles?: () => readonly Vec3[];
  /** The view buttons (one per other view the game lists) on the in-headset panel. Default true; a talk page may keep them on the flat page. */
  readonly panelSize?: boolean;
  /** A way back on the flat page (the start page of the tests): a pill link, shown when no view is on. */
  readonly back?: { readonly href: string; readonly words?: string };
  /**
   * An address on the desk that answers at once (`/desk-alive`): asked every ten seconds while the flat page shows;
   * when it does not answer the flat page says "The desk is not answering; try again in a moment." and the log
   * (which queues) notes how long it was silent.
   */
  readonly desk?: string;
  /** Run before a view is asked for, on the same press (a talk page asks for the microphone here). */
  readonly beforeEnter?: (mode: XrMode) => Promise<void>;
  /** Lines shown on a card by the content in a headset (the talk state, the words heard), or null for none. */
  readonly caption?: () => readonly string[] | null;
  /**
   * The one-button speed test: steps run inside the headset, a few seconds each, logged, a table after. The
   * steps may be a function, asked when the test starts (the steps of the phase the game is in).
   */
  readonly speedTest?: {
    readonly steps: readonly SpeedStep[] | (() => readonly SpeedStep[]);
    /** Put the page back as it was before the test. */
    readonly reset?: () => Promise<void> | void;
    /** What the page knows about its characters' textures and buffers, for the log. */
    readonly describe?: () => Record<string, unknown>;
    /** What the characters' runtimes run right now (skin kind, passes, sort mode, share), read from their stats. */
    readonly inForce?: () => unknown;
    /**
     * One plain line under the table once the test is done (a page names its three biggest costs from the results, in
     * words a person reads: "Biggest costs: the shadow pass, the rain, the lights"). Nothing when omitted.
     */
    readonly summary?: (results: readonly SpeedResult[]) => string;
  };
  /** Controllers onto the game's input. Default `true`. */
  readonly controls?: boolean;
  /** The headset drawing size factor; by device when omitted ({@link framebufferScaleFor}). */
  readonly framebufferScale?: number;
  /**
   * Ask for both eyes in one pass (multiview) when a headset view starts: the renderer's own setting
   * (`createEngine({ renderer: { multiview } })`) decides unless this says otherwise; the eyes lever and
   * `setMultiview` change it for the next entry. `renderer.xr.useMultiview()` says what the browser gave.
   */
  readonly multiview?: boolean;
  /** What the browser answered already (the page asked to pick the backend); asked again when omitted. */
  readonly support?: XrSupport;
  /**
   * The page element shown over a phone's camera view (`dom-overlay`): the module's buttons and readout are put
   * in it. Defaults to a full-screen layer of the module's own. A page that wants its own panels seen in the room
   * passes `document.body` and makes its backgrounds see-through under `html.xr-ar`.
   */
  readonly overlay?: HTMLElement;
}

/** One step of the speed test. */
export interface SpeedStep {
  /** Plain words for the table. */
  readonly label: string;
  /** Put the setting in place. */
  readonly apply: () => Promise<void> | void;
  /** Seconds to measure after the first second is discarded. Default 3 (at least 3). */
  readonly seconds?: number;
  /** The level the step tests ('512'): a step cut as too slow skips the rest of its group. */
  readonly group?: string;
  /** The setting is read when a view starts (the eyes' passes, the drawing size): run after a fresh entry, last. */
  readonly needsEntry?: boolean;
}

/** One measured step. */
export interface SpeedResult {
  label: string;
  /** The levers' settings in force (the ids' words: the log's names; the drawing size and the eyes' passes as entered). */
  levers: Record<string, string> | null;
  fps: number;
  points: number;
  cpuMs: number;
  gpuMs: number | null;
  /** True when the step was cut short under 15 frames a second ("too slow"). */
  cut: boolean;
  /** True when the step was not run because an earlier step of its group was too slow. */
  skipped?: boolean;
  /** Half-second samples the median came from, and their spread. */
  samples?: number;
  spread?: [number, number];
  /** What the runtimes ran during the step, from their own stats (the page's `inForce`). */
  inForce?: unknown;
}

/** The module's events. */
export interface XrEvents {
  /** A view started. */
  start: { mode: XrMode; view: XrView };
  /** The view ended; the page is as before. */
  end: { mode: XrMode };
  /** The content was placed (a phone) or the view changed. */
  placed: { view: XrView; target: RealTarget };
  /** The browser answered, and the buttons are decided. */
  ready: { vr: boolean; ar: boolean };
  /**
   * A controller's trigger was pulled off the panel, or a phone's screen was tapped: the pointing ray in scene
   * units (through the rig), so a game can pick what it points at (a hero to choose, a foe to aim at). A
   * listener that uses the press sets `handled = true`: the module then neither clicks the canvas for it nor,
   * on a phone, places the content again.
   */
  press: { hand: XRHandedness; origin: Vec3; direction: Vec3; handled: boolean };
  /**
   * The floor was tapped once the content stands in the room (a phone: the spot the ring shows; a headset: where
   * the controller's ray meets the real floor), and no `press` listener took the tap (`floor.ts` has the rule).
   * `point` is the spot and `head` the person's head, both in scene units (through the rig), so a game sends its
   * character walking there and has it arrive facing the person. A listener that sends the character sets
   * `handled = true`: the module then marks the spot with a ring until `mark(null)` and does not place the content
   * again. With nobody listening, or `handled` left false, a phone places the content there as before and a
   * headset's trigger stays the game's click.
   */
  floor: { hand: XRHandedness; point: Vec3; head: Vec3; handled: boolean };
}

/** What the module publishes as the `xr` service. */
export interface XrService {
  /** What the browser answered; null until `init` has asked. */
  readonly support: XrSupport | null;
  /** Which views can actually be entered on this engine's backend. */
  readonly available: { readonly vr: boolean; readonly ar: boolean };
  /** True while a headset or camera view is showing. */
  readonly presenting: boolean;
  /** The mode showing, or null. */
  readonly mode: XrMode | null;
  /** The view showing or last chosen. */
  readonly view: XrView;
  /** The camera's parent while presenting: real metres into the scene. */
  readonly rig: Group;
  /** How open the comfort tunnel is: 1 fully open (the view still), 0 at its narrowest (a glide or a smooth turn). */
  readonly tunnelOpen: number;
  /**
   * The comfort tunnel's strength: 'off' never narrows; 'light' (the default) narrows to a wide hole; 'strong' to the
   * usual 30-degree tunnel. Through the eyes it narrows only while the left stick walks the hero or the right stick
   * turns him (the person's own head is the camera: a hit or a wall push must not narrow it); in the other following
   * views while the view glides.
   */
  readonly narrowing: 'off' | 'light' | 'strong';
  setNarrowing(level: 'off' | 'light' | 'strong'): void;
  /** True once the content has been placed in a phone's camera view. */
  readonly placed: boolean;
  /** The readout's numbers, live whether the readout is shown or not. */
  readonly stats: XrStats;
  /**
   * Enter a view. Needs a user gesture (a button press). Refused with a plain-words error when the device
   * cannot.
   */
  enter(mode: XrMode, view?: XrView): Promise<void>;
  /** Leave the view; resolves when the page is back as it was. */
  exit(): Promise<void>;
  /**
   * Move the viewer's feet to a validated scene-floor point in a life-size headset view.
   *
   * @example service.teleportTo([0, 0, -2]);
   */
  teleportTo(point: Vec3): boolean;
  /** Change the view while presenting (one the game offers in this mode), or the default for the next entry. */
  setView(view: XrView): void;
  /** The views the game offers in the mode showing (or in a headset when none is). */
  offered(): readonly XrView[];
  /** The view after the one showing, round the offered list; the view switch's target. */
  nextView(): XrView | null;
  /** Rebuild the in-headset panel's buttons (the page's `panel` is asked again); nothing off a headset. */
  refreshPanel(): void;
  /** On a phone: put the content at the pointed spot now. True when there was a spot. */
  place(): boolean;
  /**
   * On a phone: a tap on the spot the ring shows, as a finger's tap on the screen is taken (`floor.ts`): before
   * placing it places; after placing, a game listening for `floor` sends its character there; else it places
   * again. The emulator rig's door (no finger in emulation). True when something was done.
   */
  tap(): boolean;
  /**
   * Mark a floor spot with a ring (scene units: where a character is walking to), or clear the mark with null. Set
   * by the module itself when a `floor` listener takes a tap; a page clears it when the character has arrived.
   */
  mark(point: Vec3 | null): void;
  /** Listen to an event; returns the function that stops listening. */
  on<K extends keyof XrEvents>(type: K, listener: (payload: XrEvents[K]) => void): () => void;
  /** The in-headset panel's buttons and their real positions (metres in the rig), for tests; empty off a headset. */
  panelLayout(): { id: string; label: string; position: [number, number, number] }[];
  /** The test levers' settings in force, by lever. */
  levers(): Record<LeverId, string>;
  /** Ask for both eyes in one pass (multiview) at the next entry; what the browser gives is `renderer.xr.useMultiview()`. */
  setMultiview(onePass: boolean): void;
  /** Whether both eyes are drawn in one pass now (false outside a headset view), and whether that was asked for. */
  readonly multiview: { readonly wanted: boolean; readonly inForce: boolean };
  /** Why the safety net left the view by itself (plain words), or null. */
  readonly leftByItself: string | null;
  /** Plain words on the card's settings line and the flat page ("Loading 256…"); null or '' clears them. */
  note(words: string | null): void;
  /** How the right stick turns now: smoothly while held (the default), or in 30-degree steps (the Turning lever). */
  readonly turnMode: 'smooth' | 'steps';
  /** The note's words now ('' for none). */
  readonly noteWords: string;
  /** The in-headset panel's buttons with their angles from the head (degrees below, degrees to the side). */
  panelAngles(): PanelAngles[];
  /** Open the in-headset panel from its handle, or rest it as the handle (the A / X button does the same). */
  togglePanel(): void;
  /** True while the full panel shows; false while it rests as the "Menu" handle. */
  readonly panelOpen: boolean;
  /** Stand this far from the content in a life-size headset view, metres. */
  setDistance(metres: number): void;
  /** Run the speed test (enters the view first when needed). Resolves with the rows when done. */
  runSpeedTest(): Promise<SpeedResult[]>;
  /** The last speed test's rows. */
  readonly speedResults: readonly SpeedResult[];
  /** Move a lever to a setting by its words (`'256'`, `'80 %'`, `'medium'`, `'a quarter'`); false when unknown. */
  setLever(id: LeverId, setting: string): Promise<boolean>;
  /** Put a line in the headset-to-desk log (nothing without `telemetry`). */
  log(kind: string, data?: Record<string, unknown>): void;
}

/** The module, with its service once the engine has run `init`. */
export interface XrModule extends EngineModule {
  readonly service: XrService | null;
}

/** The default views offered in each mode. */
const DEFAULT_VIEWS: readonly XrView[] = ['lifeSize', 'tabletop'];

const UP = new Vector3(0, 1, 0);
/** A squeeze within this long of the panel unfolding under the beam was aimed at its handle: taken, not a press. */
const PANEL_SETTLE_MS = 600;
/** Smooth turning's rate at full tilt, radians a second (90 degrees). */
export const TURN_RATE = Math.PI / 2;

/**
 * The walk halo's picture: a soft disc, bright at the middle and gone at its edge; null where there is no document
 * (a test without a DOM), and the halo is then a plain disc.
 *
 * @returns The texture, or null.
 */
function haloTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/**
 * The hidden things in a camera view: everything without a kept thing in it. Lights in the scene itself stay (the
 * characters are lit by them), and so does the rig.
 *
 * Recurse into groups that can receive characters after the view opens. A scenery group marked
 * `xrHideAsGroup` is hidden whole so that geometry streamed into it stays hidden too.
 *
 * @param scene The scene.
 * @param rig The rig, which stays.
 * @returns The objects hidden, to show again on leaving.
 */
export function hideRoom(scene: Object3D, rig: Object3D): Object3D[] {
  const hidden: Object3D[] = [];
  const keeps = (o: Object3D): boolean => {
    let found = false;
    o.traverse((c) => {
      if (found) return;
      if (c.userData[SPLAT_LAYER_FLAG] === true || c.userData.xrKeep === true) found = true;
    });
    return found;
  };
  const hideIn = (parent: Object3D): void => {
    for (const child of parent.children) {
      if (child === rig || (parent === scene && (child as { isLight?: boolean }).isLight === true)) continue;
      if (!child.visible || keeps(child)) continue;
      if ((child as { isGroup?: boolean }).isGroup === true && child.userData.xrHideAsGroup !== true) {
        hideIn(child);
        continue;
      }
      child.visible = false;
      hidden.push(child);
    }
  };
  hideIn(scene);
  return hidden;
}

/**
 * The engine's render context, or a plain refusal: a headless host (a room's authority) has no renderer, scene or
 * camera. The core's own `requireRenderContext` is not used here: imported from a chunk loaded late (a talk page's
 * headset part), it pulled 250 KB of the core into the page's first-load script (rolldown).
 *
 * @param host The module context as handed to `init`.
 * @param id The module's id, for the words.
 * @returns The render context.
 */
export function renderContextOf(host: HostContext, id: string): EngineContext {
  const ctx = host as Partial<EngineContext> & HostContext;
  if (ctx.renderer === undefined || ctx.scene === undefined || ctx.camera === undefined)
    throw new Error(`${id}: this module needs the engine's renderer; a headless host has none`);
  return ctx as EngineContext;
}

/**
 * Make the `xr` module.
 *
 * @param options What the game offers and where its content stands.
 * @returns The module; register it with `createEngine({ xr: true, modules: [xr(...)] })`.
 * @example
 * ```ts
 * import { createEngine } from 'gameable/core';
 * import { detectXrSupport, pickXrBackend, xr } from 'gameable/xr';
 *
 * const support = await detectXrSupport();
 * const engine = await createEngine({
 *   canvas,
 *   xr: true,
 *   renderer: { backend: pickXrBackend(support) },
 *   modules: [xr({ support, content: () => ({ anchor: [0, 0, 0], facing: 0 }), readout: true })],
 * });
 * ```
 */
export function xr(options: XrOptions = {}): XrModule {
  const words = { ...XR_WORDS, ...(options.buttons === false ? {} : options.buttons?.words) };
  const numbers = (): XrNumbers =>
    typeof options.numbers === 'function' ? options.numbers() : (options.numbers ?? {});
  const content = options.content ?? ((): ContentFrame => ({ anchor: [0, 0, 0], facing: 0 }));
  const offered = {
    vr: options.views?.vr ?? DEFAULT_VIEWS,
    ar: options.views?.ar ?? DEFAULT_VIEWS,
  };
  const arShow = options.arShow ?? 'characters';
  const controlsOn = options.controls ?? true;
  const comfort = { ...COMFORT_DEFAULTS, ...options.comfort };
  const isFollow = (v: XrView): v is FollowView => v === 'overShoulder' || v === 'throughEyes';
  /** A view's words on a button. */
  const viewWord = (v: XrView): string => words[v];

  let ctx: EngineContext | null = null;
  let renderer: WebGPURenderer | null = null;
  let camera: PerspectiveCamera | null = null;
  let support: XrSupport | null = options.support ?? null;
  let available = { vr: false, ar: false };
  let mode: XrMode | null = null;
  let view: XrView = offered.vr[0] ?? 'lifeSize';
  let session: XRSession | null = null;
  let placed = false;
  let leaving: Promise<void> | null = null;
  let leavingSession: XRSession | null = null;
  // The real target the rig is set from in a fixed view (null in a following view), and the content it was set
  // with: when the content moves (a hero walking through rooms shown on a table), the rig follows it each frame.
  let currentTarget: RealTarget | null = null;
  let appliedContent: ContentFrame | null = null;
  // The scene's fog while the table view is on: its numbers stretched by the rig's scale, to put back after.
  let stretched: { fog: FogLike; k: number; near?: number; far?: number; density?: number } | null =
    null;
  // The turns taken in a following view that has no `follow.turn`, added to the followed facing (the view is set
  // from the followed point each frame, so a turn of the rig alone would be undone by the next catch-up).
  let followTurn = 0;

  const rig = new Group();
  rig.name = 'xr-rig';
  const listeners = new Map<keyof XrEvents, Set<(payload: never) => void>>();
  const emit = <K extends keyof XrEvents>(type: K, payload: XrEvents[K]): void => {
    const set = listeners.get(type);
    if (set === undefined) return;
    for (const fn of [...set]) (fn as (p: XrEvents[K]) => void)(payload);
  };

  // What the page looked like before a view, to put back after.
  const saved = {
    parent: null as Object3D | null,
    position: new Vector3(),
    quaternion: new Quaternion(),
    layers: 1,
    background: null as unknown,
    fog: null as unknown,
    clearColor: new Color(),
    clearAlpha: 1,
    hidden: [] as Object3D[],
  };

  // The phone's floor marker and hit test: a small, thin, soft light-grey circle where the phone (or a headset's
  // controller) points, quiet on the floor (a small grey circle that does not distract).
  const reticle = new Mesh(
    new RingGeometry(0.085, 0.1, 48).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.38, depthTest: false }),
  );
  reticle.name = 'xr-reticle';
  reticle.visible = false;
  reticle.renderOrder = 9_999;
  // Where a character is walking to (a `floor` listener took a tap): a soft mint halo flat on the floor, pulsing
  // gently while she walks, fading out when the page says she has arrived (`mark(null)`).
  const goal = new Mesh(
    new CircleGeometry(0.24, 48).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({
      color: 0x74ecc6,
      transparent: true,
      opacity: 0.55,
      depthTest: false,
      depthWrite: false,
      map: haloTexture(),
    }),
  );
  goal.name = 'xr-goal';
  goal.visible = false;
  goal.renderOrder = 9_998;
  /** When the halo was lit (ms), and when its fade began (0: not fading). */
  let haloLitAt = 0;
  let haloFadeAt = 0;
  const HALO_FADE_MS = 500;
  const lightHalo = (): void => {
    haloLitAt = performance.now();
    haloFadeAt = 0;
    goal.visible = true;
  };
  const animateHalo = (): void => {
    if (!goal.visible) return;
    const now = performance.now();
    const pulse = 0.5 + 0.5 * Math.sin(((now - haloLitAt) / 900) * Math.PI * 2);
    let strength = 0.4 + 0.25 * pulse;
    if (haloFadeAt !== 0) {
      const left = 1 - (now - haloFadeAt) / HALO_FADE_MS;
      if (left <= 0) {
        goal.visible = false;
        haloFadeAt = 0;
        return;
      }
      strength *= left;
    }
    goal.material.opacity = strength;
    const scale = 1 + 0.06 * pulse;
    goal.scale.set(scale, 1, scale);
  };
  /**
   * A point in scene units taken into the rig's frame (real metres).
   *
   * @param p The scene point.
   * @returns The same point in the rig's frame.
   */
  const toRig = (p: Vec3): Vector3 => rig.worldToLocal(new Vector3(p[0], p[1], p[2]));
  /**
   * A rig-frame point (real metres) in scene units.
   *
   * @param p The point in the rig's frame.
   * @returns The same point in scene units.
   */
  const toScene = (p: Vector3): Vec3 => {
    const w = rig.localToWorld(p.clone());
    return [w.x, w.y, w.z];
  };
  let hitSource: XRHitTestSource | null = null;
  let hitViewer: XRReferenceSpace | null = null;
  const hitPoint = new Vector3();
  const hitPose = new Matrix4();
  let hitFresh = false;
  let target: RealTarget | null = null;
  const headPos = new Vector3();
  const headQuat = new Quaternion();

  // The page.
  let overlayRoot: HTMLElement | null = null;
  let ownOverlay = false;
  let row: HTMLDivElement | null = null;
  const buttons: Partial<
    Record<'vr' | 'ar' | 'place' | 'size' | 'leave' | 'menu', HTMLButtonElement>
  > = {};
  // A phone's small screen: the settings, the view switch and the test buttons are folded behind one "Menu"
  // button (they filled the screen of a Pixel: the person could not see the page to enter the room view).
  let onPhone = false;
  let menuOpen = false;
  let arHint: HTMLElement | null = null;
  let readout: XrReadout | null = null;
  const stats: XrStats = { fps: 0, points: 0, eyes: 1, cpuMs: 0, gpuMs: null, rate: null };
  let gpuReadAt = 0;

  // Controllers.
  const snap: SnapTurn = { armed: true };
  // The following views: where the view holds, and the tunnel while it moves.
  const followState: FollowState = createFollowState();
  let narrow: XrNarrow | null = null;
  let narrowing: 'off' | 'light' | 'strong' = 'light';
  // The left stick is walking the hero this frame (a following view): the only thing that narrows the eyes' view.
  let stickMoving = false;
  let turningSmoothly = false;
  // Turning: smooth at a calm rate (the default; steps proved hard to use in a headset), or 30-degree
  // steps, from `comfort.turn` and then the Turning lever. The smooth turn is logged whole when the stick rests.
  let turnMode: 'smooth' | 'steps' = comfort.turn;
  let smoothTurned = 0;
  // Plain words a page puts on the card and the flat page while something loads or failed.
  let noteWords = '';
  let noticeIsNote = false;
  // The desk check: the last answer, and since when it has been silent.
  let deskTimer: ReturnType<typeof setInterval> | null = null;
  let deskSilentSince: number | null = null;
  let keys: ReturnType<typeof createKeyPresser> | null = null;
  const controllerCleanups: (() => void)[] = [];
  // The in-headset panel and the controllers' rays (children of the rig: real metres).
  let panel: XrPanel | null = null;
  /** When the panel last unfolded because the person pointed at its handle (0 = not so); presses wait a moment. */
  let panelPointedAt = 0;
  let panelPlaced = false;
  const controllers: Group[] = [];
  // A trigger pull the panel or the game took: its release is not the game's click either.
  const pressTaken = [false, false];
  const rays: Matrix4[] = [];

  // Two fingers on a phone's camera view.
  const touches = new Map<number, [number, number]>();
  let lastFingers: { distance: number; angle: number } | null = null;

  // The headset-to-desk log and the test levers.
  let telemetry: XrTelemetry | null = null;
  let levers: XrLevers | null = null;
  // Both eyes in one pass (multiview): what is wanted at the next entry (the renderer's setting unless the option or
  // the eyes lever says), read from three's manager, which keeps it as a private field decided at the session's start.
  type XrManagerInside = { _useMultiviewIfPossible?: boolean; useMultiview?: () => boolean };
  let multiviewWanted: boolean | null = options.multiview ?? null;
  const multiviewInForce = (): boolean => {
    const xr = renderer?.xr as XrManagerInside | undefined;
    return mode !== null && typeof xr?.useMultiview === 'function' ? xr.useMultiview() : false;
  };
  let leverPage: HTMLButtonElement[] = [];
  // The safety net: XR frame callbacks counted on timers (the main thread's and a worker's), the notice on the page.
  let xrFrames = 0;
  let watchTimer: ReturnType<typeof setInterval> | null = null;
  let watchWorker: Worker | null = null;
  let notice: HTMLElement | null = null;
  let leftByItself: string | null = null;
  const watch = { lastCheck: 0, framesAtCheck: 0, slowSince: 0, lastFrameAt: 0 };
  // Holding the grip (squeeze) or the B / Y button leaves, checked on a timer so it works at any frame rate.
  const holdSince: Record<'left' | 'right' | 'none', number> = { left: 0, right: 0, none: 0 };
  const buttonWas = new Map<string, boolean>();
  let holdTimer: ReturnType<typeof setInterval> | null = null;
  const rayMatrix = new Matrix4();
  const HOLD_TO_LEAVE_MS = 1200;
  // Walking, the caption, the speed test.
  const walkMode = (): 'rig' | 'keys' | 'none' =>
    typeof options.walk === 'function' ? options.walk() : (options.walk ?? 'rig');
  const walkSpeed = options.speed ?? 1.5;
  let lastFrameAt = 0;
  const walkMove = new Vector3();
  const walkForward = new Vector3();
  const walkRight = new Vector3();
  const headWorld = new Vector3();
  let caption: {
    card: Mesh;
    canvas: HTMLCanvasElement;
    texture: CanvasTexture;
    words: string;
  } | null = null;
  let speedResults: SpeedResult[] = [];
  let speedRunning = false;
  // Steps that need a fresh entry (the eyes' passes, the drawing size): set for the next entry and run then.
  let pendingEntrySteps: SpeedStep[] = [];
  let speedTable: HTMLElement | null = null;
  let backLink: HTMLAnchorElement | null = null;
  let speedButton: HTMLButtonElement | null = null;

  const applyRig = (pose: RigPose): void => {
    rig.position.set(...pose.position);
    rig.quaternion.setFromAxisAngle(UP, pose.yaw);
    rig.scale.setScalar(pose.scale);
    rig.updateMatrixWorld(true);
  };

  /**
   * Set the rig from the content as it stands now and a real target, and remember both.
   *
   * @param next The target.
   */
  const setFrom = (next: RealTarget): void => {
    currentTarget = next;
    appliedContent = content();
    applyRig(rigFor(appliedContent, next));
  };

  /**
   * Put the content at a real target: the rig follows, the listeners hear.
   *
   * @param next The target.
   */
  const placeAt = (next: RealTarget): void => {
    target = next;
    setFrom(next);
    placed = true;
    // A spot marked before the content moved means nothing now.
    goal.visible = false;
    emit('placed', { view, target: next });
  };

  /** Where the viewer stands from the followed floor point: the sample's own offset, else behind the shoulder. */
  const followOffset = (offset: Vec3 | undefined): Vec3 => {
    if (offset !== undefined) return offset;
    if (view !== 'overShoulder') return [0, 0, 0];
    const n = { ...SHOULDER_DEFAULTS, ...numbers().shoulder };
    return [n.right, 0, n.back];
  };
  /** The following view's last sample, for a turn taken between frames. */
  let lastFollowOffset: Vec3 | undefined;

  const applyView = (): void => {
    if (mode === null) return;
    if (isFollow(view)) {
      // Followed each frame from here; the first sample is taken as it comes (no glide from nowhere).
      currentTarget = null;
      followState.started = false;
      const c = content();
      const f = options.follow?.at(view) ?? { at: c.anchor, facing: c.facing };
      catchUp(followState, { at: f.at, facing: f.facing + followTurn }, 0, comfort);
      applyRig(
        followRig(
          followState.at,
          followState.facing,
          [headPos.x, headPos.y, headPos.z],
          followOffset(f.offset),
        ),
      );
      updateButtons();
      return;
    }
    // A fixed view: no glide under way, so the tunnel opens.
    followState.moving = false;
    followState.narrowLeft = 0;
    if (mode === 'vr') placeAt(headsetTarget(view, numbers()));
    else if (target !== null)
      placeAt({ ...target, size: view === 'tabletop' ? (numbers().tabletopScale ?? 0.1) : 1 });
    else {
      // Nothing placed yet on the phone: the content waits life-size 1.5 m ahead on the floor until a tap.
      setFrom(headsetTarget(view, { ...numbers(), standBack: 1.5 }));
      placed = false;
    }
    keepFog();
    updateButtons();
  };

  /**
   * The scene's fog is in scene units: on a table the eyes are tens of scene metres from the content and a hall's
   * fog would black it out. While the table view is on, the fog's distances are stretched by the rig's scale (its
   * density divided), a change of numbers only (removing the fog would rebuild every drawing program: a stall of
   * seconds in the headset); the other views and leaving put the numbers back. A game that sets a new fog mid-view
   * (a new room) is caught each frame. A phone's camera view has no fog at all (set at entering).
   */
  const keepFog = (): void => {
    if (ctx === null || mode === null) return;
    const fog = ctx.scene.fog as (FogLike & { isFog?: boolean; isFogExp2?: boolean }) | null;
    const k = view === 'tabletop' && mode === 'vr' ? rig.scale.x : 1;
    if (stretched !== null && (stretched.fog !== fog || k === 1 || stretched.k !== k)) {
      // Put the last fog's numbers back (it may be the one still in the scene).
      const f = stretched.fog;
      if (stretched.near !== undefined) f.near = stretched.near;
      if (stretched.far !== undefined) f.far = stretched.far;
      if (stretched.density !== undefined) f.density = stretched.density;
      stretched = null;
    }
    if (fog === null || k === 1 || stretched !== null) return;
    stretched = { fog, k, near: fog.near, far: fog.far, density: fog.density };
    if (fog.near !== undefined) fog.near *= k;
    if (fog.far !== undefined) fog.far *= k;
    if (fog.density !== undefined) fog.density /= k;
  };

  /**
   * The content moved (a hero walked on): the rig follows it so the content stays at its real target. Fixed views
   * only; a following view reads its point each frame anyway.
   */
  const followContent = (): void => {
    if (currentTarget === null || appliedContent === null) return;
    const c = content();
    const a = appliedContent;
    if (
      c.facing === a.facing &&
      c.anchor[0] === a.anchor[0] &&
      c.anchor[1] === a.anchor[1] &&
      c.anchor[2] === a.anchor[2]
    )
      return;
    appliedContent = c;
    applyRig(rigFor(c, currentTarget));
  };

  /** Show or hide a button (its inline display would override the `hidden` attribute alone). */
  const show = (button: HTMLButtonElement | undefined, on: boolean): void => {
    if (!button) return;
    button.hidden = !on;
    button.style.display = on ? 'inline-flex' : 'none';
  };

  const updateButtons = (): void => {
    show(buttons.vr, available.vr && mode === null);
    show(buttons.ar, available.ar && mode === null);
    show(buttons.leave, mode !== null);
    // The view switch: named after the next view the game offers; none with one view.
    const next = mode === null ? null : service.nextView();
    // A phone folds the test furniture (the levers, the speed test, the way back) behind "Menu"; a page with none
    // of it (a published page) has nothing to fold and no Menu: the view switch stands on its own.
    const folded = onPhone && (levers !== null || speedButton !== null || backLink !== null);
    const unfolded = !folded || menuOpen;
    show(buttons.size, next !== null && unfolded);
    if (buttons.size && next !== null) buttons.size.textContent = viewWord(next);
    show(buttons.place, mode === 'ar' && !isFollow(view));
    show(buttons.menu, folded);
    if (buttons.menu) buttons.menu.textContent = menuOpen ? 'Close menu' : 'Menu';
    for (const b of leverPage) b.style.display = unfolded ? 'inline-flex' : 'none';
    if (backLink) backLink.style.display = mode === null && unfolded ? 'inline-flex' : 'none';
    if (speedButton) {
      speedButton.style.display =
        mode === null && available.vr && unfolded ? 'inline-flex' : 'none';
      speedButton.textContent =
        pendingEntrySteps.length > 0
          ? `Run the speed test's last ${String(pendingEntrySteps.length)} step${pendingEntrySteps.length === 1 ? '' : 's'}`
          : 'Run the speed test';
    }
    // The page's lever pills say the setting in force, however it was moved (a press, the speed test, a script).
    for (const b of leverPage)
      b.textContent =
        levers !== null && b.dataset.lever
          ? levers.label(b.dataset.lever as LeverId)
          : (b.dataset.label ?? '');
    const settings = [noteWords, levers?.settingsLine() ?? '']
      .filter((w) => w.length > 0)
      .join(' · ');
    readout?.setSettings(settings);
    if (panel !== null && mode === 'vr') panel.refresh();
  };

  const service: XrService = {
    get support() {
      return support;
    },
    get available() {
      return available;
    },
    get presenting() {
      return mode !== null;
    },
    get mode() {
      return mode;
    },
    get tunnelOpen() {
      return narrow?.open ?? 1;
    },
    get narrowing() {
      return narrowing;
    },
    setNarrowing(level) {
      narrowing = level;
      telemetry?.event('comfort', { narrowing: level });
    },
    get view() {
      return view;
    },
    rig,
    get placed() {
      return placed;
    },
    stats,

    async enter(wanted, startView) {
      if (ctx === null || renderer === null || camera === null)
        throw new Error('The headset part is not started yet.');
      if (mode !== null) return;
      if (!available[wanted])
        throw new Error(
          wanted === 'vr'
            ? 'This browser cannot show the scene in a headset.'
            : "This browser cannot show the scene over the phone's camera.",
        );
      const xrSystem = (navigator as { xr?: XRSystem }).xr;
      if (xrSystem === undefined) throw new Error('This browser has no headset support.');
      if (options.beforeEnter) {
        try {
          await options.beforeEnter(wanted);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          telemetry?.event('before-enter-failed', { message });
          if (notice) {
            notice.textContent = message;
            notice.hidden = false;
          }
        }
      }
      const views = offered[wanted];
      view = startView && views.includes(startView) ? startView : (views[0] ?? 'lifeSize');
      followState.started = false;
      turningSmoothly = false;
      const init: XRSessionInit =
        wanted === 'vr'
          ? { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking', 'layers'] }
          : {
              requiredFeatures: ['hit-test'],
              optionalFeatures: ['local-floor', 'dom-overlay', 'light-estimation'],
              ...(overlayRoot ? { domOverlay: { root: overlayRoot } } : {}),
            };
      const newSession = await xrSystem.requestSession(
        wanted === 'vr' ? 'immersive-vr' : 'immersive-ar',
        init,
      );
      session = newSession;
      mode = wanted;
      placed = false;
      target = null;
      currentTarget = null;
      appliedContent = null;
      followTurn = 0;
      // The page as it is, to put back.
      saved.parent = camera.parent;
      saved.position.copy(camera.position);
      saved.quaternion.copy(camera.quaternion);
      saved.layers = camera.layers.mask;
      saved.background = ctx.scene.background;
      saved.fog = ctx.scene.fog;
      renderer.getClearColor(saved.clearColor);
      saved.clearAlpha = renderer.getClearAlpha();
      // The rig takes the camera; the camera's own place is the head's from now on.
      rig.position.set(0, 0, 0);
      rig.quaternion.identity();
      rig.scale.setScalar(1);
      camera.position.set(0, 0, 0);
      camera.quaternion.identity();
      rig.add(camera);
      ctx.scene.add(rig);
      leftByItself = null;
      if (notice) notice.hidden = true;
      // The card hangs before the eyes in a headset; held before a phone's camera it fills the screen, so a
      // phone keeps the page's own short line instead.
      if (readout && options.readout && !(wanted === 'ar' && onPhone)) camera.add(readout.card);
      if (arHint) arHint.hidden = wanted !== 'ar';
      if (comfort.narrow) {
        narrow ??= createNarrow();
        narrow.set(1);
        camera.add(narrow.object);
      }
      if (wanted === 'vr' && typeof document !== 'undefined') {
        panel ??= createPanel({
          onOpenChange: (open, why) => {
            // the panel unfolds under the beam when the person points at its handle: a squeeze in the next moment
            // was aimed at the handle, not at the button that now stands there (the Drawing lever)
            panelPointedAt = open && why === 'pointed' ? performance.now() : 0;
            telemetry?.event('panel-open', { open, why });
          },
        });
        panel.setButtons(panelButtons());
        panel.group.visible = true;
        // Open on entering, so the person sees it exists (held from the first frame drawn: see `frameUpdate`); it
        // rests as the handle once the ray has left it.
        panel.setOpen(true, PANEL_HANDLE.firstOpenMs, 'entered');
        rig.add(panel.group);
        panelPlaced = false;
        if (options.caption) {
          caption ??= makeCaption();
          rig.add(caption.card);
        }
      }
      lastFrameAt = 0;
      if (wanted === 'ar') {
        ctx.scene.background = null;
        ctx.scene.fog = null;
        renderer.setClearColor(0x000000, 0);
        const showing = typeof arShow === 'function' ? arShow() : arShow;
        if (showing === 'characters') saved.hidden = hideRoom(ctx.scene, rig);
        document.documentElement.classList.add('xr-ar');
      }
      // The rings ride in the rig (real metres): the phone's hit-test ring, a headset's floor ring where a controller
      // points (shown only on a page with the walk rule), and the goal ring where a character is walking to.
      rig.add(reticle);
      rig.add(goal);
      renderer.xr.enabled = true;
      renderer.xr.setReferenceSpaceType('local-floor');
      // Both eyes in one pass, when asked: three reads this at the session's start (the layers path, OVR_multiview2).
      if (multiviewWanted !== null)
        (renderer.xr as XrManagerInside)._useMultiviewIfPossible = multiviewWanted;
      // The drawing size: the lever's share of the device's own, else the page's number, else by device.
      const deviceScale = options.framebufferScale ?? framebufferScaleFor(navigator.userAgent);
      renderer.xr.setFramebufferScaleFactor(deviceScale * (levers?.framebufferScale() ?? 1));
      // The controllers must exist BEFORE the session starts: three hands an input source to a controller only
      // when the source arrives, and the first arrival is the session's own start. Made later, the controllers
      // never get one and every trigger press is dropped (on a Quest 2 the controllers did nothing).
      renderer.xr.getController(0);
      renderer.xr.getController(1);
      newSession.addEventListener('end', onSessionEnd);
      newSession.addEventListener('select', onSelect);
      telemetry?.watchSession(newSession, wanted);
      try {
        await renderer.xr.setSession(newSession);
      } catch (error) {
        restorePage();
        throw error;
      }
      if (wanted === 'ar') void startHitTest(newSession);
      if (controlsOn) wireControllers(newSession);
      startWatchdog(newSession);
      levers?.sessionStarted();
      applyView();
      updateButtons();
      telemetry?.event('session-start', { mode: wanted, view });
      emit('start', { mode: wanted, view });
    },

    async exit() {
      if (session === null) return;
      if (leaving === null || leavingSession !== session) {
        const s = session;
        let finish: () => void = () => undefined;
        // The promise is in place BEFORE `end()` is asked: a browser (the emulator does) may fire the session's
        // `end` synchronously inside `end()`, and the end handler clears `leaving`; set afterwards, a resolved
        // promise would stay behind and the next session's `exit` would resolve without ending anything.
        leaving = new Promise<void>((resolve) => {
          finish = resolve;
        });
        leavingSession = s;
        const done = (): void => {
          s.removeEventListener('end', done);
          finish();
        };
        s.addEventListener('end', done);
        void s.end().catch(() => {
          done();
        });
      }
      await leaving;
    },

    teleportTo(point) {
      if (mode !== 'vr' || view !== 'lifeSize' || currentTarget === null) return false;
      if (!point.every(Number.isFinite)) return false;
      walkMove.set(point[0], point[1], point[2]);
      rig.worldToLocal(walkMove);
      const t = currentTarget;
      currentTarget = {
        point: [
          t.point[0] - walkMove.x + headPos.x,
          t.point[1],
          t.point[2] - walkMove.z + headPos.z,
        ],
        yaw: t.yaw,
        size: t.size,
      };
      if (target !== null) target = currentTarget;
      applyRig(rigFor(appliedContent ?? content(), currentTarget));
      return true;
    },

    setView(next) {
      if (!XR_VIEWS.includes(next)) return;
      if (mode !== null && !offered[mode].includes(next)) return;
      view = next;
      followTurn = 0;
      lastFollowOffset = undefined;
      applyView();
      if (panel !== null && mode === 'vr') panel.setButtons(panelButtons());
    },

    offered() {
      return offered[mode ?? 'vr'];
    },

    nextView() {
      const list = offered[mode ?? 'vr'];
      if (list.length < 2) return null;
      const i = list.indexOf(view);
      return list[(i + 1) % list.length] ?? null;
    },

    refreshPanel() {
      // The buttons and the card's settings line alike (a page whose levels in force changed asks for this).
      updateButtons();
      if (panel !== null && mode === 'vr') panel.setButtons(panelButtons());
    },

    place() {
      if (mode !== 'ar' || !hitFresh || renderer === null || isFollow(view)) return false;
      const v = view === 'tabletop' ? 'tabletop' : 'lifeSize';
      placeAt(
        placedTarget(
          v,
          [hitPoint.x, hitPoint.y, hitPoint.z],
          [headPos.x, headPos.y, headPos.z],
          numbers(),
        ),
      );
      if (arHint) arHint.hidden = true;
      telemetry?.event('placed', { view: v, at: [hitPoint.x, hitPoint.y, hitPoint.z] });
      return true;
    },

    tap() {
      if (mode !== 'ar' || renderer === null) return false;
      return floorTap('none', false);
    },

    mark(point) {
      if (point === null) {
        if (goal.visible && haloFadeAt === 0) haloFadeAt = performance.now();
        return;
      }
      goal.position.copy(toRig(point));
      lightHalo();
    },

    panelLayout() {
      return panel !== null && mode === 'vr' ? panel.layout() : [];
    },

    levers() {
      return (
        levers?.settings() ?? {
          detail: '',
          draw: '',
          foveation: '',
          points: '',
          sort: '',
          extra: '',
          skin: '',
          fill: '',
          eyes: '',
          turn: '',
          pose: '',
          budget: '',
          shape: '',
        }
      );
    },

    setMultiview(onePass) {
      multiviewWanted = onePass;
    },

    get multiview() {
      const xr = renderer?.xr as XrManagerInside | undefined;
      return {
        wanted: multiviewWanted ?? xr?._useMultiviewIfPossible ?? false,
        inForce: multiviewInForce(),
      };
    },

    note(words) {
      noteWords = words ?? '';
      if (notice && (noticeIsNote || noteWords.length > 0)) {
        notice.textContent = noteWords;
        notice.hidden = noteWords.length === 0;
        noticeIsNote = noteWords.length > 0;
      }
      updateButtons();
    },

    get turnMode() {
      return turnMode;
    },

    get noteWords() {
      return noteWords;
    },

    get leftByItself() {
      return leftByItself;
    },

    panelAngles() {
      return panel !== null && mode === 'vr' ? panel.angles(headPos, headQuat) : [];
    },

    togglePanel() {
      if (panel === null) return;
      panel.toggle();
      telemetry?.event('panel-toggle', { open: panel.open });
    },

    get panelOpen() {
      return panel !== null && mode === 'vr' && panel.open;
    },

    setDistance(metres) {
      if (mode !== 'vr') return;
      const n = { ...numbers(), standBack: Math.max(0.3, metres) };
      if (view === 'lifeSize' || view === 'tabletop') placeAt(headsetTarget(view, n));
    },

    get speedResults() {
      return speedResults;
    },

    async runSpeedTest() {
      const plan = options.speedTest;
      if (!plan || speedRunning) return speedResults;
      speedRunning = true;
      // A run continues an earlier one when steps waited for a fresh entry; else it starts over.
      const continuing = pendingEntrySteps.length > 0 && mode !== null;
      if (!continuing) speedResults = [];
      try {
        if (mode === null && available.vr) await service.enter('vr');
        const all = typeof plan.steps === 'function' ? plan.steps() : plan.steps;
        const steps = continuing ? pendingEntrySteps : all.filter((s) => s.needsEntry !== true);
        const leftForNextEntry = continuing ? [] : all.filter((s) => s.needsEntry === true);
        pendingEntrySteps = [];
        telemetry?.event('speed-test-start', {
          chip: chipLimits(),
          page: plan.describe?.() ?? null,
          steps: steps.length,
          continuing,
          forNextEntry: leftForNextEntry.map((s) => s.label),
        });
        // A step too slow for the safety net's floor is cut after 1.5 s and the rest of its level skipped: the
        // test moves on to the next lighter step and always ends with its table (the safety net waits meanwhile).
        let tooSlowGroup: string | null = null;
        // A step whose change waits for the next entry (both eyes at once, the drawing size, asked inside a view
        // that was entered without it) cannot be measured now: it and the rest of its group run after a fresh
        // entry, like a step marked so. A view entered with the setting already in force runs them now.
        let deferredGroup: string | null = null;
        const deferred: SpeedStep[] = [];
        for (const step of steps) {
          if (session === null) break;
          if (deferredGroup !== null && step.group === deferredGroup) {
            deferred.push(step);
            continue;
          }
          if (tooSlowGroup !== null && step.group === tooSlowGroup) {
            const row: SpeedResult = {
              label: step.label,
              levers: levers?.settingsInForce() ?? null,
              fps: 0,
              points: stats.points,
              cpuMs: 0,
              gpuMs: null,
              cut: false,
              skipped: true,
            };
            speedResults = [...speedResults, row];
            telemetry?.event('speed-step-skipped', { label: step.label, tooSlowAt: tooSlowGroup });
            continue;
          }
          try {
            await step.apply();
          } catch (error) {
            telemetry?.event('speed-step-failed', {
              label: step.label,
              message: error instanceof Error ? error.message : String(error),
            });
            continue;
          }
          // in a continuing run too: two steps that want different entry settings take two entries, the table
          // asking for each (for 72 whole wants both eyes off; the base at drawing 80 % wants them on)
          if (levers !== null && (levers.nextEntry('eyes') || levers.nextEntry('draw'))) {
            deferred.push(step);
            deferredGroup = step.group ?? null;
            telemetry?.event('speed-step-deferred', {
              label: step.label,
              group: step.group ?? null,
              levers: levers.settings(),
            });
            continue;
          }
          // the first second after a change is discarded: the swap, the upload, the first frames
          await wait(1000);
          const row = await measureStep(step);
          speedResults = [...speedResults, row];
          if (row.cut) tooSlowGroup = step.group ?? null;
          telemetry?.event('speed-step', { ...row });
          telemetry?.flush();
        }
        leftForNextEntry.unshift(...deferred);
        if (leftForNextEntry.length > 0 && session !== null) {
          // The steps that need a fresh entry: their setting is chosen now (it takes effect at the next entry) and
          // they run when the person enters again; the table says so.
          try {
            await leftForNextEntry[0].apply();
          } catch (error) {
            telemetry?.event('speed-step-failed', {
              label: leftForNextEntry[0].label,
              message: error instanceof Error ? error.message : String(error),
            });
          }
          pendingEntrySteps = leftForNextEntry;
        }
        telemetry?.event('speed-test-done', {
          rows: speedResults,
          forNextEntry: pendingEntrySteps.map((s) => s.label),
        });
        telemetry?.flush();
      } finally {
        speedRunning = false;
      }
      showSpeedTable();
      if (mode !== null) await service.exit();
      // The page back as it was, outside the view; not while steps wait for the next entry (their setting stands).
      if (pendingEntrySteps.length === 0) await plan.reset?.();
      updateButtons();
      return speedResults;
    },

    async setLever(id, setting) {
      if (levers === null) return false;
      const ok = await levers.set(id, setting);
      updateButtons();
      return ok;
    },

    log(kind, data) {
      telemetry?.event(kind, data ?? {});
    },

    on(type, listener) {
      let set = listeners.get(type);
      if (set === undefined) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    },
  };

  /**
   * A tap (a phone's screen places the content; a controller's trigger is the game's click, wired elsewhere).
   *
   * @param event The session's select event.
   */
  function onSelect(event: XRInputSourceEvent): void {
    if (mode !== 'ar' || event.inputSource.targetRayMode !== 'screen' || renderer === null) return;
    // The tap's ray through the rig, for the game first (a hero tapped is chosen, not moved).
    const pose = event.frame.getPose(
      event.inputSource.targetRaySpace,
      renderer.xr.getReferenceSpace(),
    );
    let onCharacter = false;
    if (pose) {
      const m = new Matrix4().fromArray(pose.transform.matrix).premultiply(rig.matrixWorld);
      onCharacter = pressAlong(m, event.inputSource.handedness);
    }
    floorTap(event.inputSource.handedness, onCharacter);
  }

  /**
   * A tap on the spot the ring shows (a phone), decided by `tapAction`: before placing it places; after placing a
   * game listening for `floor` is told and, when it sends its character, the spot is marked; else it places again.
   *
   * @param hand Which hand tapped (`'none'` for a finger).
   * @param onCharacter The tap's own ray was taken by a `press` listener (a character tapped).
   * @returns True when something was done.
   */
  function floorTap(hand: XRHandedness, onCharacter: boolean): boolean {
    const action = tapAction({
      placed,
      hitFresh: hitFresh && !isFollow(view),
      listening: (listeners.get('floor')?.size ?? 0) > 0,
      onCharacter,
    });
    if (action === 'nothing') return false;
    if (action === 'send' && sendFloor(hand, hitPoint)) return true;
    return service.place();
  }

  /**
   * Tell the game the floor was tapped at a rig-frame spot; mark the spot when the game sends its character there.
   *
   * @param hand Which hand.
   * @param spot The floor spot, real metres in the rig.
   * @returns True when a listener took it.
   */
  function sendFloor(hand: XRHandedness, spot: Vector3): boolean {
    const floor: XrEvents['floor'] = {
      hand,
      point: toScene(spot),
      head: toScene(headPos),
      handled: false,
    };
    emit('floor', floor);
    if (!floor.handled) return false;
    goal.position.copy(spot);
    lightHalo();
    telemetry?.event('floor-sent', { hand, at: [spot.x, spot.y, spot.z] });
    return true;
  }

  /**
   * Where a controller's ray meets the real floor (the rig's frame, metres), or null: the hand is not tracked, it
   * points up or level, or the floor is beyond reach (`FLOOR_REACH`).
   *
   * @param slot 0 the left hand, 1 the right.
   * @returns The floor spot in the rig's frame, or null.
   */
  function controllerFloorHit(slot: number): Vector3 | null {
    if (slot >= controllers.length) return null;
    const c = controllers[slot];
    if (!c.visible) return null;
    // The controllers are the rig's children: their own place and turn are already in the rig's frame.
    const direction = new Vector3(0, 0, -1).applyQuaternion(c.quaternion);
    const hit = rayFloorHit(
      [c.position.x, c.position.y, c.position.z],
      [direction.x, direction.y, direction.z],
    );
    return hit === null ? null : new Vector3(hit[0], hit[1], hit[2]);
  }

  /**
   * Tell the game about a press along a ray (scene units).
   *
   * @param ray The ray's world matrix (the ray runs along its -z).
   * @param hand Which hand pressed.
   * @returns True when a listener took the press.
   */
  function pressAlong(ray: Matrix4, hand: XRHandedness): boolean {
    const o = new Vector3().setFromMatrixPosition(ray);
    const d = new Vector3(0, 0, -1).transformDirection(ray);
    const press: XrEvents['press'] = {
      hand,
      origin: [o.x, o.y, o.z],
      direction: [d.x, d.y, d.z],
      handled: false,
    };
    emit('press', press);
    return press.handled;
  }

  /** The session ended (the person left, or the device took the view away): the page back as it was. */
  function onSessionEnd(): void {
    telemetry?.event('session-end', { mode });
    restorePage();
    const was = mode ?? 'vr';
    mode = null;
    session = null;
    leaving = null;
    leavingSession = null;
    updateButtons();
    emit('end', { mode: was });
  }

  /** Put the page back exactly as it was before the view. */
  function restorePage(): void {
    if (ctx === null || renderer === null || camera === null) return;
    for (const fn of controllerCleanups) fn();
    controllerCleanups.length = 0;
    keys?.releaseAll();
    hitSource?.cancel();
    hitSource = null;
    hitViewer = null;
    hitFresh = false;
    reticle.visible = false;
    rig.remove(reticle);
    goal.visible = false;
    rig.remove(goal);
    if (readout) camera.remove(readout.card);
    if (narrow !== null) camera.remove(narrow.object);
    if (panel !== null) rig.remove(panel.group);
    if (caption !== null) rig.remove(caption.card);
    controllers.length = 0;
    if (holdTimer !== null) clearInterval(holdTimer);
    holdTimer = null;
    stopWatchdog();
    levers?.sessionEnded();
    rig.remove(camera);
    ctx.scene.remove(rig);
    if (saved.parent !== null) saved.parent.add(camera);
    camera.position.copy(saved.position);
    camera.quaternion.copy(saved.quaternion);
    camera.layers.mask = saved.layers;
    delete camera.userData.xrView;
    camera.updateMatrixWorld(true);
    if (stretched !== null) {
      const f = stretched.fog;
      if (stretched.near !== undefined) f.near = stretched.near;
      if (stretched.far !== undefined) f.far = stretched.far;
      if (stretched.density !== undefined) f.density = stretched.density;
      stretched = null;
    }
    ctx.scene.background = saved.background as typeof ctx.scene.background;
    ctx.scene.fog = saved.fog as typeof ctx.scene.fog;
    renderer.setClearColor(saved.clearColor, saved.clearAlpha);
    for (const o of saved.hidden) o.visible = true;
    saved.hidden = [];
    document.documentElement.classList.remove('xr-ar');
    if (arHint) arHint.hidden = true;
    renderer.xr.enabled = false;
    stats.eyes = 1;
    touches.clear();
    lastFingers = null;
  }

  /**
   * Ask the phone for the hit test on the viewer's ray (where the phone points).
   *
   * @param s The session.
   */
  async function startHitTest(s: XRSession): Promise<void> {
    try {
      const viewer = await s.requestReferenceSpace('viewer');
      const source = await s.requestHitTestSource?.({ space: viewer });
      if (source === undefined || session !== s) return;
      hitViewer = viewer;
      hitSource = source;
    } catch {
      // No hit test: the content stays where the view put it; "Place here" does nothing.
    }
  }

  /**
   * A pause.
   *
   * @param ms Milliseconds.
   * @returns Resolves after.
   */
  function wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Measure one speed step: XR frame callbacks over its seconds (cut short once a second shows under 15).
   *
   * @param step The step.
   * @returns The row.
   */
  async function measureStep(step: SpeedStep): Promise<SpeedResult> {
    // Half-second samples over at least 3 s (the first second after the change was discarded by the caller); the
    // number is their median, so one slow or fast half second does not decide. Under 15 frames a second after
    // 1.5 s the step is cut as too slow.
    const seconds = Math.max(3, step.seconds ?? 3);
    const start = performance.now();
    const samples: number[] = [];
    let lastFrames = xrFrames;
    let lastAt = start;
    let cut = false;
    while (performance.now() - start < seconds * 1000) {
      await wait(500);
      const t = performance.now();
      const frames = xrFrames - lastFrames;
      samples.push((frames * 1000) / Math.max(1, t - lastAt));
      lastFrames = xrFrames;
      lastAt = t;
      const elapsed = t - start;
      const running = samples.reduce((a, b) => a + b, 0) / samples.length;
      if (elapsed > 1500 && running < 15) {
        cut = true;
        break;
      }
      if (session === null) break;
    }
    const sorted = [...samples].sort((a, b) => a - b);
    const median =
      sorted.length === 0
        ? 0
        : sorted.length % 2 === 1
          ? sorted[(sorted.length - 1) / 2]
          : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
    return {
      label: step.label,
      // what the view really ran: the drawing size and the eyes' passes it was entered with, not a change that waits
      levers: levers?.settingsInForce() ?? null,
      fps: Math.round(median * 10) / 10,
      points: stats.points,
      cpuMs: Math.round(stats.cpuMs * 100) / 100,
      gpuMs: stats.gpuMs,
      cut,
      samples: samples.length,
      spread:
        sorted.length > 0 ? [Math.round(sorted[0]), Math.round(sorted[sorted.length - 1])] : [0, 0],
      inForce: options.speedTest?.inForce?.() ?? null,
    };
  }

  /** What the graphics chip allows, for the log. */
  function chipLimits(): Record<string, unknown> {
    if (renderer === null) return {};
    try {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      const names = gl.getSupportedExtensions() ?? [];
      return {
        renderer: info ? (gl.getParameter(info.UNMASKED_RENDERER_WEBGL) as string) : 'hidden',
        maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
        maxVertexTextureUnits: gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) as number,
        maxVertexUniformVectors: gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS) as number,
        maxTransformFeedbackSeparateAttribs: gl.getParameter(
          gl.MAX_TRANSFORM_FEEDBACK_SEPARATE_ATTRIBS,
        ) as number,
        maxViews: ((): number | null => {
          const ext = gl.getExtension('OVR_multiview2') as { MAX_VIEWS_OVR?: number } | null;
          return ext?.MAX_VIEWS_OVR !== undefined
            ? (gl.getParameter(ext.MAX_VIEWS_OVR) as number)
            : null;
        })(),
        vendor: info ? (gl.getParameter(info.UNMASKED_VENDOR_WEBGL) as string) : 'hidden',
        maxFragmentUniformVectors: gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) as number,
        maxVaryings: gl.getParameter(gl.MAX_VARYING_VECTORS) as number,
        floatColorBuffer: names.includes('EXT_color_buffer_float'),
        floatLinear: names.includes('OES_texture_float_linear'),
        halfFloatColorBuffer: names.includes('EXT_color_buffer_half_float'),
        timerQuery: names.includes('EXT_disjoint_timer_query_webgl2'),
        multiview: names.includes('OVR_multiview2'),
        oculusMultiview: names.includes('OCULUS_multiview'),
        webgpu: ctx?.caps.webgpu ?? null,
        textures: splatTextures(),
      };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }

  /** The splats' textures and buffers in the scene: sizes and types, for the log. */
  function splatTextures(): unknown[] {
    const out: unknown[] = [];
    ctx?.scene.traverse((o) => {
      const s = o as {
        isGaussianSplat?: boolean;
        _buffers?: Record<string, unknown>;
        geometry?: {
          instanceCount?: number;
          attributes?: Record<string, { count?: number; itemSize?: number }>;
        };
      };
      if (s.isGaussianSplat !== true) return;
      const tex: unknown[] = [];
      for (const [k, v] of Object.entries(s._buffers ?? {})) {
        const t = v as {
          isTexture?: boolean;
          image?: { width?: number; height?: number };
          type?: number;
          format?: number;
          isBufferAttribute?: boolean;
          count?: number;
          itemSize?: number;
        };
        if (t.isTexture)
          tex.push({
            name: k,
            w: t.image?.width,
            h: t.image?.height,
            type: t.type,
            format: t.format,
          });
        else if (t.isBufferAttribute) tex.push({ name: k, count: t.count, itemSize: t.itemSize });
      }
      out.push({
        instances: s.geometry?.instanceCount,
        attributes: Object.keys(s.geometry?.attributes ?? {}).length,
        buffers: tex,
      });
    });
    return out;
  }

  /** The speed test's rows as a table on the flat page. */
  function showSpeedTable(): void {
    if (!overlayRoot || typeof document === 'undefined') return;
    speedTable ??= document.createElement('div');
    speedTable.className = 'gameable-xr-speed';
    speedTable.style.cssText =
      'position:fixed;left:50%;transform:translateX(-50%);top:calc(16px + env(safe-area-inset-top, 0px));max-height:60vh;overflow:auto;' +
      'padding:12px 16px;border-radius:16px;background:rgba(0,0,0,0.85);color:#fff;border:1px solid rgba(255,255,255,0.14);' +
      'font:500 14px/1.4 "Plus Jakarta Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;z-index:42;pointer-events:auto';
    const rows = speedResults
      .map(
        (r) =>
          `<tr><td style="padding:2px 10px 2px 0">${r.label}</td><td style="text-align:right;padding:2px 10px">${
            r.skipped === true
              ? 'skipped: too slow at this level'
              : `${String(Math.round(r.fps))}${r.cut ? ' (too slow, cut after 1.5 s)' : ''}`
          }</td><td style="text-align:right;padding:2px 10px">${r.points.toLocaleString('en-US')}</td><td style="text-align:right">${r.gpuMs === null ? '' : r.gpuMs.toFixed(1)}</td></tr>`,
      )
      .join('');
    const pending =
      pendingEntrySteps.length > 0
        ? `<p style="margin:8px 0 0;color:#74ecc6">Enter VR again to run the last ${String(pendingEntrySteps.length)} step${pendingEntrySteps.length === 1 ? '' : 's'} (${pendingEntrySteps.map((s) => s.label).join(', ')}): their setting takes effect at the next entry.</p>`
        : '';
    const summary = options.speedTest?.summary
      ? `<p style="margin:8px 0 0;color:#9a9ba3">${options.speedTest.summary(speedResults)}</p>`
      : '';
    speedTable.innerHTML =
      `<strong>Speed test</strong> <button type="button" style="float:right;margin-left:12px;background:none;border:0;color:#9a9ba3;cursor:pointer;font:inherit">close</button>` +
      `<table style="border-collapse:collapse;margin-top:6px"><tr style="color:#9a9ba3"><th style="text-align:left;font-weight:600">step</th><th style="text-align:right;font-weight:600">frames a second</th><th style="text-align:right;font-weight:600">points</th><th style="text-align:right;font-weight:600">drawing ms</th></tr>${rows}</table>${pending}` +
      summary;
    speedTable.querySelector('button')?.addEventListener('click', () => {
      speedTable?.remove();
    });
    overlayRoot.append(speedTable);
  }

  /** The caption card by the content: a canvas on a plane in the rig. */
  function makeCaption(): {
    card: Mesh;
    canvas: HTMLCanvasElement;
    texture: CanvasTexture;
    words: string;
  } {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const texture = new CanvasTexture(canvas);
    const material = new MeshBasicMaterial({
      map: texture,
      transparent: true,
      side: DoubleSide,
      depthTest: false,
      toneMapped: false,
    });
    const card = new Mesh(new PlaneGeometry(0.64, 0.16), material);
    card.name = 'xr-caption';
    card.renderOrder = 10_000;
    card.visible = false;
    return { card, canvas, texture, words: '' };
  }

  /** Redraw the caption's words when they changed, and keep it by the content facing the head. */
  function updateCaption(): void {
    if (caption === null || !options.caption) return;
    const lines = options.caption();
    const words = lines ? lines.filter((l) => l.length > 0).join('\n') : '';
    if (words !== caption.words) {
      caption.words = words;
      const g = caption.canvas.getContext('2d');
      if (g) {
        const w = caption.canvas.width;
        const h = caption.canvas.height;
        g.clearRect(0, 0, w, h);
        if (words) {
          g.fillStyle = 'rgba(0,0,0,0.72)';
          g.beginPath();
          g.roundRect(0, 0, w, h, 28);
          g.fill();
          g.fillStyle = '#fff';
          g.textBaseline = 'middle';
          const parts = words.split('\n').slice(0, 3);
          parts.forEach((line, i) => {
            g.font = `${i === 0 ? '700' : '500'} ${i === 0 ? '52' : '40'}px "Plus Jakarta Sans", sans-serif`;
            let text = line;
            while (text.length > 4 && g.measureText(text).width > w - 60)
              text = `${text.slice(0, -5)}…`;
            g.fillText(text, 30, 56 + i * 68);
          });
        }
        caption.texture.needsUpdate = true;
      }
    }
    caption.card.visible = words.length > 0;
    if (!caption.card.visible) return;
    // By the content: over the table in a table view; in a life-size view at chest height, a step to the person's
    // left of it (the panel is at their right hand, the readout above the face, a raised arm reaches about 0.6 m
    // out: the card covers none of them).
    const c = content();
    const anchorReal = rig.worldToLocal(new Vector3(c.anchor[0], c.anchor[1], c.anchor[2]));
    if (view === 'tabletop')
      caption.card.position.set(anchorReal.x, anchorReal.y + 0.35, anchorReal.z);
    else {
      const dx = anchorReal.x - headPos.x;
      const dz = anchorReal.z - headPos.z;
      const len = Math.hypot(dx, dz) || 1;
      caption.card.position.set(
        anchorReal.x + (dz / len) * 0.95,
        anchorReal.y + 1.3,
        anchorReal.z - (dx / len) * 0.95,
      );
    }
    caption.card.lookAt(rig.localToWorld(new Vector3(headPos.x, headPos.y, headPos.z)));
  }

  /**
   * Walk the person along the way they face, at the walking speed, never into the content (a table view: the
   * table moves instead). Fixed views only; in a following view the left stick is the game's keys.
   *
   * @param x The stick's x, -1 to 1.
   * @param y The stick's y, -1 to 1 (down positive).
   * @param dt Seconds since the last frame.
   */
  function walkRig(x: number, y: number, dt: number): void {
    if (Math.abs(x) < 0.15 && Math.abs(y) < 0.15) return;
    walkForward.set(0, 0, -1).applyQuaternion(headQuat);
    walkForward.y = 0;
    if (walkForward.lengthSq() < 1e-6) return;
    walkForward.normalize();
    walkRight.set(-walkForward.z, 0, walkForward.x);
    // Real metres this frame; on a table the stick pushes the table instead.
    const tabletop = view === 'tabletop';
    const sign = tabletop ? -1 : 1;
    walkMove
      .copy(walkForward)
      .multiplyScalar(-y * walkSpeed * dt * sign)
      .addScaledVector(walkRight, x * walkSpeed * dt * sign);
    if (currentTarget === null) return;
    const worldMove = walkMove.clone().applyQuaternion(rig.quaternion).multiplyScalar(rig.scale.x);
    if (!tabletop) {
      // Stop 0.5 m short of the content: the head's world place after the move against each obstacle.
      headWorld.set(headPos.x, headPos.y, headPos.z);
      rig.localToWorld(headWorld);
      const after = headWorld.clone().add(worldMove);
      const keep = 0.5 * rig.scale.x;
      const points = options.obstacles ? options.obstacles() : [content().anchor];
      for (const o of points) {
        const dxBefore = Math.hypot(headWorld.x - o[0], headWorld.z - o[2]);
        const dxAfter = Math.hypot(after.x - o[0], after.z - o[2]);
        if (dxAfter < keep && dxAfter < dxBefore) return;
      }
    }
    // The person moving forward is the content's real point moving back: the target carries the walk, so a
    // content that moves (the table sliding after a hero) keeps it.
    const t = currentTarget;
    currentTarget = {
      point: [t.point[0] - walkMove.x, t.point[1] - walkMove.y, t.point[2] - walkMove.z],
      yaw: t.yaw,
      size: t.size,
    };
    if (target !== null) target = currentTarget;
    applyRig(rigFor(appliedContent ?? content(), currentTarget));
  }

  /**
   * The panel's buttons, in the order the pages fill: the page's own first (a talk page's Start talking; `panel` as
   * a list, or a function asked on every rebuild), one per other view the game offers in this mode (none with
   * `panelSize: false`), the levers, the speed test; Leave on every page (pinned). Past eight the panel pages, the
   * last slot flipping.
   */
  function panelButtons(): PanelButton[] {
    const own = typeof options.panel === 'function' ? options.panel() : (options.panel ?? []);
    const list: PanelButton[] = [...own];
    const current = view;
    for (const v of offered[mode ?? 'vr']) {
      if (v === current || options.panelSize === false) continue;
      list.push({
        id: `view-${v}`,
        label: () => viewWord(v),
        onPress: () => {
          service.setView(v);
        },
      });
    }
    if (levers !== null)
      list.push(
        ...levers.panelButtons(() => {
          updateButtons();
        }),
      );
    if (options.speedTest)
      list.push({
        id: 'speed',
        label: () =>
          speedRunning
            ? 'Testing…'
            : pendingEntrySteps.length > 0
              ? `Speed test: last ${String(pendingEntrySteps.length)}`
              : 'Speed test',
        disabled: () => speedRunning,
        onPress: () => {
          void service.runSpeedTest();
        },
      });
    list.push({
      id: 'leave',
      pin: true,
      label: () => words.leave,
      onPress: () => {
        void service.exit();
      },
    });
    return list;
  }

  /**
   * The controllers: their rays as children of the rig (a laser each); the trigger onto the panel's button under
   * the ray at the moment of the press (from the event's own frame, so a press lands at any frame rate) or else
   * the game's click; the grip or the B / Y button held leaves. A phone's screen tap is neither.
   *
   * @param s The session.
   */
  function wireControllers(s: XRSession): void {
    if (renderer === null || ctx === null) return;
    const canvas = renderer.domElement;
    keys ??= createKeyPresser(window);
    for (let i = 0; i < 2; i += 1) {
      const c = renderer.xr.getController(i) as unknown as Group;
      const laserGeometry = new BufferGeometry();
      laserGeometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, 0, -1], 3));
      const laser = new Line(
        laserGeometry,
        new LineBasicMaterial({ color: 0x74ecc6, transparent: true, opacity: 0.6 }),
      );
      laser.name = 'xr-laser';
      laser.scale.z = 3;
      c.add(laser);
      rig.add(c);
      controllers[i] = c;
      pressTaken[i] = false;
      controllerCleanups.push(() => {
        c.remove(laser);
        laserGeometry.dispose();
        laser.material.dispose();
        rig.remove(c);
      });
    }
    controllers.length = 2;
    /** The ray of an input source at an event's own moment, in the rig's (real) frame; null without a pose. */
    const rayOf = (event: XRInputSourceEvent): Matrix4 | null => {
      const space = renderer?.xr.getReferenceSpace();
      if (!space) return null;
      // An emulator may hand an event without its frame: then the last drawn ray of that hand stands in.
      const frame = (event as { frame?: XRFrame }).frame;
      const pose = frame ? frame.getPose(event.inputSource.targetRaySpace, space) : null;
      if (!pose) {
        const slot = event.inputSource.handedness === 'left' ? 0 : 1;
        if (slot >= controllers.length) return null;
        const c = controllers[slot];
        return c.visible ? c.matrixWorld : null;
      }
      rayMatrix.fromArray(pose.transform.matrix);
      // The panel's meshes are in world space (under the rig): take the ray there.
      rayMatrix.premultiply(rig.matrixWorld);
      return rayMatrix;
    };
    const hand = (src: XRInputSource): 'left' | 'right' | 'none' => src.handedness;
    const onSelectStart = (event: XRInputSourceEvent): void => {
      const src = event.inputSource;
      telemetry?.event('selectstart', { hand: hand(src), ray: src.targetRayMode });
      if (src.targetRayMode === 'screen') return;
      const slot = hand(src) === 'left' ? 0 : 1;
      const ray = rayOf(event);
      if (
        panel !== null &&
        mode === 'vr' &&
        ray !== null &&
        panelPointedAt > 0 &&
        performance.now() - panelPointedAt < PANEL_SETTLE_MS &&
        panel.hitIndex(ray) >= 0
      ) {
        // the squeeze that opened the panel by pointing: taken, so neither a button nor the game gets it
        pressTaken[slot] = true;
        telemetry?.event('panel-press-settling', {
          hand: hand(src),
          sinceOpenMs: Math.round(performance.now() - panelPointedAt),
        });
        return;
      }
      const pressed = panel !== null && mode === 'vr' && ray !== null ? panel.pressAt(ray) : null;
      if (pressed !== null) {
        pressTaken[slot] = true;
        telemetry?.event('panel-press', { hand: hand(src), button: pressed });
        updateButtons();
        return;
      }
      // The game next (a hero pointed at is chosen; a press it takes is not its click either); else the click
      // the game already reads.
      if (ray !== null && pressAlong(ray, src.handedness)) {
        pressTaken[slot] = true;
        telemetry?.event('press-taken', { hand: hand(src) });
        return;
      }
      // The floor under the ray, for a game that listens (`floor`): its character walks there. In a headset the
      // content always stands (no placing), so the rule is the trigger on the floor and nothing else.
      if (mode === 'vr' && (listeners.get('floor')?.size ?? 0) > 0) {
        const spot = controllerFloorHit(slot);
        if (spot !== null && sendFloor(src.handedness, spot)) {
          pressTaken[slot] = true;
          return;
        }
      }
      clickCanvas(canvas, true);
    };
    const onSelectEnd = (event: XRInputSourceEvent): void => {
      const src = event.inputSource;
      telemetry?.event('selectend', { hand: hand(src), ray: src.targetRayMode });
      if (src.targetRayMode === 'screen') return;
      const slot = hand(src) === 'left' ? 0 : 1;
      if (pressTaken[slot]) {
        pressTaken[slot] = false;
        return;
      }
      clickCanvas(canvas, false);
    };
    const onSqueezeStart = (event: XRInputSourceEvent): void => {
      holdSince[hand(event.inputSource)] = performance.now();
      telemetry?.event('squeezestart', { hand: hand(event.inputSource) });
    };
    const onSqueezeEnd = (event: XRInputSourceEvent): void => {
      holdSince[hand(event.inputSource)] = 0;
      telemetry?.event('squeezeend', { hand: hand(event.inputSource) });
    };
    s.addEventListener('selectstart', onSelectStart);
    s.addEventListener('selectend', onSelectEnd);
    s.addEventListener('squeezestart', onSqueezeStart);
    s.addEventListener('squeezeend', onSqueezeEnd);
    controllerCleanups.push(() => {
      s.removeEventListener('selectstart', onSelectStart);
      s.removeEventListener('selectend', onSelectEnd);
      s.removeEventListener('squeezestart', onSqueezeStart);
      s.removeEventListener('squeezeend', onSqueezeEnd);
    });
    // The hold check on its own clock: the grip 1.2 s, or B / Y (the fifth button of a Quest controller) 1.2 s,
    // leaves even when the frames have stopped coming.
    const buttonSince = new Map<string, number>();
    holdTimer = setInterval(() => {
      if (session !== s) return;
      const now = performance.now();
      for (const h of ['left', 'right'] as const) {
        if (holdSince[h] !== 0 && now - holdSince[h] > HOLD_TO_LEAVE_MS) {
          holdSince[h] = 0;
          telemetry?.event('leave-by-grip', { hand: h });
          void service.exit();
          return;
        }
      }
      for (const src of s.inputSources) {
        const pad = src.gamepad;
        if (!pad) continue;
        for (let b = 0; b < pad.buttons.length; b += 1) {
          const key = `${src.handedness}:${String(b)}`;
          const down = pad.buttons[b].pressed;
          const downEdge = down && !(buttonWas.get(key) ?? false);
          if (down !== (buttonWas.get(key) ?? false)) {
            buttonWas.set(key, down);
            telemetry?.event(down ? 'button-down' : 'button-up', {
              hand: src.handedness,
              button: b,
            });
            if (down) buttonSince.set(key, now);
            else buttonSince.delete(key);
          }
          // B (right) or Y (left): one press leaves at once; A / X opens the panel from its handle, or rests it.
          if (b === 5 && down && downEdge) {
            telemetry?.event('leave-by-button', { hand: src.handedness, button: b });
            void service.exit();
            return;
          }
          if (b === 4 && down && downEdge) service.togglePanel();
        }
      }
    }, 100);
  }

  /**
   * The safety net: every half second, on the main thread's clock and again from a worker's, count the XR frame
   * callbacks since the last check. Under `minFps` for `forSeconds` running, or none for `stallSeconds`: end the
   * session and say why on the page.
   *
   * @param s The session.
   */
  function startWatchdog(s: XRSession): void {
    if (options.watchdog === false) return;
    const minFps = options.watchdog?.minFps ?? 15;
    const forMs = (options.watchdog?.forSeconds ?? 6) * 1000;
    const stallMs = (options.watchdog?.stallSeconds ?? 5) * 1000;
    const now = performance.now();
    watch.lastCheck = now;
    watch.framesAtCheck = xrFrames;
    watch.slowSince = 0;
    watch.lastFrameAt = now;
    let fired = false;
    const check = (): void => {
      if (fired || session !== s) return;
      const t = performance.now();
      const dt = t - watch.lastCheck;
      if (dt < 400) return;
      // A lever's move under way (a level loading beside the old one, a view restarting) stalls frames for a
      // moment that says nothing about the drawing: the clock waits for it; a view that is still slow afterwards
      // leaves as before.
      // The speed test cuts its own slow steps (1.5 s) and always ends with its table: the net waits for it too.
      if (levers?.busy() === true || speedRunning || options.busy?.() === true) {
        watch.lastCheck = t;
        watch.framesAtCheck = xrFrames;
        watch.lastFrameAt = t;
        watch.slowSince = 0;
        return;
      }
      const frames = xrFrames - watch.framesAtCheck;
      const fps = (frames * 1000) / dt;
      watch.lastCheck = t;
      watch.framesAtCheck = xrFrames;
      if (frames > 0) watch.lastFrameAt = t;
      if (fps < minFps) {
        if (watch.slowSince === 0) watch.slowSince = t;
      } else watch.slowSince = 0;
      // A short grace after the start: the first frames come late while the page gets the eyes' size.
      if (t - watch.lastFrameAt > stallMs && t - now > stallMs) {
        fired = true;
        leaveByItself(`no frame came for ${String(Math.round(stallMs / 1000))} seconds`, 0);
      } else if (watch.slowSince !== 0 && t - watch.slowSince > forMs) {
        fired = true;
        leaveByItself(`it was drawing ${String(Math.round(fps))} frames a second`, fps);
      }
    };
    watchTimer = setInterval(check, 500);
    try {
      // The second guard: a worker's clock, which the page's own work cannot delay.
      const src = 'setInterval(() => postMessage(1), 500);';
      watchWorker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      watchWorker.onmessage = check;
    } catch {
      watchWorker = null;
    }
  }

  function stopWatchdog(): void {
    if (watchTimer !== null) clearInterval(watchTimer);
    watchTimer = null;
    watchWorker?.terminate();
    watchWorker = null;
  }

  /**
   * Leave the view by itself and say why on the flat page, the settings buttons right there.
   *
   * @param why The reason, plain words.
   * @param fps The frames a second measured.
   */
  function leaveByItself(why: string, fps: number): void {
    leftByItself = why;
    telemetry?.event('left-by-itself', {
      why,
      fps: Math.round(fps * 10) / 10,
      levers: levers?.settings() ?? null,
    });
    telemetry?.flush();
    void service.exit();
    if (notice) {
      notice.textContent = `Left the headset view by itself: ${why}. Try a lighter setting.`;
      notice.hidden = false;
    }
  }

  /**
   * Turn the viewer in place by a yaw, one way for every view: in a following view the game's own look where the
   * game gives `follow.turn` (the hero turns with the view, walking stays the way looked), else the view's facing
   * (kept across the catch-up, taken at once); in a life-size view the real target turns about the head's own
   * spot; on a table the table turns about itself. The target is turned, never the rig alone, so a content that
   * moves (the table sliding after a hero) never undoes the turn.
   *
   * @param turn The turn, radians (positive left).
   */
  function turnViewer(turn: number): void {
    if (turn === 0) return;
    if (isFollow(view)) {
      // The held facing turns at once either way; with `follow.turn` the hero follows and the catch-up stays at rest.
      followState.facing += turn;
      if (options.follow?.turn) options.follow.turn(turn);
      else followTurn += turn;
      if (followState.started)
        applyRig(
          followRig(
            followState.at,
            followState.facing,
            [headPos.x, headPos.y, headPos.z],
            followOffset(lastFollowOffset),
          ),
        );
      return;
    }
    if (currentTarget === null) return;
    const t = currentTarget;
    if (view === 'tabletop') currentTarget = { point: t.point, yaw: t.yaw - turn, size: t.size };
    else {
      const about = new Vector3(t.point[0] - headPos.x, 0, t.point[2] - headPos.z).applyAxisAngle(
        UP,
        -turn,
      );
      currentTarget = {
        point: [headPos.x + about.x, t.point[1], headPos.z + about.z],
        yaw: t.yaw - turn,
        size: t.size,
      };
    }
    if (target !== null) target = currentTarget;
    applyRig(rigFor(appliedContent ?? content(), currentTarget));
  }

  /** Each frame while presenting: the head, the hit test, the sticks, a followed view. */
  function frameUpdate(): void {
    if (renderer === null || camera === null || session === null) return;
    xrFrames += 1;
    const nowMs = performance.now();
    const dt = lastFrameAt === 0 ? 0 : Math.min(0.1, (nowMs - lastFrameAt) / 1000);
    lastFrameAt = nowMs;
    const frame = renderer.xr.getFrame();
    const refSpace = renderer.xr.getReferenceSpace();
    // The head in real metres: this frame's viewer pose (three copies it into the camera only at render time,
    // so the camera's own place is a frame behind here).
    const pose = frame !== null ? frame.getViewerPose(refSpace) : null;
    if (pose) {
      const { position: hp, orientation: hq } = pose.transform;
      headPos.set(hp.x, hp.y, hp.z);
      headQuat.set(hq.x, hq.y, hq.z, hq.w);
      // The user camera takes the head's pose now, before the modules run (three copies it in only at render):
      // everything that reads the camera this frame (the characters' draw-order test, a game's own logic) sees the
      // view that will be drawn, and its inverse matches. Without this the talk page's character re-sorted its
      // points every frame in a headset (the camera's inverse and its world matrix disagreed between frames).
      camera.position.copy(headPos);
      camera.quaternion.copy(headQuat);
      camera.updateMatrixWorld(true);
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
      // The eyes' view this frame, for what sorts by the camera (the characters' draw order): a game's own camera
      // writes may land on the camera later in the frame, but the drawn view is the head's.
      const xrView = (camera.userData.xrView as Matrix4 | undefined) ?? new Matrix4();
      xrView.copy(camera.matrixWorldInverse);
      camera.userData.xrView = xrView;
    } else {
      headPos.copy(camera.position);
      headQuat.copy(camera.quaternion);
    }
    if (pose) levers?.eachFrame(pose);
    telemetry?.frame(headPos, headQuat);
    if (panel !== null && mode === 'vr') {
      if (!panelPlaced && pose) {
        panel.placeInFront(headPos, headQuat);
        panelPlaced = true;
        // The first frame drawn: the six seconds open start now (a heavy page's first frames come long after the
        // session started, and the person must see the panel exists).
        panel.setOpen(true, PANEL_HANDLE.firstOpenMs, 'first frame');
      } else if (pose) panel.follow(headPos, headQuat, dt);
      rays.length = 0;
      for (const c of controllers) if (c.visible) rays.push(c.matrixWorld);
      panel.update(rays);
      // The open panel rests as the handle 4 s after the ray left it; never mid-change or mid-test.
      panel.tick(nowMs, (levers?.busy() ?? false) || speedRunning);
      panel.refresh();
    }
    updateCaption();
    animateHalo();
    if (frame !== null && hitSource !== null && hitViewer !== null) {
      const results = frame.getHitTestResults(hitSource);
      const pose = results.length > 0 ? results[0].getPose(refSpace) : undefined;
      if (pose) {
        hitPose.fromArray(pose.transform.matrix);
        hitPoint.setFromMatrixPosition(hitPose);
        reticle.position.copy(hitPoint);
        reticle.quaternion.setFromRotationMatrix(hitPose);
        reticle.visible = true;
        hitFresh = true;
      } else {
        reticle.visible = false;
        hitFresh = false;
      }
    } else if (mode === 'vr' && controlsOn && (listeners.get('floor')?.size ?? 0) > 0) {
      // A headset page with the walk rule: the ring on the real floor where a controller points (the right hand
      // first), so the person sees where a trigger pull would send the character. Pages without the rule: no ring.
      const spot = controllerFloorHit(1) ?? controllerFloorHit(0);
      if (spot !== null) {
        hitPoint.copy(spot);
        reticle.position.copy(spot);
        reticle.quaternion.identity();
        reticle.visible = true;
        hitFresh = true;
      } else {
        reticle.visible = false;
        hitFresh = false;
      }
    }
    if (controlsOn) {
      for (const source of session.inputSources) {
        const pad = source.gamepad;
        if (!pad || pad.axes.length < 4) continue;
        if (source.handedness === 'left') {
          // One walking model: the game's keys in a following view (the hero walks, the view follows), the
          // person's own walk in the fixed views (`walk`).
          const walking = walkMode();
          stickMoving = isFollow(view) && Math.hypot(pad.axes[2], pad.axes[3]) > 0.15;
          if ((isFollow(view) || walking === 'keys') && keys)
            keys.apply(stickKeys(pad.axes[2], pad.axes[3]));
          else if (walking === 'rig' && mode === 'vr' && !isFollow(view))
            walkRig(pad.axes[2], pad.axes[3], dt);
        }
        if (source.handedness === 'right') {
          // The viewer turns in place: smoothly while the stick is held (the default: 90 degrees a second at full
          // tilt, eased from a dead zone so a resting thumb does nothing; one log line when it comes to rest, with
          // the whole turn), or a 30-degree step per flick when the Turning lever says steps. The turn itself goes
          // through `turnViewer`: one model for the fixed and the following views.
          const x = pad.axes[2];
          let turn: number;
          if (turnMode === 'steps') {
            turn = snapTurn(snap, x);
            if (turn !== 0)
              telemetry?.event('turn', {
                degrees: Math.round((turn * 180) / Math.PI),
                mode: 'steps',
              });
          } else {
            const dead = 0.15;
            turn = 0;
            if (Math.abs(x) > dead) {
              const eased = Math.sign(x) * ((Math.abs(x) - dead) / (1 - dead)) ** 2;
              turn = -eased * TURN_RATE * dt;
              smoothTurned += turn;
            } else if (smoothTurned !== 0) {
              telemetry?.event('turn', {
                degrees: Math.round((smoothTurned * 180) / Math.PI),
                mode: 'smooth',
              });
              smoothTurned = 0;
            }
          }
          turningSmoothly = turnMode === 'smooth' && turn !== 0;
          turnViewer(turn);
        }
      }
    }
    if (isFollow(view)) {
      // The hero this frame; the view holds, glides or snaps after it by the comfort rules, the stick's turns added
      // to its facing, the viewer at the offset from its floor point.
      const f = options.follow?.at(view) ?? null;
      if (f) {
        lastFollowOffset = f.offset;
        catchUp(followState, { at: f.at, facing: f.facing + followTurn }, dt, comfort);
      }
      if (followState.started)
        applyRig(
          followRig(
            followState.at,
            followState.facing,
            [headPos.x, headPos.y, headPos.z],
            followOffset(lastFollowOffset),
          ),
        );
    } else followContent();
    keepFog();
    // The tunnel only while a following view glides or the stick turns: the fixed views (the table, life size) never
    // narrow, whatever the last glide left behind.
    // Through the eyes only the sticks narrow it (the walk, the turn); in the shoulder view the glide too.
    const narrowMoving =
      narrowing !== 'off' &&
      (turningSmoothly ||
        (view === 'throughEyes' ? stickMoving : isFollow(view) && followState.moving));
    if (narrow !== null)
      narrow.set(narrowStep(narrow.open, narrowMoving, dt, narrowing === 'strong' ? 0 : 0.45));
    // The eyes drawn: the views with a picture (a phone reports one; an emulator may report a second, empty one).
    if (renderer.xr.isPresenting) {
      let eyes = 0;
      for (const c of renderer.xr.getCamera().cameras)
        if ((c.viewport?.z ?? 0) > 0 && (c.viewport?.w ?? 0) > 0) eyes += 1;
      stats.eyes = Math.max(1, eyes);
    } else stats.eyes = 1;
  }

  // Two fingers on the overlay: resize and turn the placed content.
  const onPointerDown = (e: PointerEvent): void => {
    if (mode !== 'ar' || e.pointerType !== 'touch') return;
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    lastFingers = null;
  };
  const onPointerMove = (e: PointerEvent): void => {
    if (mode !== 'ar' || !touches.has(e.pointerId)) return;
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size !== 2 || target === null) return;
    const [a, b] = [...touches.values()];
    const now = fingers(a, b);
    if (lastFingers !== null && lastFingers.distance > 0) {
      const next = applyGesture(
        { size: target.size, yaw: target.yaw },
        { ratio: now.distance / lastFingers.distance, turn: -(now.angle - lastFingers.angle) },
      );
      placeAt({ ...target, size: next.size, yaw: next.yaw });
    }
    lastFingers = now;
  };
  const onPointerUp = (e: PointerEvent): void => {
    touches.delete(e.pointerId);
    lastFingers = null;
  };

  const module: XrModule = {
    id: 'xr',
    // Before the input module (-100) and every game module: the head and the sticks are this frame's.
    order: -200,
    get service() {
      return ctx === null ? null : service;
    },

    async init(host) {
      // A headset or a phone's camera view is the renderer's: a headless host (a room's authority) has none.
      const context = renderContextOf(host, 'xr');
      ctx = context;
      renderer = context.renderer;
      camera = context.camera;
      support ??= await detectXrSupport();
      // One button by device (the published page's rule): a phone is for the room view, a headset or a
      // computer with headset software for the headset view; the gate's button on the ordinary page says the same.
      available = viewsByDevice(canEnter(support, context.caps.webgpu), support.device);
      onPhone = support.device === 'phone';
      const hasDom = typeof document !== 'undefined';
      if (hasDom && onPhone) document.documentElement.classList.add('xr-phone');
      if (hasDom) {
        if (options.overlay) {
          overlayRoot = options.overlay;
        } else {
          overlayRoot = document.createElement('div');
          overlayRoot.className = 'gameable-xr-overlay';
          overlayRoot.style.cssText =
            'position:fixed;inset:0;pointer-events:none;z-index:39;background:transparent';
          document.body.append(overlayRoot);
          ownOverlay = true;
        }
        if (options.buttons !== false) {
          row = buttonRow(
            options.buttons?.container ?? overlayRoot,
            options.buttons?.container !== undefined,
          );
          buttons.vr = pillButton(words.vr, true);
          buttons.ar = pillButton(words.ar, true);
          buttons.place = pillButton(words.place, true);
          buttons.size = pillButton(words.tabletop);
          buttons.leave = pillButton(words.leave);
          buttons.menu = pillButton('Menu');
          buttons.menu.addEventListener('click', () => {
            menuOpen = !menuOpen;
            document.documentElement.classList.toggle('xr-menu-open', menuOpen);
            updateButtons();
          });
          row.append(
            buttons.vr,
            buttons.ar,
            buttons.place,
            buttons.leave,
            buttons.menu,
            buttons.size,
          );
          if (options.speedTest) {
            speedButton = pillButton('Run the speed test');
            speedButton.addEventListener('click', () => {
              void service.runSpeedTest();
            });
            row.append(speedButton);
          }
          if (options.back) {
            backLink = document.createElement('a');
            backLink.href = options.back.href;
            backLink.textContent = options.back.words ?? 'Back to the tests';
            backLink.className = 'gameable-xr-back';
            backLink.style.cssText = pillButton('').getAttribute('style') ?? '';
            backLink.style.setProperty('text-decoration', 'none');
            row.append(backLink);
          }
          const fail = (error: unknown): void => {
            console.warn(error instanceof Error ? error.message : String(error));
          };
          buttons.vr.addEventListener('click', () => {
            void service.enter('vr').catch(fail);
          });
          buttons.ar.addEventListener('click', () => {
            void service.enter('ar').catch((error: unknown) => {
              fail(error);
              // The phone refused the camera view: say what is missing (an Android phone without its camera-view
              // service answers "not supported" and nothing else happens).
              if (notice && mode === null) {
                notice.textContent = /not supported/i.test(
                  error instanceof Error ? error.message : String(error),
                )
                  ? 'This phone cannot open the room view yet. On Android, install "Google Play Services for AR" from the Play Store, then reload this page.'
                  : 'The room view did not start. Reload the page and try again.';
                notice.hidden = false;
                noticeIsNote = false;
              }
            });
          });
          buttons.place.addEventListener('click', () => {
            service.place();
          });
          buttons.size.addEventListener('click', () => {
            service.setView(view === 'tabletop' ? 'lifeSize' : 'tabletop');
          });
          buttons.leave.addEventListener('click', () => {
            void service.exit();
          });
          // A tap on a button is not a tap on the room.
          row.addEventListener('beforexrselect', (e) => {
            e.preventDefault();
          });
          updateButtons();
        }
        // The numbers are kept whether the card shows or not (`stats`: frames a second, points in view: a page's
        // step-up rule and a test rig read them); the card itself only when asked.
        readout = createReadout(options.readout ? overlayRoot : null);
        Object.assign(readout.stats, stats);
        readout.setCompact(onPhone);
        if (onPhone) {
          arHint = document.createElement('p');
          arHint.className = 'gameable-xr-hint';
          arHint.hidden = true;
          // Short, wrapped inside the screen, low (above a page's buttons, never across the character's face); gone
          // once the content is placed.
          arHint.textContent = words.hint;
          arHint.style.cssText =
            'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(184px + env(safe-area-inset-bottom, 0px));' +
            'width:max-content;max-width:calc(100vw - 32px);box-sizing:border-box;margin:0;padding:10px 16px;' +
            'border-radius:16px;background:rgba(0,0,0,0.7);color:#fff;' +
            'font:600 14px/1.4 "Plus Jakarta Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;' +
            'z-index:41;pointer-events:none;text-align:center';
          overlayRoot.append(arHint);
        }
        if (options.desk) {
          const deskUrl = options.desk;
          const check = async (): Promise<void> => {
            if (mode !== null) return;
            const ctrl = new AbortController();
            const timer = setTimeout(() => {
              ctrl.abort();
            }, 6000);
            let ok: boolean;
            try {
              const r = await fetch(deskUrl, { cache: 'no-store', signal: ctrl.signal });
              ok = r.ok;
            } catch {
              ok = false;
            } finally {
              clearTimeout(timer);
            }
            if (!ok) {
              if (deskSilentSince === null) {
                deskSilentSince = Date.now();
                telemetry?.event('desk-silent', {});
              }
              if (notice) {
                notice.textContent = 'The desk is not answering; try again in a moment.';
                notice.hidden = false;
                noticeIsNote = false;
              }
            } else if (deskSilentSince !== null) {
              const seconds = Math.round((Date.now() - deskSilentSince) / 1000);
              deskSilentSince = null;
              telemetry?.event('desk-back', { silentForS: seconds });
              if (notice) {
                notice.textContent = `The desk is answering again (it was silent for ${String(seconds)} s).`;
                notice.hidden = false;
                noticeIsNote = false;
              }
            }
          };
          void check();
          deskTimer = setInterval(() => {
            void check();
          }, 10_000);
        }
        // The safety net's notice and the refusal words, above the buttons: on every page, levers or none (inside the
        // levers' block, a published page would have nowhere to say why a view was left).
        notice = document.createElement('p');
        notice.className = 'gameable-xr-notice';
        notice.hidden = true;
        notice.setAttribute('role', 'alert');
        notice.style.cssText =
          'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(84px + env(safe-area-inset-bottom, 0px));' +
          'max-width:min(92vw,640px);margin:0;padding:12px 18px;border-radius:16px;background:#000;color:#fff;' +
          'font:600 15px/1.4 "Plus Jakarta Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;' +
          'border:1px solid #ff7ab8;z-index:41;pointer-events:none;text-align:center';
        if (onPhone) {
          // above the page's own panel, which holds the bottom of a phone's screen
          notice.style.bottom = 'auto';
          notice.style.top = 'calc(100px + env(safe-area-inset-top, 0px))';
        }
        overlayRoot.append(notice);
        if (options.levers !== false) {
          levers = createLevers({
            // A lever never ends the view: the drawing size and the eyes' passes apply from the next entry.
            hooks: { ...(options.levers ?? {}) },
            renderer: context.renderer,
            log: (kind, data) => telemetry?.event(kind, data),
            initial: options.leversStart,
            rememberKey: options.leversRemember,
            multiview: (onePass) => {
              multiviewWanted = onePass;
            },
            pointsDrawn: () => (ctx ? countPoints(ctx.scene) : -1),
            turnMode: (m) => {
              turnMode = m;
            },
          });
          if (row !== null) {
            leverPage = levers.pageButtons(() => {
              updateButtons();
            });
            row.append(...leverPage);
            // folded on a phone from the start (the page's own hooks are not ready to be asked yet: no
            // `updateButtons` here)
            if (onPhone) for (const b of leverPage) b.style.display = 'none';
          }
        }
        if (options.telemetry) {
          telemetry = createTelemetry(options.telemetry, {
            engine: () => ({
              renderer: context.renderer,
              frameTiming: context.frameTiming ?? null,
            }),
            state: () => ({
              mode,
              view,
              presenting: mode !== null,
              support,
              available,
              fps: stats.fps,
              points: stats.points,
              eyes: stats.eyes,
              levers: levers?.settings() ?? null,
              shown: levers?.settingsLine() ?? null,
              framebufferScale: context.renderer.xr.getFramebufferScaleFactor(),
              foveation: context.renderer.xr.getFoveation(),
              multiview: multiviewInForce(),
              multiviewWanted:
                multiviewWanted ??
                (context.renderer.xr as XrManagerInside)._useMultiviewIfPossible ??
                false,
            }),
            session: () => session,
          });
          telemetry.start();
        }
        overlayRoot.addEventListener('pointerdown', onPointerDown);
        overlayRoot.addEventListener('pointermove', onPointerMove);
        overlayRoot.addEventListener('pointerup', onPointerUp);
        overlayRoot.addEventListener('pointercancel', onPointerUp);
      }
      emit('ready', available);
      return service;
    },

    beginFrame() {
      if (mode !== null) frameUpdate();
      if (ctx) {
        // The frame's processor time, smoothed; the graphics card's time once a second from its own timer.
        stats.cpuMs = stats.cpuMs * 0.9 + (ctx.frameTiming?.totalMs ?? 0) * 0.1;
        if (ctx.time.now - gpuReadAt > 1000) {
          gpuReadAt = ctx.time.now;
          readGpuMs(ctx.renderer, (ms) => {
            stats.gpuMs = ms;
          });
        }
      }
      if (readout && ctx) {
        readout.stats.cpuMs = stats.cpuMs;
        readout.stats.gpuMs = stats.gpuMs;
        readout.stats.rate = session
          ? ((session as XRSession & { frameRate?: number }).frameRate ?? null)
          : null;
        readout.setWarning(options.warning?.() ?? '');
        // the settings line carries measured numbers (the posing rate): refreshed every frame, redrawn only on a change
        readout.setSettings(
          [noteWords, levers?.settingsLine() ?? ''].filter((w) => w.length > 0).join(' · '),
        );
        readout.sample(ctx.time.now, ctx.scene, stats.eyes);
        stats.fps = readout.stats.fps;
        stats.points = readout.stats.points;
      }
    },

    dispose() {
      if (session !== null) void session.end().catch(() => undefined);
      restorePage();
      overlayRoot?.removeEventListener('pointerdown', onPointerDown);
      overlayRoot?.removeEventListener('pointermove', onPointerMove);
      overlayRoot?.removeEventListener('pointerup', onPointerUp);
      overlayRoot?.removeEventListener('pointercancel', onPointerUp);
      telemetry?.stop();
      telemetry = null;
      notice?.remove();
      notice = null;
      row?.remove();
      readout?.dispose();
      if (deskTimer !== null) clearInterval(deskTimer);
      deskTimer = null;
      if (ownOverlay) overlayRoot?.remove();
      overlayRoot = null;
      reticle.geometry.dispose();
      reticle.material.dispose();
      goal.geometry.dispose();
      goal.material.dispose();
      narrow?.dispose();
      narrow = null;
      panel?.dispose();
      panel = null;
      listeners.clear();
      ctx = null;
    },
  };

  return module;
}
