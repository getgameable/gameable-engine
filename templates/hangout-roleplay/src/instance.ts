import { createTownPage } from './townPage';
import { castAssets } from './castAssets';
import { parseManifest } from 'gameable/assets';
import { audio } from 'gameable/audio';
import type { EngineContext, EngineModule } from 'gameable/core';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { thingFraming } from './thingFraming';
import { GameInstance, type GameBootContext, type GameHostContext } from 'gameable/game-host';
import type { PhysicsService } from 'gameable/physics';
import { splat, SPLAT_RENDER_ORDER } from 'gameable/splat';
import type { HudRenderer } from 'gameable/host';
import type { CharacterBridge } from 'gameable/host/characters';
import { clientFeatures, type ClientFeatureOverrides } from 'gameable/host/features';
import sampleUrl from 'gameable/assets/aosrig_v0.glb?url';
import { world } from 'gameable/world';
import { detectXrSupport, offerXrButton, sessionStorageOrNull, xrBoot } from 'gameable/xr/support';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';
import { BoxGeometry, Mesh, MeshBasicMaterial, Vector3 } from 'three/webgpu';
import { tapControls } from './controls';
import {
  contactShadow,
  floorBody,
  groundStage,
  placeStage,
  worldStage,
  whiteWorld,
  type Stage,
} from './stage';
import { CHARACTER, createTalk, type TalkMeasure } from './talk';
import { createUi, mountBadge } from './ui';
import { showGround } from './ground';
import { askEarly } from './early';
import { loadPlan, loadVisit, wantsLite, type VisitConfig, type VisitThing } from './visit';
import type { VisitXr } from './xr';

