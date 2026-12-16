import { GameInstance, type GameBootContext, type GameHostContext } from 'gameable/game-host';
import type { AssetManifest } from 'gameable/assets';
import { audio } from 'gameable/audio';
import type { Engine } from 'gameable/core';
import type { PhysicsService } from 'gameable/physics';
import { splat } from 'gameable/splat';
import type { LeverId, XrView } from 'gameable/xr';
import { createVfx, type VfxOptions } from 'gameable/vfx';
import { startGame, type EngineAdapterHandle, type HudRenderer } from 'gameable/host';
import {
  createCharacterBridge,
  framingFor,
  playCameraFor,
  type CharacterBridge,
  type CharacterBridgeEntry,
} from 'gameable/host/characters';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';
import { buildManifest } from './hostAssets';
import { advanceArrival, arrive, type Arrival } from './arrival';
import cast from './cast.json';
import type { ActionHud } from './hud';
import { createLoadingScreen } from './loading';
import levelDocument from './level.json';
import { buildRoom, type Room } from './room';
import { createUi } from './ui';
import { WEAPON_JOINT, WEAPON_OFFSET, weaponObject, type WeaponKind } from './weapons';
import type { ActionXr } from './xr';
/** The page itself, on the conversation channel the game reads status lines from. */
const PAGE = 0;
/** Highest entity id the page scans for characters. */
const MAX_ENTITY = 64;
const selectorEntry = levelDocument.actors.find((actor) => actor.name === 'selector');
/** The same spacing the level's selector uses. */
const HERO_SPACING = Number(selectorEntry?.props?.spacing ?? 1.25);
/** The row is framed whole when that costs at most this much more distance than one hero's body framing. */
const ROW_FITS_UP_TO = 1.3;

/** What a test or a measurement reads. */
export interface ActionReport {
  phase: string;
  focus: number;
  heroes: { id: string; entity: number; package: boolean; drawn: boolean; measures: unknown }[];
  bytes: number;
  total: number;
  firstHeroMs?: number;
  readyMs?: number;
  camera: () => number[];
  hud: () => ActionHud | null;
  tell: (line: string) => void;
  tick: (n: number) => Promise<void>;
  press: (code: string) => void;
  /** Headsets and the phone's room: the test rig's hooks. */
  xr?: {
    presenting: () => {
      mode: string | null;
      view: string;
      eyes: number;
      fps: number;
      points: number;
      tunnelOpen: number;
    };
    enter: (mode: 'vr' | 'ar', view?: XrView) => Promise<void>;
    exit: () => Promise<void>;
    place: () => boolean;
    panel: () => { id: string; label: string; position: [number, number, number] }[];
    panelAngles: () => {
      id: string;
      label: string;
      below: number;
      side: number;
      left: number;
      right: number;
    }[];
    levers: () => Record<string, string>;
    setLever: (id: LeverId, setting: string) => Promise<boolean>;
    turnMode: () => 'smooth' | 'steps';
    runSpeedTest: () => Promise<unknown>;
    leftByItself: () => string | null;
    togglePanel: () => void;
    panelOpen: () => boolean;
    head: () => [number, number, number];
    rigYaw: () => number;
  };
  release: (code: string) => void;
  /** Paint an entity's character (a measurement of the host's tint); true when something was repainted. */
  paint?: (entity: number) => boolean;
  error?: string;
}

declare global {
  interface Window {
    __ACTION__?: ActionReport;
    __AOS_XR__?: ActionReport['xr'];
    __AOS_ERROR__?: string;
  }
}

