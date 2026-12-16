/**
 * `gameable/host` — the host half of the wasm game-logic boundary.
 *
 * Loads a `jco transpile`d component, supplies the `gameable:engine/*` imports,
 * encodes `frame-input`, applies `frame-output` to an `EngineAdapter`, and
 * offers the identical `direct` sandbox that runs the same guest with no build
 * step.
 *
 * @example
 * ```ts
 * import { createSandbox, applyOutput, NullEngineAdapter } from 'gameable/host';
 *
 * const adapter = NullEngineAdapter();
 * const sandbox = await createSandbox({ mode: 'direct', game, host });
 * sandbox.init({ seed: 1n, fixedHz: 60, viewportWidth: 1, viewportHeight: 1, devMode: true });
 * applyOutput(adapter, sandbox.tick(input));
 * ```
 */

/**
 * Package identity marker.
 *
 * @example
 * ```ts
 * import { PACKAGE } from 'gameable/host';
 *
 * console.log(PACKAGE); // 'gameable/host'
 * ```
 */
export const PACKAGE = '@gameable/wasm-host' as const;

export { createDirectSandbox, createSandbox } from './sandbox';
export type {
  DirectSandboxOptions,
  GuestNamespace,
  Instantiate,
  Sandbox,
  SandboxOptions,
  WasmSandboxOptions,
} from './sandbox';

export { NullEngineAdapter } from './adapter/EngineAdapter';
export type { AdapterCall, EngineAdapter, NullAdapter } from './adapter/EngineAdapter';

export {
  createEngineAdapter,
  createEngineHost,
  createGameSlot,
  createHostLoop,
} from './engineAdapter';
export type {
  EngineAdapterHandle,
  EngineAdapterOptions,
  VfxSink,
  EngineHostOptions,
  GameSlot,
  HostLoopOptions,
} from './engineAdapter';

// The `game` module's base class, for a loop of its own (the multiplayer client loop).
export { GuestLoop } from './loop';
export type { GuestLoopOptions, LoopAdapter, LoopEngine, StepTap } from './loop';
export { copyInputState, createInputSnapshot } from './adapter/inputSnapshot';

export { createDomHud } from './hud';
export type { DomHudOptions, HudDocument, HudElement, HudModel, HudRenderer } from './hud';

export { applyCommand, applyOutput } from './apply';

export { quantizeInput, quantizeSeed } from './abi';

export { createInputEncoder } from './encode-input';
export type { EncodeArgs, InputEncoder, InputSnapshot } from './encode-input';

export { hostBindings } from './host-bindings';
export type { HostBindings } from './host-bindings';

export { minimalWasi } from './wasi-stubs';
export type { MinimalWasiOptions, StderrSink } from './wasi-stubs';

/**
 * Loading by order, with progress: one `fetch` that lets the first character's
 * files through first and counts every byte. The character bridge makes one
 * for its packages; a host that fetches something of its own can make its own.
 *
 * @example
 * ```ts
 * import { createLoadOrder } from 'gameable/host';
 *
 * const order = createLoadOrder({ order: ['char.hero'], onProgress: (p) => console.log(p.loaded) });
 * const ticket = order.begin(1, 'char.hero', 'characters/hero/character.json');
 * console.log(ticket.progress.state); // 'waiting'
 * ```
 */
export { createLoadOrder, loadKindOf } from './loading';
export type {
  CharacterLoadProgress,
  LoadKind,
  LoadOrder,
  LoadOrderOptions,
  LoadProgress,
  LoadTicket,
} from './loading';

/**
 * The cutscene bridge: the core's cutscene player wired to the engine (the
 * stage paused, the sound ducked) and to the game (`cutscene.play` in the SDK,
 * the end back as a `cutscene-event`). An option a game asks for, never a
 * default: wire it only when the game calls one.
 *
 * @example
 * ```ts
 * import { createCutsceneBridge } from 'gameable/host';
 *
 * const cutscenes = createCutsceneBridge({ engine, events: adapter.events });
 * // createEngineAdapter({ ..., cutscene: cutscenes.handle })
 * cutscenes.handle({ action: 'skip', asset: 0, fadeInMs: 0, fadeOutMs: 0, skippable: true, pause: true });
 * ```
 */
export { createCutsceneBridge } from './cutscenes';
export type { CutsceneBridge, CutsceneBridgeOptions, CutsceneMixer } from './cutscenes';

/**
 * Neutral records and operations for an optional host character provider.
 *
 * @example
 * ```ts
 * import type { CharacterClipEnd } from 'gameable/host';
 * const event: CharacterClipEnd = { entity: 1, clip: 'idle', name: 'loop', time: 0 };
 * console.log(event.clip);
 * ```
 */
export type {
  CharacterClipEnd,
  HostFightBase,
  HostFightCameraOut,
  HostFightContact,
  HostFightHit,
  HostFightRequest,
  HostFightShot,
  HostFightState,
  HostFightStrike,
  CharacterMotionRequest,
  CharacterMotionSaid,
  HostCharacterSpawn,
  HostCharacters,
} from './hostCharacters';

/**
 * The page's playtest: record a person playing, learn to play from it in the
 * browser (behaviour cloning, no dependency), let the agent play, and sum up
 * where players die and get stuck. The host loop makes one and publishes it
 * as `window.__gameable.playtest`; games mark what only they know with the
 * SDK's `playtest` facade.
 *
 * @example
 * ```ts
 * import { playtestOf } from 'gameable/host';
 *
 * const playtest = playtestOf();
 * playtest?.record();
 * // ... a person plays ...
 * playtest?.stop();
 * await playtest?.train();
 * const result = await playtest?.run({ episodes: 3, maxSeconds: 60 });
 * console.log(result?.summary.findings);
 * ```
 */
