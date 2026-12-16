import { parseManifest } from 'gameable/assets';
import { audio } from 'gameable/audio';
import type { Engine, EngineContext, EngineModule } from 'gameable/core';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { thingFraming } from './thingFraming';
import { GameInstance, type GameBootContext, type GameHostContext } from 'gameable/game-host';
import type { PhysicsService } from 'gameable/physics';
import { splat, SPLAT_RENDER_ORDER, type AnimatedGaussianSplat } from 'gameable/splat';
import type { HudRenderer } from 'gameable/host';
import type { CharacterBridge } from 'gameable/host/characters';
import { clientFeatures, type ClientFeatureOverrides } from 'gameable/host/features';
import sampleUrl from 'gameable/assets/aosrig_v0.glb?url';
import { world } from 'gameable/world';
import {
  detectXrSupport,
  deviceKind,
  offerXrButton,
  sessionStorageOrNull,
  xrBoot,
} from 'gameable/xr/support';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';
import { BoxGeometry, Mesh, MeshBasicMaterial, Vector3 } from 'three/webgpu';
import { tapControls } from './controls';
import {
  contactShadow,
  floorBody,
  groundStage,
  panoramaStage,
  placeStage,
  worldStage,
  whiteWorld,
  type Stage,
} from './stage';
import { CHARACTER, createTalk, type TalkMeasure } from './talk';
import { pageFace, type PageFace } from './drawnFace';
import { chatFromAddress, createUi, mountBadge } from './ui';
import { showGround } from './ground';
import { askCode } from './code';
import { askEarly } from './early';
import { firstPackage } from './startPackage';
import { lightFromPanorama, showPanorama } from './panorama';
import {
  loadPlan,
  loadVisit,
  wantsLite,
  type VisitConfig,
  type VisitSetting,
  type VisitThing,
} from './visit';
import { placeLoad, roomViewInputs, smallPicture } from './placeLoad';
import { sayNotDrawn, sayShown, shownAfterFirstFrame } from './shown';
import { createPageWait, type WaitView } from './wait/page';
import { fullTurn } from './turns';
import { lookOf, readLensWords, readPose, watchLook, type Orbit } from './look';
import type { VisitXr } from './xr';

// An upgraded visit may keep its original game-owned early loader.
const loadEarly: (
  descriptor: string | null,
  base: string,
  first: string | null,
  fetcher: typeof fetch | undefined,
  picture: string | null,
  onProgress?: (loaded: number, total: number) => void,
) => Pick<ReturnType<typeof askEarly>, 'fetch' | 'asked'> & {
  readonly picture?: Promise<Blob | null>;
} = askEarly;
// The same for its own stage and talk: one from before these gave a place its light and a drawn face its sentences.
const standPlace: (
  engine: Engine,
  setting: VisitSetting,
  physics: PhysicsService | null,
  onPoints?: (points: AnimatedGaussianSplat) => void,
) => Promise<Stage> = placeStage;
const startTalk: (
  engine: Engine,
  characters: CharacterBridge,
  ui: ReturnType<typeof createUi>,
  config: VisitConfig,
  face: PageFace | null,
) => ReturnType<typeof createTalk> = createTalk;

/** What a test or a measurement reads. */
interface VisitReport {
  mode: string;
  view: string;
  lite: boolean;
  package: string;
  /** The place's points as loaded, or null (no place, or its panorama alone on the phone load). */
  place: string | null;
  /** The place's panorama, or null. */
  panorama: string | null;
  /** Milliseconds from navigation start. */
  firstFrameMs?: number;
  /** When the character's points were first drawn still (`loading.stillFirst`), before it stood. */
  stillMs?: number;
  placeMs?: number;
  readyMs?: number;
  /** Bytes the character packages took, as they streamed (the engine's loading order counts them). */
  bytes: number;
  /** The full package that takes over from the lighter one on a computer, or null. */
  then: string | null;
  /** The addresses asked for right after the lookup, beside the engine's boot (src/early.ts). */
  early?: readonly string[];
  /** When the full package took over (milliseconds from navigation start), or why it did not. */
  upgradeMs?: number;
  upgradeError?: string;
  /** The head joint's height, metres. */
  head?: number;
  error?: string;
  /** Push a status line to the game, as the page does. */
  tell?: (text: string) => void;
  /** Where the camera is and what the game last said on the HUD. */
  where?: () => { camera: number[]; hud: unknown; face: number };
  /** The body clips playing this frame and their weights (the mixer's, after its fade). */
  weights?: () => Record<string, number>;
  /** A joint's world position and turn, by name (`head`, `root`, or the rig's own), or null. */
  joint?: (name: string) => { position: number[]; quaternion: number[]; name: string } | null;
  /** Hang a stand-in bar on a joint (a measurement of `attach`); true when it hangs. */
  prop?: (joint: string) => boolean;
  /** Play one of her clips by name once (a measurement of what a clip does with her arms). */
  playClip?: (name: string) => boolean;
  /** Whether the character draws the inside of its mouth (the compute paths do; the fallback skin does not), or null before it stands. */
  mouthInside?: () => boolean | null;
  /** Which picture each part of a drawn face shows now, or null (a character without one, or not hung yet). */
  drawnFace?: () => Readonly<Record<string, string>> | null;
  /** What the shadows say: the level, where the light was read from, its direction, their strength; null without them. */
  shadows?: () => unknown;
  /** What moves her: the motion sets read on her rig, her package's own set, the clips, and the bridge options the page stated. */
  motion?: () => Record<string, unknown> | null;
  /** The engine's clock against the page's (a measurement of a view's pace). */
  clock?: () => Record<string, number>;
  /** The page's talk for a test rig: a press of the talk button, a typed line, the lines said, the state line. */
  talk?: {
    press: () => void;
    ask: (text: string) => void;
    lines: () => string[];
    state: () => string;
    active: () => boolean;
    listening: () => boolean;
    micStates: () => { t: number; state: string }[];
    forceLook: (look: 'off' | 'starting' | 'on' | 'hearing' | 'refused' | 'failed' | null) => void;
    /** The body's part in the talk: the life's state, the talking gesture, the reply's clips (src/talk.ts). */
    measure: () => TalkMeasure;
  };
}