/** Character selection, room and presentation choices; the engine owns the page runtime. */
export class ActionInstance extends GameInstance {
  manifest!: AssetManifest;
  private touch = false;
  private lite = false;
  private packaged: boolean[] = [];
  private loading!: ReturnType<typeof createLoadingScreen>;
  private headsetView: ActionXr | null = null;
  private characters: CharacterBridge | null = null;
  private report: ActionReport | null = null;
  private attachPage: (context: GameHostContext) => void = () => {};
  override async prepare({ query }: GameBootContext): Promise<void> {
    this.touch = matchMedia('(pointer: coarse)').matches;
    this.lite =
      query.get('lite') === '1' ||
      (query.get('lite') !== '0' && this.touch && Math.min(innerWidth, innerHeight) < 900);
    this.loading = createLoadingScreen(
      cast.title,
      cast.subtitle,
      cast.heroes.map((h) => h.name),
      null,
    );
    const { manifest, packaged } = await buildManifest(this.lite);
    this.manifest = manifest;
    this.packaged = packaged;
  }
  override manifestOptions(): AssetManifest {
    return this.manifest;
  }
  override engineOptions() {
    return { renderer: { antialias: false } };
  }
  override async headset(
    context: GameBootContext,
    { support, boot }: Parameters<GameInstance['headset']>[1],
  ) {
    const headset = (await import('./xr')).createActionXr({
      support,
      boot,
      query: context.query,
      phase: () => this.report?.phase ?? 'select',
      characters: () => this.characters,
    });
    this.headsetView = headset;
    return { modules: headset.modules, bind() {} };
  }
  override inputOptions({ canvas }: GameBootContext) {
    return {
      target: canvas,
      pointerLock: false,
      touch: { sticks: 'left' as const },
      overlay: this.touch,
    };
  }
  override pointerLockOnStart(): boolean {
    return false;
  }
  override onStart(): void {}
  override physicsOptions() {
    return { gravity: [0, -9.81, 0] as const, wasmUrl: joltWasmUrl };
  }
  override pageModules() {
    return [audio(), splat()];
  }
  override setupScene(): Promise<void> {
    return Promise.resolve();
  }
  override features() {
    return {
      vfx: (declared: Readonly<Record<string, unknown>>) =>
        Promise.resolve({
          name: 'vfx',
          modules: [],
          bind: (engine: Engine) => {
            const vfx = createVfx(engine, {
              post: (declared as { post?: VfxOptions['post'] }).post,
            });
            engine.events.on('engine:frame', ({ dtReal }) => vfx.update(dtReal));
            return Promise.resolve(vfx);
          },
        }),
    };
  }
  override adapterOptions(context: GameBootContext, engine: Engine) {
    const { canvas } = context;
    const { touch, lite, packaged, loading, headsetView: headset } = this;
    const webgpu = engine.ctx.caps.webgpu;
    const physics: PhysicsService = engine.get('physics');
    engine.renderer.shadowMap.enabled = true;
    const report: ActionReport = {
      phase: 'select',
      focus: 0,
      heroes: cast.heroes.map((h, i) => ({
        id: h.id,
        entity: 0,
        package: packaged[i] ?? false,
        drawn: false,
        measures: null,
      })),
      bytes: 0,
      total: 0,
      camera: () => engine.camera.position.toArray(),
      hud: () => hudModel,
      tell: (line) => tell(line),
      tick: (n) =>
        new Promise((done) => {
          const { time, config } = engine.ctx;
          const target = time.elapsed + Math.max(1, n) * config.fixedDt - config.fixedDt * 0.001;
          const deadline = performance.now() + 30_000;
          const step = (): void => {
            if (time.elapsed >= target || performance.now() > deadline) done();
            else requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        }),
      press: (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true })),
      release: (code) => window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true })),
    };
    window.__ACTION__ = report;
    if (headset !== null) {
      report.xr = headset.bind(engine);
      // The same hooks under one name on every template, for the emulator rig (tools/xr-emu).
      window.__AOS_XR__ = report.xr;
    }
    report.paint = (entity) =>
      characters.setMaterialParam?.(entity, 'color', {
        tag: 'color',
        val: { r: 0.22, g: 0.2, b: 0.21, a: 1 },
      }) ?? false;

    // The character bridge with the core's defaults: the own idle and the life on, loading by
    // order (the hero in focus first, its light copy before its full one), the drawing built
    // before the first sight, the points' hook kept for the arrival.
    const characters: CharacterBridge = createCharacterBridge({
      engine,
      renderer: engine.renderer,
      scene: engine.scene,
      extras: { mouth: false, corrective: !lite, mouthMesh: 'off', pointHooks: true },
      loading: {
        order: cast.heroes.map((h) => `char.hero.${h.id}`),
        fullCopies: !lite,
        onProgress: (p) => {
          report.bytes = p.loaded;
          report.total = p.total;
          loading.progress(p);
        },
      },
      shadows: 'auto',
      warn: (message) => console.info(`[action] ${message}`),
      onLoadFailed: ({ bundleId, message }) => {
        loading.fail(
          `${bundleId.replace('char.hero.', '')} could not be loaded (${message.slice(0, 80)}).`,
        );
      },
    });
    this.characters = characters;
    this.report = report;

    // The room, with its physics, before the first character stands.
    const room: Room = buildRoom(engine, physics);

    // The game's HUD model is this page's words: keep the latest and draw it each frame.
    let hudModel: ActionHud | null = null;
    const hud: HudRenderer = {
      element: document.createElement('div'),
      get model() {
        return hudModel as HudRenderer['model'];
      },
      set(json) {
        if (json !== undefined) hudModel = JSON.parse(json) as ActionHud;
        return false;
      },
      clear: () => (hudModel = null),
      dispose: () => undefined,
    };

    let adapter: EngineAdapterHandle;
    const tell = (line: string): void => {
      adapter.events.push({
        tag: 'conversation-event',
        val: { entity: PAGE, kind: 'status', text: line },
      });
    };

    this.attachPage = (context) => {
      adapter = context.adapter;
      const entries = new Map<
        number,
        { index: number; entry: CharacterBridgeEntry; arrival: Arrival | null; framed: boolean }
      >();
      const moments: Record<string, string> = {
        'gate-cleared': 'The risen fall. The bell tolls once beyond the doors.',
        'level-end': 'Through the broken doors: the nave waits.',
      };
      const ui = createUi(
        cast.heroes.map((h) => ({ name: h.name, line: h.line })),
        (line) => {
          if (line === 'choose') void startGame({ reason: 'player' });
          else tell(line);
        },
        moments,
      );
      ui.hint(touch);
      window.addEventListener('keydown', (event) => {
        if (report.phase === 'select' && (event.code === 'Enter' || event.code === 'Space'))
          void startGame({ reason: 'player' });
      });
      let pressX = 0;
      let pressY = 0;
      canvas.addEventListener('pointerdown', (event) => {
        pressX = event.clientX;
        pressY = event.clientY;
      });
      canvas.addEventListener('pointerup', (event) => {
        if (
          report.phase === 'select' &&
          Math.hypot(event.clientX - pressX, event.clientY - pressY) < 12
        )
          void startGame({ reason: 'player' });
      });

      tell(`setup:${String(cast.heroes.length)},${touch ? 1 : 0}`);
      // The body framing from a hero's own measures (the studio's 35 mm lens), in its own frame,
      // backed away so the whole row fits when the screen is wide enough for that (a desk, a
      // tablet sideways); on a narrow screen the hero in focus keeps its full size and the
      // others wait at the sides. Sent as the hero stands, and again when the screen changes.
      const sendFrame = (index: number, entry: CharacterBridgeEntry): void => {
        const m = entry.measures;
        if (!m) return;
        const aspect = innerWidth / Math.max(1, innerHeight);
        const f = framingFor('body', m, aspect);
        const rowHalf = (HERO_SPACING * (cast.heroes.length - 1)) / 2 + m.width / 2 + 0.3;
        const halfH = Math.atan(Math.tan((f.fovDeg / 2) * (Math.PI / 180)) * aspect);
        const needed = rowHalf / Math.tan(halfH);
        const reach = Math.hypot(f.eye[0], f.eye[2]);
        const scale = needed > reach && needed <= reach * ROW_FITS_UP_TO ? needed / reach : 1;
        const eye = [f.eye[0] * scale, f.eye[1], f.eye[2] * scale];
        tell(
          `frame:${String(index)},${eye.map((n) => n.toFixed(3)).join(',')},${f.target.map((n) => n.toFixed(3)).join(',')},${f.fovDeg.toFixed(2)}`,
        );
      };
      const aspect = (): void => {
        tell(`aspect:${(innerWidth / Math.max(1, innerHeight)).toFixed(3)}`);
        for (const [e, h] of entries) {
          const entry = characters.entryOf(e);
          if (entry?.ready) sendFrame(h.index, entry);
        }
      };
      aspect();
      window.addEventListener('resize', aspect);

      if (!webgpu) {
        ui.fail(
          'This browser cannot draw the heroes in 3D (it has no WebGPU). The sample characters stand in.',
        );
      }

      // Each hero as it stands: its framing from its own measures to the game, its arrival, its weapon.
      let playSent = false;
      let lastPhase = '';
      // Every character as it stands: a soldier takes its colour (sent once its model is there:
      // a colour sent at the spawn is lost on a model still loading).
      // An entity id is given back the moment its character despawns (a soldier takes a hero's);
      // the frame without an entry in between resets what the page knows of that id. A soldier's
      // colour is sent until the bridge says it repainted (its model arrives a little after
      // `ready`).
      const painted = new Set<number>();
      const findCharacters = (): void => {
        for (let e = 1; e <= MAX_ENTITY; e += 1) {
          const entry = characters.entryOf(e);
          if (entry === null) {
            painted.delete(e);
            entries.delete(e);
            continue;
          }
          if (entry.ready && entry.bundleId === 'char.soldier' && !painted.has(e)) {
            const done =
              characters.setMaterialParam?.(e, 'color', {
                tag: 'color',
                val: { r: 0.22, g: 0.2, b: 0.21, a: 1 },
              }) ?? true;
            if (done) painted.add(e);
          }
          if (entries.has(e) || !entry.bundleId.startsWith('char.hero.')) continue;
          const index = cast.heroes.findIndex((h) => `char.hero.${h.id}` === entry.bundleId);
          if (index < 0) continue;
          entries.set(e, { index, entry, arrival: null, framed: false });
          const hero = report.heroes[index];
          if (hero) hero.entity = e;
        }
      };

      const offFrame = engine.events.on('engine:frame', ({ dtReal }) => {
        ui.render(hudModel);
        findCharacters();
        const dt = Math.min(0.1, dtReal);
        for (const [e, h] of entries) {
          const entry = characters.entryOf(e);
          if (entry === null) continue;
          if (h.arrival !== null) advanceArrival(h.arrival, dt);
          if (h.framed || !entry.ready) continue;
          h.framed = true;
          const hero = report.heroes[h.index];
          if (hero) {
            hero.drawn = true;
            hero.measures = entry.measures;
          }
          report.firstHeroMs ??= Math.round(performance.now());
          sendFrame(h.index, entry);
          tell(`drawn:${String(h.index)}`);
          // The arrival: the hero forms out of its own points (an exported character only).
          if (entry.splat && entry.measures) {
            h.arrival = arrive(entry.splat, entry.measures.stature, entry.measures.width);
          }
          // The weapon, hung on the hand by the core.
          const kind = (cast.heroes[h.index]?.weapon ?? 'sword') as WeaponKind;
          characters.attach(e, WEAPON_JOINT, weaponObject(kind), WEAPON_OFFSET);
          if (h.index === (hudModel?.focus ?? 0)) {
            loading.done();
            report.readyMs ??= Math.round(performance.now());
          }
        }
        // The chosen hero: the play camera from its own measures, and its full copy first in the order.
        const phase = hudModel?.phase ?? 'select';
        if (phase !== lastPhase) {
          lastPhase = phase;
          report.phase = phase;
          // The headset or room view follows the phase: the heroes' row, then the room on the table.
          headset?.phaseChanged();
        }
        report.focus = hudModel?.focus ?? 0;
        if (phase === 'play' && !playSent) {
          const chosen = [...entries.values()].find((h) => h.index === report.focus);
          const m = chosen ? characters.entryOf(chosen.entry.entity)?.measures : null;
          if (m) {
            const p = playCameraFor(m);
            tell(
              `play:${p.up.toFixed(3)},${p.back.toFixed(3)},${p.pitchDeg.toFixed(2)},${p.fovDeg.toFixed(2)}`,
            );
            playSent = true;
          } else if (chosen) {
            playSent = true;
          }
          if (chosen) characters.loading?.setOrder([chosen.entry.bundleId]);
        }
      });

      window.addEventListener(
        'pagehide',
        () => {
          offFrame();
          room.dispose();
          ui.dispose();
          void engine.dispose();
        },
        { once: true },
      );
    };
    return { characters, placeholders: 'never' as const, hud };
  }
  override afterAttach(context: GameHostContext): void {
    this.attachPage(context);
  }
  override loopOptions(): undefined {
    return undefined;
  }
  override readiness(): { characters?: string } | null {
    return this.report?.readyMs !== undefined ? {} : null;
  }
  override onFailure(error: unknown): 'handled' {
    const message = error instanceof Error ? error.message : String(error);
    if (this.report) this.report.error = message;
    const status = document.getElementById('status');
    if (status) {
      status.textContent = message;
      status.hidden = false;
    }
    return super.onFailure(error);
  }
}