/**
 * The page's editor: the game paused, its actors listed from the guest, one
 * picked with a click and moved with a gizmo, so a person lays a level out by
 * hand. The host loop makes one and publishes it as `window.__gameable.editor`.
 * A move is a preview; whoever drives the editor saves the level file
 * (`applyLevelEdits` in the SDK) and reloads the game.
 *
 * @example
 * ```ts
 * import { editorOf } from 'gameable/host';
 *
 * const editor = editorOf();
 * await editor?.enter();
 * const door = editor?.actors().find((a) => a.class === 'Door');
 * if (door) editor?.select(door.id);
 * editor?.on((event) => {
 *   if (event.type === 'changed') console.log(event.id, event.position);
 * });
 * ```
 */
export { createEditor, Editor, editorOf, publishEditor } from './editor';
export type {
  EditorActor,
  EditorController,
  EditorCameraState,
  EditorView,
  EditorViewMode,
  EditorShowFlag,
  EditorCommand,
  EditorAdapter,
  EditorControls,
  EditorEvent,
  EditorHost,
  EditorLevels,
  EditorTransform,
  EditorTransformMode,
  EditorTransformPart,
} from './editor';

export {
  createPlaytest,
  decodeTrace,
  encodeTrace,
  gunzip,
  gzip,
  HEADS,
  OBS_SIZE,
  OBS_VERSION,
  playtestOf,
  PlaytestController,
  Policy,
  publishPlaytest,
  summarise,
  summariseAll,
  trainBehaviourCloning,
} from './playtest';
export type {
  AgentOptions,
  Head,
  Hotspot,
  PlaytestEvent,
  PlaytestHost,
  PlaytestInput,
  PlaytestMode,
  PlaytestNotice,
  PlaytestStatus,
  PlaytestSummary,
  PolicyJson,
  Assessment,
  PracticeOptions,
  PracticeResult,
  PracticeRound,
  RunEvents,
  RunOptions,
  RunResult,
  Trace,
  TraceHeader,
  TraceKind,
  TrainOptions,
  TrainProgress,
  TrainResult,
} from './playtest';

/**
 * Retained, themed UI overlay for game screens.
 *
 * @example
 * ```ts
 * import { createDomUi } from 'gameable/host';
 * const ui = createDomUi({ onEvent: console.log });
 * ui.set(JSON.stringify({ nodes: [{ type: 'text', text: 'Ready' }] }));
 * ```
 */
export { createDomUi } from './ui';
/**
 * Project a world point into CSS screen coordinates without allocating.
 *
 * @example
 * ```ts
 * import { projectToScreen } from 'gameable/host';
 * const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
 * const point = { x: 0, y: 0 };
 * projectToScreen(matrix, 0, 0, 0, 800, 600, point);
 * ```
 */
export { projectToScreen } from './ui';
/**
 * The renderer driven by UI payloads and per-frame camera projection.
 *
 * @example
 * ```ts
 * import { createDomUi, type UiRenderer } from 'gameable/host';
 * const ui: UiRenderer = createDomUi({ onEvent: console.log });
 * ui.clear();
 * ```
 */
export type { UiRenderer } from './ui';
/**
 * Minimal document contract for a real DOM or a test stand-in.
 *
 * @example
 * ```ts
 * import type { UiDocument } from 'gameable/host';
 * const uiDocument: UiDocument = document;
 * uiDocument.createElement('button');
 * ```
 */
export type { UiDocument } from './ui';
/**
 * Minimal element contract shared by the renderer and fake DOM tests.
 *
 * @example
 * ```ts
 * import type { UiElement } from 'gameable/host';
 * const container: UiElement = document.body;
 * container.focus();
 * ```
 */
export type { UiElement } from './ui';

/**
 * Register the page's Play action, shared by people, capture and playtest.
 *
 * @example
 * ```ts
 * import { onStart } from 'gameable/host';
 * onStart(({ reason }) => { if (reason === 'player') console.log('Play'); });
 * ```
 */
export { onStart } from './start';

/**
 * Start Play once and wait for two rendered frames after the guest event.
 *
 * @example
 * ```ts
 * import { startGame } from 'gameable/host';
 * await startGame({ reason: 'capture' });
 * ```
 */
export { startGame } from './start';

/**
 * Why Play begins; capture needs no pointer lock or audio permission.
 *
 * @example
 * ```ts
 * import type { StartOptions } from 'gameable/host';
 * const options: StartOptions = { reason: 'playtest' };
 * ```
 */
export type { StartOptions } from './start';

/**
 * Engine-owned page runtime: wasmGuest.
 *
 * @example
 * import { wasmGuest } from 'gameable/host';
 * console.log(wasmGuest);
 */
export { wasmGuest } from './run/sandbox';

/**
 * Engine-owned page runtime: makeSandbox.
 *
 * @example
 * import { makeSandbox } from 'gameable/host';
 * console.log(makeSandbox);
 */
export { makeSandbox } from './run/sandbox';

/**
 * Cancel a pending Play before showing another session's menu.
 *
 * @example
 * import { resetStart } from 'gameable/host';
 * resetStart();
 */
export { resetStart } from './start';