declare global {
  interface Window {
    __VISIT__?: VisitReport;
  }
}

/** What a test or a measurement reads (`window.__VISIT__`). */
interface ThingReport {
  thing: string;
  /** The place's splat as loaded, or null (the white world, or its panorama alone on a phone). */
  place: string | null;
  splats?: number;
  /** Milliseconds from navigation start. */
  readyMs?: number;
  error?: string;
}

/**
 * Page choices for a character or a static thing. The engine host owns the lifecycle.
 * @example
 * import { runHost } from 'gameable/game-host';
 * import { VisitInstance } from './instance';
 * void runHost({ game: false, instance: VisitInstance });
 */
export class VisitInstance extends GameInstance {
  override pointerLockOnStart(): boolean {
    return false;
  }
  override onFailure(error: unknown): 'handled' {
    // The page shows the engine's words for a failure: nothing is waited for any more (src/wait/).
    window.__visitWait?.letGo();
    return super.onFailure(error);
  }
  override async prepare(_context: GameBootContext): Promise<void> {
    const loadedVisit = await visitInputs();
    const pageOptions = { search: location.search, storage: sessionStorageOrNull() };
    const device = deviceKind(navigator.userAgent, navigator.maxTouchPoints);
    // The gate before the browser is asked what views it has: the press that reloaded the page, and a level-only
    // link's wait for the WebGL choice.
    const preBoot = xrBoot({ vr: false, ar: false, gpuInXr: false, device }, pageOptions);
    // The room view asks for and draws no place and no world (`roomViewInputs`).
    const config = roomViewInputs(loadedVisit.config, preBoot.entering);
    const { error } = loadedVisit;
    const canvas = _context.canvas;
    if (!config.setting && !config.world && config.ground) showGround(config.ground);
    if (config.thing) {
      this.prepareThing({ ...config, thing: config.thing }, canvas);
      return;
    }
    // The wait (src/wait/): the cloud has been up since the page's first moment; from here the page tells it what
    // it learns of the character.
    const waiting = createPageWait(window.__visitWait ?? null, config.figure);
    let loadedCharacters: CharacterBridge | undefined;
    let fallbackTalk: ReturnType<typeof createTalk> | undefined;
    const touch = matchMedia('(pointer: coarse)').matches;
    const gpuAvailable = navigator.gpu !== undefined;
    const liteFor = (webgpu: boolean): boolean =>
      wantsLite(config.lite, {
        coarse: touch,
        shortSide: Math.min(innerWidth, innerHeight),
        memoryGb: (navigator as { deviceMemory?: number }).deviceMemory ?? 8,
        webgpu,
      });
    // The package drawn first and its points, asked for now, beside the engine's boot (src/early.ts): the studio's
    // stage asks for its character's points as soon as it knows the character, and so does this page. Which package that
    // is the device and the tab's own note decide (a headset stands on its lightest level, src/levels.ts), before the
    // browser is asked what views it has.
    const drawnFirst = firstPackage(config, preBoot, liteFor(gpuAvailable));
    // The code it needs is asked beside them (src/code.ts): the host reaches it one step after another.
    if (config.level ?? config.character) askCode(location.href);
    // The ring counts the bytes of the copy drawn first as they arrive, from the first ask (src/wait/bytes.ts), against
    // the sizes its descriptor lists: the engine's own count starts only once it asks, often after his first copy.
    const early = loadEarly(
      drawnFirst,
      location.href,
      drawnFirst ? (config.firstPoints[drawnFirst]?.src ?? null) : null,
      undefined,
      // The place's picture, the small file, right after the first part of the points (src/placeLoad.ts `smallPicture`).
      !config.world && smallPicture(config.setting?.pano ?? null)
        ? (config.setting?.pano ?? null)
        : null,
      (loaded, total) => waiting.progress(loaded, total),
    );

    // The one gate every page shares (`xrBoot`): the page boots exactly as before unless the device is a headset, a
    // person pressed the button (the page reloaded into the lighter path: the WebGL backend, the renderer's own
    // clock, the headset part `src/xr.ts`), or a test page asked (`?xrtest=1`). What the browser could do decides
    // only whether the one button is shown.
    const xrSupport = await detectXrSupport();
    const boot = xrBoot(xrSupport, pageOptions);
    // The gate's own road (the lighter path is WebGL on a headset or after the room button's press).
    const gateBackend = boot.backend('auto');
    const lite = liteFor(gpuAvailable && gateBackend !== 'webgl');
    // A phone draws on WebGL, the road the room view's reload has always taken (on an iPhone, on the published link,
    // the WebGPU road loaded the files and drew nothing for a minute or more, every open; after the room button's
    // reload onto WebGL she was there at once). A computer keeps WebGPU.
    const backend = lite ? 'webgl' : gateBackend;
    let plan = loadPlan(config, lite);
    // The place: its points on the full load; the phone load shows its panorama alone (`placeLoad`).
    const place = placeLoad(config.setting, lite);
    const placeSrc = place.splat;
    const walk = config.mode === 'hangout';
    // The page's words, and the engine's badge dressed with the credit the publish lookup gives
    // (its words, its link, or hidden); a lookup without one keeps the badge as it is.
    const ui = createUi(config.name, config.mode, touch, config.badge, chatFromAddress());
    if (error) this.onLoadFailure(error);
    const visitXr: VisitXr | null = boot.lighter
      ? await (
          await import('./xr')
        ).createVisitXr({
          support: xrSupport,
          boot,
          config,
          pkg: plan.first,
          ui,
        })
      : null;
    // The ordinary page: the one button where the browser has a view (the press reloads into the lighter path), in
    // the page's dock beside the talk button.
    if (visitXr === null) {
      offerXrButton(boot, { container: ui.roomSlot });
      ui.tagButtons();
    }
    // The level by device (visit.ts, `levelPlan`): a phone the 256, a headset the lightest; a computer as today.
    if (visitXr?.start) plan = { first: visitXr.start.src, then: null, firstBytes: null };
    const pkg = plan.first;
    const report: VisitReport = {
      mode: config.mode,
      view: config.view,
      lite,
      package: pkg ?? 'sample',
      place: placeSrc,
      panorama: place.pano,
      bytes: 0,
      then: plan.then,
      early: early.asked,
    };
    window.__VISIT__ = report;

    let ready = false;

    // The package, and the lighter copy the engine draws first when a computer has both: the
    // engine's loading order fetches the light copy, then the full one, then the place.
    const manifest = parseManifest({
      version: 1,
      assets: [
        pkg
          ? {
              id: 'char.visit',
              type: 'character',
              src: plan.then ?? pkg,
              tags: ['character'],
              rig: { backend: 'aosrig-splat', ...(plan.then ? { light: pkg } : {}) },
            }
          : {
              id: 'char.visit',
              type: 'character',
              src: sampleUrl,
              tags: ['character'],
              rig: { backend: 'skinned' },
            },
        ...(placeSrc ? [{ id: 'place', type: 'splat' as const, src: placeSrc }] : []),
      ],
    });
    // Touch is the engine's: a finger is the pointer (drag to orbit or look, two fingers to zoom),
    // a tap is a click, and in hangout the left thumb is a stick the game reads as W A S D.
    const inputOptions: import('gameable/input').InputOptions = {
      target: canvas,
      touch: { sticks: walk ? 'left' : 'none' },
      overlay: walk && touch,
      actions: { tap: ['Tap'] },
    };
    const taps = tapControls(canvas, walk);
    // The wait is told the camera the page draws through, before every frame is drawn, so its cloud is where the
    // character will be seen (src/wait/page.ts). Last of the modules.
    let drawn: WaitView | undefined;
    const waitModule: EngineModule = {
      id: 'visit-wait',
      order: 900,
      init(ctx: EngineContext) {
        drawn = { camera: ctx.camera };
      },
      update() {
        waiting.see(drawn);
      },
      dispose() {
        drawn = undefined;
      },
    };
    const modules = [
      splat(),
      audio(),
      // A made world instead of a bare place: the engine's world module loads the package.
      ...(config.world ? [world()] : []),
      waitModule,
    ];

    // The engine's loading order: the light copy, then the full one behind it (a computer), the
    // place after the first; the bytes as they come, for the wait's ring and the report. The ring counts the
    // character packages only: the place streams in behind the character.
    let still = false;
    const loading = {
      // The fuller copy of a computer is this page's own to ask, after the place and when the page is quiet
      // (`src/turns.ts`): never behind the lighter one in the line.
      fullCopies: false,
      // The studio's order, so the link loads at the studio's speed: the points drawn
      // the moment they are in, the posed character in their place once its head, bindings and clips are built.
      // The wait's cloud only fills the time before that first copy.
      stillFirst: true,
      onProgress: (progress: {
        loaded: number;
        total: number;
        characters: readonly {
          copy: 'light' | 'full';
          state: string;
          readyAt: number;
          stillAt: number;
        }[];
      }): void => {
        report.bytes = progress.loaded;
        // His first copy is on screen, still (posed when the rest is in): soft under the wait's thinner cloud until he
        // is ready, when the wait goes (below); an older page's own loading line goes, and the page that frames this
        // one is told (the studio's card player: src/shown.ts).
        if (!still && progress.characters.some((c) => c.stillAt > 0)) {
          still = true;
          report.stillMs ??= Math.round(performance.now());
          waiting.soften();
          ui.progress(1);
          sayShown();
        }
        if (!ready) waiting.progress(progress.loaded, progress.total);
        // (an older page's own loading line, where there is one)
        if (progress.total > 0 && !ready && !still)
          ui.progress(Math.min(0.99, progress.loaded / progress.total));
        const full = plan.then ? progress.characters.find((c) => c.copy === 'full') : undefined;
        if (full?.state === 'ready') report.upgradeMs ??= Math.round(full.readyAt);
        else if (full?.state === 'failed')
          report.upgradeError ??= 'the full copy did not take over';
      },
    };
    // On the flat page, make the drawn eye and mouth while the character package loads.
    const drawnFace = boot.lighter
      ? null
      : pageFace({
          descriptor: pkg,
          fetch: early.fetch,
          base: location.href,
          blink: config.life?.blink !== false,
        });
    // The character bridge's options: the page's overrides on the `characters` feature the game
    // declares. The feature reads them when it binds, after the engine has booted, so what changes
    // below before `bindFeatures` still counts.
    const pageBridgeOptions: NonNullable<ClientFeatureOverrides['characters']> = {
      // A phone loads the character alone: no pose corrections with the full package. The lighter copy
      // (the level package) keeps its own shoulder fix: its buffers are a third of the full package's and
      // the correction adds under 1 MB. The mouth interior and the frozen mouth stay off.
      extras: {
        mouth: false,
        corrective: !lite || (config.level !== null && pkg === config.level),
        mouthMesh: 'off',
        // The lighter XR route keeps its original point shape and shadow casters, including on WebGPU.
        ...(boot.lighter ? { pointsBodyShadows: false } : { pointShape: 'studio' as const }),
      },
      // No body options of the page's own: the movement layer's defaults, as the studio's own walk runs them (the
      // studio passes none: the page plays what the studio set up and nothing of its own).
      // The person's Life setting from the lookup: the engine's life layer (the breath, the glances, how she looks at
      // the person) runs on it, as the studio's stage does; absent, the package's own or the defaults.
      ...(config.life ? { lifeSetting: config.life } : {}),
      loading,
      // The character's files through the early asks (src/early.ts): an address asked early is answered from there.
      fetch: drawnFace?.fetch ?? early.fetch,
      // The first part of the points, where the lookup names one: drawn still while the whole points come.
      firstPoints: (url) => config.firstPoints[new URL(url, location.href).href] ?? null,
      // An optional part a package does not carry is normal: note it, never reload.
      warn: (message) => console.info(`[visit] ${message}`),
      onLoadFailed: ({ message }) => {
        if (loadedCharacters?.entryOf(CHARACTER)?.ready) return;
        this.onLoadFailure(message);
        // Conversation remains available when the character cannot be drawn.
        fallbackTalk?.tell('ready:1.6');
        ui.characterReady();
        // (the page that frames this one is told the character could not be drawn: this page shows its own words)
        sayNotDrawn();
        waiting.letGo();
      },
      // The game's `character.say` (the greeting): a line in the chat.
      speech: { say: (_entity, text) => ui.say(text), stop: () => undefined },
    };
    // With the headset part: the runtime sized for the levels the device shows, the load failures logged.
    const bridgeOptions = visitXr ? visitXr.bridgeOptions(pageBridgeOptions) : pageBridgeOptions;

    // These closures retain this page's UI and measurements; runHost invokes them after prepare.
    // The character and its place blend as the studio's stage blends them: together, in the pictures' own colours, so
    // fur and hair end softly on the place behind them. (A headset draws without that layer: it keeps the engine's own.)
    this.engineOptions = () => ({
      renderer: {
        backend,
        antialias: false,
        ...(boot.lighter ? {} : { splatBlend: 'studio' as const }),
      },
      ...(boot.lighter ? { xr: true } : {}),
    });
    this.manifestOptions = () => manifest;
    this.inputOptions = () => inputOptions;
    this.physicsOptions = () => (walk ? { gravity: [0, -9.81, 0], wasmUrl: joltWasmUrl } : null);
    this.pageModules = () => [...modules, taps.module, ...(visitXr?.modules ?? [])];
    this.features = () => clientFeatures({ characters: bridgeOptions });
    this.setupScene = (_context, engine) => {
      const webgpu = engine.ctx.caps.webgpu;
      // No WebGPU (the renderer fell back to WebGL): the character still moves; a computer that had
      // WebGPU in name only keeps the copy it loaded and takes no full one after it.
      if (!webgpu && plan.then !== null) {
        plan.then = null;
      }
      // Keep the lighter copy's head and skeleton only when the full copy can still take over.
      if (plan.then !== null && bridgeOptions.extras) {
        bridgeOptions.extras.keepSharedFiles = true;
      }

      return Promise.resolve();
    };
    this.adapterOptions = (_context, engine, featureCharacters) => {
      const physics: PhysicsService | null = walk ? engine.get('physics') : null;

      const characters = featureCharacters as CharacterBridge | undefined;
      loadedCharacters = characters;
      if (!characters) throw new Error('visit needs features.characters');
      // The white world, and a place shown as its panorama alone (no points to cast on): the contact
      // level alone, a soft pool under each foot and never a cast shape thrown to one side ("nothing
      // there"). A place drawn as points keeps the level the device picks.
      if (!placeSrc && !config.world) characters.shadows?.setQuality('contact');

      // The place, after the first character stands (the loading order's word); the panorama shows
      // while the splat downloads. While it loads the page says so (`stageLoading`): a headset view's
      // safety net does not count a loading place as a stall.
      let stage: Stage | null = null;
      let stageLoading = false;
      // The place is in, or there is none, or it failed: what the fuller copy waits for (src/turns.ts).
      let placeIn: Promise<unknown> = Promise.resolve();
      if (config.world) {
        const address = config.world;
        stageLoading = true;
        placeIn = (characters.loading?.placeTurn() ?? Promise.resolve())
          .then(() => worldStage(engine, address, lite))
          .then((s) => {
            stage = s;
            report.placeMs = Math.round(performance.now());
          })
          .catch((error: unknown) => this.onFailure(error))
          .finally(() => {
            stageLoading = false;
          });
      } else if (config.setting && (placeSrc || place.pano)) {
        const setting = config.setting;
        stageLoading = true;
        // The small picture is shown the moment it is in, before the character stands; the old one (15 MB) at the place's turn.
        void early.picture?.then((blob) =>
          blob === null ? undefined : showPanorama(engine, setting, Promise.resolve(blob)),
        );
        // The phone load: the panorama alone (`placeLoad`), never the place's lighter points.
        placeIn = (characters.loading?.placeTurn() ?? Promise.resolve())
          .then(() => {
            // Let the stage join the existing request if the small picture is still coming.
            if (early.picture && smallPicture(setting.pano)) {
              void showPanorama(engine, setting, early.picture);
            }
            return placeSrc
              ? standPlace(
                  engine,
                  { ...setting, splat: placeSrc },
                  physics,
                  boot.lighter
                    ? undefined
                    : (points) => lightFromPanorama(engine, setting, points, characters.shadows),
                )
              : panoramaStage(engine, setting, physics);
          })
          .then((s) => {
            stage = s;
            report.placeMs = Math.round(performance.now());
          })
          .catch((error: unknown) => this.onFailure(error))
          .finally(() => {
            stageLoading = false;
          });
      } else {
        // No place: the studio's own stage, as the person set it (the canvas colour or a single colour, the grid).
        stage = groundStage(engine, config.ground);
        if (physics) floorBody(physics);
      }
      // The soft contact shadow under her feet: on the studio's stage from the start; with a place, in a phone's room view
      // (the headset part shows it when she is placed on the real floor). It follows her feet each frame.
      const shadow = contactShadow(engine);
      shadow.setVisible(!placeSrc && !config.world);
      // The strongest face weight the voice last sent (the lip-sync, measured for tests).
      let facePeak = 0;
      const setExpression = characters.setExpression.bind(characters);
      characters.setExpression = (entity, space, weights) => {
        facePeak = 0;
        for (let i = 0; i < weights.length; i++)
          facePeak = Math.max(facePeak, Math.abs(weights[i]));
        setExpression(entity, space, weights);
        drawnFace?.express(space, weights);
      };
      const talk = startTalk(engine, characters, ui, config, drawnFace);
      fallbackTalk = talk;
      // The game's HUD model is words for this page, not an overlay: keep it and read it each
      // frame. (`hud: false` would drop it: the adapter then has no model at all.)
      type VisitHud = { near?: number; walking?: number; orbit?: Orbit; handOrbit?: Orbit };
      let hudModel: VisitHud | null = null;
      const hud: HudRenderer = {
        element: document.createElement('div'),
        get model() {
          return hudModel as HudRenderer['model'];
        },
        set(json) {
          if (json !== undefined) hudModel = JSON.parse(json) as VisitHud;
          return false;
        },
        clear: () => (hudModel = null),
        dispose: () => undefined,
      };
      // The headset part, once the talk exists (its room-view walk rule speaks to the game through the talk's status
      // lines and reads the game's HUD).
      visitXr?.bind({
        engine,
        characters,
        stageLoading: () => stageLoading,
        whiteWorld: !config.setting && !config.world,
        shadow,
        report: report as unknown as Record<string, unknown>,
        tell: (text) => talk.tell(text),
        walking: () => hudModel?.walking === 1,
      });
      this.bind = ({ adapter }: GameHostContext) => {
        talk.bind((event) => adapter.events.push(event));
        this.afterAttach = () => {
          // What the game needs to know before anything else.
          talk.tell(
            `setup:${config.mode},${config.view},${config.setting || config.world ? 1 : 0}`,
          );
          // What the owner lets visitors do with the camera (the Publish sheet).
          talk.tell(`camera:${config.camera.move ? 1 : 0},${config.camera.free ? 1 : 0}`);
          // The owner's lens for this screen: a phone's (the studio's own rule for one, 760 px and under) or a
          // computer's (src/camera.ts); said again when the window's shape changes.
          // (the address's own first: a preview in the studio's Embed window, which may change it after: look.ts)
          let lensNow = readLensWords(new URL(location.href).searchParams.get('lens')) ?? config.lens;
          const lensLine = (): void => {
            const l = lensNow;
            if (l) talk.tell(`lens:${(innerWidth <= 760 ? l.phone : l.fov).toFixed(2)}`);
          };
          lensLine();
          // The figure's own soles and top of the hair, and the owner's saved view (src/camera.ts).
          const { figure } = config;
          // the owner's view: the address's own (a code pasted with the view kept in the studio's Embed: look.ts), else
          // the lookup's
          const pose = readPose(new URL(location.href).searchParams.get('pose')) ?? config.pose;
          if (figure) talk.tell(`figure:${figure.bottom.toFixed(3)},${figure.top.toFixed(3)}`);
          if (pose)
            talk.tell(
              `pose:${[pose.yaw, pose.elev, pose.radius, pose.fov, ...pose.target].join(',')}`,
            );
          // the owner's look for a page on another site (the studio's Embed templates), and its preview's changes
          const asked = new URL(location.href).searchParams;
          watchLook({
            name: config.name,
            look: lookOf((k) => asked.get(k) ?? undefined),
            tell: (text) => talk.tell(text),
            setup: (view) =>
              `setup:${config.mode},${view},${config.setting || config.world ? 1 : 0}`,
            askOrbit: (hand) => talk.tell(hand ? 'orbit?:hand' : 'orbit?'),
            orbit: (hand) => (hand ? hudModel?.handOrbit : hudModel?.orbit) ?? null,
            setLens: (l) => {
              lensNow = l;
              lensLine();
            },
          });
          if (config.greeting) talk.tell(`greeting:${config.greeting}`);
          // The screen's shape, so the game frames the character in it. Nothing on this page covers the picture in a way
          // the framing allows for: the dock is see-through and the badge is a small pill (the framing of the look
          // "Nothing but her").
          const aspect = (): void => {
            const h = Math.max(1, innerHeight);
            talk.tell(`aspect:${(innerWidth / h).toFixed(3)},0.000,0.040`);
            lensLine();
          };
          aspect();
          window.addEventListener('resize', aspect);
          report.tell = (text) => talk.tell(text);
          // The page's talk for a test rig: a press, a typed line, the lines said, the line under the button.
          report.talk = {
            press: () => ui.pressTalk(),
            ask: (text) => ui.ask(text),
            lines: () => ui.lines(),
            state: () => ui.state(),
            active: () => ui.active,
            listening: () => ui.micActive,
            micStates: () => ui.micStates(),
            forceLook: (look) => ui.forceLook(look),
            measure: () => talk.measure(),
          };
          report.where = () => ({
            camera: engine.camera.position.toArray(),
            hud: hudModel,
            face: facePeak,
          });
          report.weights = () => {
            const out: Record<string, number> = {};
            const weights = characters.entryOf(CHARACTER)?.animator?.bodyWeights;
            if (weights) for (const [name, weight] of weights) out[name] = weight;
            return out;
          };
          report.joint = (name) => {
            const sample = characters.jointOf(CHARACTER, name);
            if (sample === null) return null;
            return {
              position: sample.position.toArray(),
              quaternion: sample.quaternion.toArray(),
              name: sample.name,
            };
          };
          report.mouthInside = () => {
            const runtime = characters.entryOf(CHARACTER)?.runtime as
              { mouth?: unknown } | null | undefined;
            return runtime ? runtime.mouth !== null && runtime.mouth !== undefined : null;
          };
          report.clock = () => {
            const time = engine.ctx.time;
            return {
              now: time.now,
              elapsed: time.elapsed,
              fixedDt: time.fixedDt,
              renderFrame: time.renderFrame,
              timeScale: time.timeScale,
              wall: performance.now(),
            };
          };
          report.drawnFace = () => drawnFace?.showing ?? null;
          report.shadows = () => characters.shadows?.info ?? null;
          report.motion = () => {
            const entry = characters.entryOf(CHARACTER) as
              | {
                  clips?: readonly string[];
                  motionTables?: Map<string, unknown>;
                  motionSetWanted?: string;
                  motionOwnUrl?: string;
                  motionOwnSrc?: string;
                }
              | null
              | undefined;
            if (!entry) return null;
            return {
              clips: entry.clips ?? [],
              motionSets: entry.motionTables ? [...entry.motionTables.keys()] : [],
              motionSetWanted: entry.motionSetWanted ?? null,
              ownSet: entry.motionOwnUrl ?? entry.motionOwnSrc ?? null,
              // The bridge options this page states (none: the movement layer's defaults).
              options:
                (bridgeOptions as { motion?: unknown }).motion ?? 'defaults (the page states none)',
            };
          };
          report.playClip = (name) => {
            const entry = characters.entryOf(CHARACTER);
            if (!entry?.clips.includes(name) || !entry.animator) return false;
            entry.animator.gesture.play(name);
            return true;
          };
          report.prop = (joint) => {
            // A 40 cm bar, 3 cm across, along the joint's own y, mint like the badge.
            const bar = new Mesh(
              new BoxGeometry(0.03, 0.4, 0.03),
              new MeshBasicMaterial({ color: 0x74ecc6 }),
            );
            bar.name = 'prop';
            return characters.attach(CHARACTER, joint, bar, { position: [0, 0.2, 0] }) !== null;
          };

          taps.bind({
            input: engine.get('input'),
            stage: () => stage,
            camera: engine.camera,
            goto: (x, z) => talk.tell(`goto:${x.toFixed(2)},${z.toFixed(2)}`),
            // a move of the view (controls.ts): the aim follows the finger (game.ts orbit)
            pan: (sx, sy) => talk.tell(`pan:${sx.toFixed(4)},${sy.toFixed(4)}`),
          });

          let near: unknown = null;
          let roomSent = false;
          const headAt = new Vector3();
          const offFrame = engine.events.on('engine:frame', ({ frame }) => {
            talk.update();
            drawnFace?.update(performance.now() / 1000);
            ui.frame();
            report.firstFrameMs ??= Math.round(performance.now());
            // The contact shadow under her feet, wherever she stands this frame.
            if (shadow.visible) {
              const root = characters.jointOf(CHARACTER, 'root');
              if (root !== null) shadow.follow(root.position.x, root.position.z);
            }
            // The place's walls, once it is in: the game keeps the camera (and walkers) inside them.
            const room = stage?.room;
            if (room && !roomSent) {
              roomSent = true;
              talk.tell(`room:${room.map((n) => n.toFixed(2)).join(',')}`);
            }
            if (hudModel && hudModel.near !== near) {
              near = hudModel.near;
              ui.near(hudModel.near === 1);
            }
            if (ready || frame < 3) return;
            const entry = characters.entryOf(CHARACTER);
            if (!entry?.ready) return;
            ready = true;
            void drawnFace?.hang(characters, CHARACTER);
            // A computer that drew the lighter copy: the engine loads the full one behind it and swaps it in
            // between two frames (same skeleton, same pose); if it cannot, the lighter one stays.
            // The head joint by name, through the bridge (`Head` on the studio's skeleton, `c_head` on a
            // version 1 rig): its height frames the views.
            const head = characters.jointOf(CHARACTER, 'head');
            if (head) headAt.copy(head.position);
            talk.tell(`clips:${entry.clips.join(',')}`);
            report.head = headAt.y > 0.3 ? headAt.y : 1.6;
            talk.tell(`ready:${report.head.toFixed(3)}`);
            aspect();
            window.__visitWait?.progress(1);
            ui.characterReady();
            report.readyMs = Math.round(performance.now());
            waiting.letGo();
            // the page that frames this one is told the character stands (the studio's card player: src/shown.ts)
            sayShown();
            // A computer's fuller copy: after the place is in, and in a quiet moment (no talk going on).
            const full = plan.then;
            if (full !== null) {
              void fullTurn({ placeIn, talking: () => ui.active })
                .then(() => characters.upgrade?.(CHARACTER, full))
                .then(() => {
                  report.upgradeMs ??= Math.round(performance.now());
                })
                .catch((error: unknown) => {
                  report.upgradeError ??= `the full copy did not take over (${String(error)})`;
                });
            }
          });

          window.addEventListener(
            'pagehide',
            () => {
              offFrame();
              talk.dispose();
              drawnFace?.dispose();
              ui.dispose();
              void engine.dispose();
            },
            { once: true },
          );
        };
      };
      return {
        characters,
        placeholders: 'never',
        hud,
        conversation: (command) => talk.command(command),
      };
    };
    this.readiness = (_context, frame) => (ready && frame >= 3 ? {} : null);
  }