/** What a test or a measurement reads. */
interface VisitReport {
  mode: string;
  view: string;
  lite: boolean;
  package: string;
  place: string | null;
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
  /** The place's splat as loaded (its lighter one on a phone), or null in the white world. */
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
  override async prepare(_context: GameBootContext): Promise<void> {
    const loadedVisit = await visitInputs();
    const config = { ...loadedVisit.config, mode: 'hangout' as const };
    const { error } = loadedVisit;
    const canvas = _context.canvas;
    if (!config.setting && !config.world && config.ground) showGround(config.ground);
    if (config.thing) {
      this.prepareThing({ ...config, thing: config.thing }, canvas);
      return;
    }
    let loadedCharacters: CharacterBridge | undefined;
    let fallbackTalk: ReturnType<typeof createTalk> | undefined;
    // The package drawn first and its points, asked for now, beside the engine's boot (src/early.ts): the studio's
    // stage asks for its character's points as soon as it knows the character, and so does this page.
    const drawnFirst = config.thing ? null : (config.level ?? config.character);
    const early = askEarly(
      drawnFirst,
      location.href,
      drawnFirst ? (config.firstPoints[drawnFirst]?.src ?? null) : null,
    );

    const touch = matchMedia('(pointer: coarse)').matches;
    // Pick the lighter load on devices without WebGPU. The renderer owns adapter selection
    // and its actual capabilities below decide whether the full copy may take over.
    const gpuAvailable = navigator.gpu !== undefined;
    // The one gate every page shares (`xrBoot`): the page boots exactly as before unless the device is a headset, a
    // person pressed the button (the page reloaded into the lighter path: the WebGL backend, the renderer's own
    // clock, the headset part `src/xr.ts`), or a test page asked (`?xrtest=1`). What the browser could do decides
    // only whether the one button is shown.
    const xrSupport = await detectXrSupport();
    const boot = xrBoot(xrSupport, { search: location.search, storage: sessionStorageOrNull() });
    // The gate's own road (the lighter path is WebGL on a headset or after the room button's press).
    const gateBackend = boot.backend('auto');
    const lite = wantsLite(config.lite, {
      coarse: touch,
      shortSide: Math.min(innerWidth, innerHeight),
      memoryGb: (navigator as { deviceMemory?: number }).deviceMemory ?? 8,
      webgpu: gpuAvailable && gateBackend !== 'webgl',
    });
    // A phone draws on WebGL, the road the room view's reload has always taken (on an iPhone, on the published link,
    // the WebGPU road loaded the files and drew nothing for a minute or more, every open; after the room button's
    // reload onto WebGL she was there at once). A computer keeps WebGPU.
    const backend = lite ? 'webgl' : gateBackend;
    let plan = loadPlan(config, lite);
    const placeSrc = config.setting ? (lite && config.setting.lite) || config.setting.splat : null;
    const walk = config.mode === 'hangout';
    // The page's words, and the engine's badge dressed with the credit the publish lookup gives
    // (its words, its link, or hidden); a lookup without one keeps the badge as it is.
    const ui = createUi(config.name, config.mode, touch, config.badge);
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
        {
          id: 'commons.block',
          type: 'gltf',
          src: new URL('../public/commons-block.gltf', import.meta.url).href,
        },
        ...castAssets(pkg, plan.then, sampleUrl),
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
    const modules = [
      splat(),
      audio(),
      // A made world instead of a bare place: the engine's world module loads the package.
      ...(config.world ? [world()] : []),
    ];

    // The engine's loading order: the light copy, then the full one behind it (a computer), the
    // place after the first; the bytes as they come, for the bar and the report. The bar counts the
    // character packages only: the place streams in behind the character.
    let still = false;
    const loading = {
      fullCopies: plan.then !== null,
      // The studio's order, so the link loads at the studio's speed: the points drawn
      // the moment they are in, the posed character in their place once its head, bindings and clips are built.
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
        // The loading line goes when the character is on screen: still at first, posed when the rest is in.
        if (!still && progress.characters.some((c) => c.stillAt > 0)) {
          still = true;
          report.stillMs ??= Math.round(performance.now());
          ui.progress(1);
        }
        if (progress.total > 0 && !ready && !still)
          ui.progress(Math.min(0.99, progress.loaded / progress.total));
        const full = plan.then ? progress.characters.find((c) => c.copy === 'full') : undefined;
        if (full?.state === 'ready') report.upgradeMs ??= Math.round(full.readyAt);
        else if (full?.state === 'failed')
          report.upgradeError ??= 'the full copy did not take over';
      },
    };
    // The character bridge's options: the page's overrides on the `characters` feature the game
    // declares. The feature reads them when it binds, after the engine has booted, so what changes
    // below before `bindFeatures` still counts.
    const pageBridgeOptions: NonNullable<ClientFeatureOverrides['characters']> = {
      // A phone loads the character alone: no pose corrections with the full package. The lighter copy
      // (the level package) keeps its own shoulder fix: its buffers are a third of the full package's and
      // the correction adds under 1 MB. The mouth interior and the frozen mouth stay off.
      // A computer draws the lighter copy first; the loading order keeps its head and skeleton for the full one.
      extras: {
        mouth: false,
        corrective: !lite || (config.level !== null && pkg === config.level),
        mouthMesh: 'off',
      },
      // No body options of the page's own: the movement layer's defaults, as the studio's own walk runs them (the
      // studio passes none: the page plays what the studio set up and nothing of its own).
      // The person's Life setting from the lookup: the engine's life layer (the breath, the glances, how she looks at
      // the person) runs on it, as the studio's stage does; absent, the package's own or the defaults.
      ...(config.life ? { lifeSetting: config.life } : {}),
      loading,
      // The character's files through the early asks (src/early.ts): an address asked early is answered from there.
      fetch: early.fetch,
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
      },
      // The game's `character.say` (the greeting): a line in the chat.
      speech: { say: (_entity, text) => ui.say(text), stop: () => undefined },
    };
    // With the headset part: the runtime sized for the levels the device shows, the load failures logged.
    const bridgeOptions = visitXr ? visitXr.bridgeOptions(pageBridgeOptions) : pageBridgeOptions;

    // These closures retain this page's UI and measurements; runHost invokes them after prepare.
    this.engineOptions = () => ({
      renderer: { backend, antialias: false },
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
        bridgeOptions.loading = { ...loading, fullCopies: false };
      }

      return Promise.resolve();
    };
    this.adapterOptions = (_context, engine, featureCharacters) => {
      const physics: PhysicsService | null = walk ? engine.get('physics') : null;

      const characters = featureCharacters as CharacterBridge | undefined;
      loadedCharacters = characters;
      if (!characters) throw new Error('visit needs features.characters');
      // The white world (no place): the contact level alone, a soft pool under each foot and never a
      // cast shape thrown to one side ("nothing there"). A place keeps the level the device picks.
      if (!config.setting && !config.world) characters.shadows?.setQuality('contact');

      // The place, after the first character stands (the loading order's word); the panorama shows
      // while the splat downloads. While it loads the page says so (`stageLoading`): a headset view's
      // safety net does not count a loading place as a stall.
      let stage: Stage | null = null;
      let stageLoading = false;
      if (config.world) {
        const address = config.world;
        stageLoading = true;
        void (characters.loading?.placeTurn() ?? Promise.resolve())
          .then(() => worldStage(engine, address, lite))
          .then((s) => {
            stage = s;
            report.placeMs = Math.round(performance.now());
          })
          .catch((error: unknown) => this.onFailure(error))
          .finally(() => {
            stageLoading = false;
          });
      } else if (config.setting) {
        const setting = config.setting;
        stageLoading = true;
        void (characters.loading?.placeTurn() ?? Promise.resolve())
          .then(() => placeStage(engine, { ...setting, splat: placeSrc ?? setting.splat }, physics))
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
      };
      const talk = createTalk(engine, characters, ui, config);
      fallbackTalk = talk;
      // The game's HUD model is words for this page, not an overlay: keep it and read it each
      // frame. (`hud: false` would drop it: the adapter then has no model at all.)
      const townPage = createTownPage((text) => talk.tell(text));
      let hudModel: { near?: number; walking?: number } | null = null;
      const hud: HudRenderer = {
        element: document.createElement('div'),
        get model() {
          return hudModel as HudRenderer['model'];
        },
        set(json) {
          if (json !== undefined) {
            hudModel = JSON.parse(json) as { near?: number; walking?: number };
            townPage.render(json);
          }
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
          townPage.restore();
          // What the game needs to know before anything else.
          talk.tell(
            `setup:${config.mode},${config.view},${config.setting || config.world ? 1 : 0}`,
          );
          if (config.greeting) talk.tell(`greeting:${config.greeting}`);
          // The screen's shape, so the game frames the character in it. Nothing on this page covers the picture in a way
          // the framing allows for: the dock is see-through and the badge is a small pill (the framing of the look
          // "Nothing but her").
          const aspect = (): void => {
            const h = Math.max(1, innerHeight);
            talk.tell(`aspect:${(innerWidth / h).toFixed(3)},0.000,0.040`);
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
          });

          let near: unknown = null;
          let roomSent = false;
          const headAt = new Vector3();
          const offFrame = engine.events.on('engine:frame', ({ frame }) => {
            talk.update();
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
            ui.progress(1);
            ui.characterReady();
            report.readyMs = Math.round(performance.now());
          });

          window.addEventListener(
            'pagehide',
            () => {
              offFrame();
              townPage.dispose();
              talk.dispose();
              ui.dispose();
              void engine.dispose();
            },
            { once: true },
          );
        };
      };
      return {
        characters,
        placeholders: 'bodies',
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
    const loading = document.getElementById('loading');
    // A phone takes the place's lighter splat, as a character's page does.
    const lite = wantsLite(config.lite, {
      coarse,
      shortSide: Math.min(innerWidth, innerHeight),
      memoryGb: (navigator as { deviceMemory?: number }).deviceMemory ?? 8,
    });
    const place = config.setting
      ? { ...config.setting, splat: (lite && config.setting.lite) || config.setting.splat }
      : null;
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
        const orbit = controls;
        orbit.addEventListener('start', () => (orbit.autoRotate = false));
        report.readyMs = Math.round(performance.now());
        loading?.setAttribute('hidden', '');
      },
      update() {
        controls?.update();
      },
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