  private prepareThing(
    config: VisitConfig & { thing: VisitThing },
    canvas: HTMLCanvasElement,
  ): void {
    const thing = config.thing;
    document.documentElement.classList.add('visit-thing');
    const name = document.getElementById('name');
    if (name) name.textContent = config.name;
    document.title = `${config.name} · Made with Gameable`;
    const coarse = matchMedia('(pointer: coarse)').matches;
    // The engine's badge and the favicon, as on a character's page, with the lookup's credit.
    mountBadge(coarse, config.badge);
    const hint = document.getElementById('hint');
    if (hint) hint.textContent = 'Drag to look around.';
    // no conversation: a thing does not talk
    document.getElementById('conversation')?.setAttribute('hidden', '');
    // The wait (src/wait/): its cloud stands until the thing is shown.
    const waiting = createPageWait(window.__visitWait ?? null, null);
    // A phone shows the place as its panorama alone, as a character's page does (`placeLoad`).
    const lite = wantsLite(config.lite, {
      coarse,
      shortSide: Math.min(innerWidth, innerHeight),
      memoryGb: (navigator as { deviceMemory?: number }).deviceMemory ?? 8,
    });
    const shown = placeLoad(config.setting, lite);
    const place = config.setting && shown.splat ? { ...config.setting, splat: shown.splat } : null;
    const panorama = config.setting && !shown.splat && shown.pano ? config.setting : null;
    const report: ThingReport = { thing: thing.splat, place: place?.splat ?? null };
    (window as unknown as { __VISIT__?: ThingReport }).__VISIT__ = report;

    const manifest = parseManifest({
      version: 1,
      assets: [
        { id: 'thing', type: 'splat', src: thing.splat, tags: ['thing'] },
        ...(place ? [{ id: 'place', type: 'splat' as const, src: place.splat }] : []),
      ],
    });

    let controls: OrbitControls | null = null;
    const view: EngineModule = {
      id: 'thing-view',
      order: 300,
      async init(ctx: EngineContext) {
        await ctx.assets.load('thing');
        const object = ctx
          .get('splat')
          .add('thing', { renderOrder: SPLAT_RENDER_ORDER, colorSpace: thing.colorSpace });
        object.position.set(0, 0, 0);
        object.updateMatrixWorld(true);
        report.splats = ctx.get('splat').loaded.get('thing')?.count ?? 0;
        const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
        const f = thingFraming(thing, ctx.camera.fov, aspect);
        const target = new Vector3(...f.target);
        ctx.camera.position.set(
          target.x + f.distance * Math.sin(0.6),
          target.y + f.lift,
          target.z + f.distance * Math.cos(0.6),
        );
        ctx.camera.near = Math.max(0.01, f.distance / 400);
        ctx.camera.far = Math.max(100, f.distance * 40);
        ctx.camera.updateProjectionMatrix();
        controls = new OrbitControls(ctx.camera, ctx.renderer.domElement);
        controls.target.copy(target);
        controls.enableDamping = true;
        controls.autoRotate = true;
        controls.autoRotateSpeed = 0.6;
        controls.maxPolarAngle = Math.PI * 0.49;
        controls.minDistance = f.distance * 0.25;
        controls.maxDistance = f.distance * 4;
        // The owner may keep the camera still (the Publish sheet): it then only turns on its own.
        controls.enabled = config.camera.move;
        const orbit = controls;
        orbit.addEventListener('start', () => (orbit.autoRotate = false));
        report.readyMs = Math.round(performance.now());
        waiting.letGo();
      },
      update() {
        controls?.update();
      },
      endFrame: shownAfterFirstFrame(),
      dispose() {
        controls?.dispose();
      },
    };

    this.manifestOptions = () => manifest;
    this.inputOptions = () => ({ target: canvas, touch: false });
    this.engineOptions = () => ({ renderer: { backend: 'auto', antialias: false } });
    this.pageModules = () => [splat(), view];
    this.adapterOptions = () => ({ hud: false, placeholders: 'never' });
    this.setupScene = async (_context, engine) => {
      if (place) await placeStage(engine, place, null);
      else if (panorama) panoramaStage(engine, panorama, null);
      else whiteWorld(engine);
    };
    this.readiness = (_context, frame) => (frame >= 3 && report.readyMs !== undefined ? {} : null);
  }
}

/**
 * One lazy lookup shared by page selection and preparation.
 * @returns The exporter inputs and any recoverable input error.
 * @example
 * import { visitInputs } from './instance';
 * const { config } = await visitInputs();
 * console.log(config.name);
 */
let inputs: ReturnType<typeof loadVisit> | undefined;
export function visitInputs(): ReturnType<typeof loadVisit> {
  return (inputs ??= loadVisit());
}
