import { GameInstance, type GameBootContext, type GameHostContext } from 'gameable/game-host';
import { audio } from 'gameable/audio';
import { isRenderEngine, type Engine } from 'gameable/core';
import { type PhysicsService } from 'gameable/physics';
import { splat } from 'gameable/splat';
import { createVfx, type VfxOptions } from 'gameable/vfx';
import { type HudRenderer, type EngineAdapterOptions } from 'gameable/host';
import { createCharacterBridge, type CharacterBridge } from 'gameable/host/characters';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';

import cast from './cast.json';
import type { ActionHud } from './hud';
import { createLoadingScreen } from './loading';
import { buildRoom, type Room } from './room';
import type { ActionXr } from './xr';
import { buildManifest } from './host-assets';
import { bindHostFrame } from './host-frame';
import type { ActionReport } from './host-report';
import './style.css';
import './rpg-style.css';

/** Cast, loading, room presentation and measurement hooks for the action RPG. */
export class ActionRpgInstance extends GameInstance {
  private touch = matchMedia('(pointer: coarse)').matches;
  private lite = false;
  private packaged: boolean[] = [];
  private manifest: Awaited<ReturnType<typeof buildManifest>>['manifest'] | undefined;
  private loading: ReturnType<typeof createLoadingScreen> | null = null;
  private characters: CharacterBridge | null = null;
  private room: Room | null = null;
  private headsetView: ActionXr | null = null;
  private report: ActionReport | null = null;
  private hudModel: () => ActionHud | null = () => null;
  private tell: (line: string) => void = () => {};
  override async prepare({ query }: GameBootContext): Promise<void> {
    this.lite =
      query.get('lite') === '1' ||
      (query.get('lite') !== '0' && this.touch && Math.min(innerWidth, innerHeight) < 900);
    this.loading = createLoadingScreen(
      cast.title,
      cast.subtitle,
      cast.heroes.map((h) => h.name),
      null,
    );
    const result = await buildManifest(this.lite);
    this.manifest = result.manifest;
    this.packaged = result.packaged;
  }
  override manifestOptions() {
    return this.manifest;
  }
  override async headset(
    _context: GameBootContext,
    inputs: Parameters<GameInstance['headset']>[1],
  ) {
    this.headsetView = (await import('./xr')).createActionXr({
      ...inputs,
      query: new URLSearchParams(location.search),
      phase: () => this.report?.phase ?? 'select',
      characters: () => this.characters,
    });
    return { modules: this.headsetView.modules, bind: () => {} };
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
  override engineOptions() {
    return { renderer: { antialias: false } };
  }
  override setupScene(): Promise<void> {
    return Promise.resolve();
  }
  override features(): ReturnType<GameInstance['features']> {
    return {
      vfx: (declared: unknown) =>
        Promise.resolve({
          name: 'vfx',
          modules: [],
          bind: (engine) => {
            if (!isRenderEngine(engine)) throw new Error('Action RPG effects need a renderer.');
            const vfx = createVfx(engine, {
              post: (declared as { post?: VfxOptions['post'] }).post,
            });
            engine.events.on('engine:frame', ({ dtReal }) => vfx.update(dtReal));
            return Promise.resolve(vfx);
          },
        }),
    };
  }
  override adapterOptions(_context: GameBootContext, engine: Engine): EngineAdapterOptions {
    const physics: PhysicsService = engine.get('physics');
    // The room's lit meshes cast and catch the moon's shadow (the characters' shadows are the bridge's own).
    engine.renderer.shadowMap.enabled = true;

    const report: ActionReport = {
      phase: 'select',
      focus: 0,
      heroes: cast.heroes.map((h, i) => ({
        id: h.id,
        entity: 0,
        package: this.packaged[i] ?? false,
        drawn: false,
        measures: null,
      })),
      bytes: 0,
      total: 0,
      camera: () => engine.camera.position.toArray(),
      hud: () => hudModel,
      tell: (line) => this.tell(line),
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
    this.report = report;
    if (this.headsetView !== null) {
      report.xr = this.headsetView.bind(engine);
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
      extras: { mouth: false, corrective: !this.lite, mouthMesh: 'off', pointHooks: true },
      loading: {
        order: cast.heroes.map((h) => `char.hero.${h.id}`),
        fullCopies: !this.lite,
        onProgress: (p) => {
          report.bytes = p.loaded;
          report.total = p.total;
          this.loading!.progress(p);
        },
      },
      shadows: 'auto',
      warn: (message) => console.info(`[action] ${message}`),
      onLoadFailed: ({ bundleId, message }) => {
        this.loading!.fail(
          `${bundleId.replace('char.hero.', '')} could not be loaded (${message.slice(0, 80)}).`,
        );
      },
    });
    this.characters = characters;

    // The room, with its physics, before the first character stands.
    this.room = buildRoom(engine, physics);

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
    this.hudModel = () => hudModel;
    return { characters, placeholders: 'never', hud };
  }
  override bind({ adapter }: GameHostContext): void {
    this.tell = (line) =>
      adapter.events.push({
        tag: 'conversation-event',
        val: { entity: 0, kind: 'status', text: line },
      });
  }
  override afterAttach({ engine, canvas }: GameHostContext): void {
    bindHostFrame({
      engine,
      canvas,
      characters: this.characters!,
      report: this.report!,
      headset: this.headsetView,
      room: this.room!,
      loading: this.loading!,
      touch: this.touch,
      webgpu: engine.ctx.caps.webgpu,
      hudModel: this.hudModel,
      tell: this.tell,
    });
  }
  override readiness(): { characters?: string } | null {
    return this.report?.readyMs === undefined ? null : {};
  }
  override onFailure(error: unknown): 'handled' {
    const message = error instanceof Error ? error.message : String(error);
    window.__AOS_ERROR__ = message;
    if (window.__ACTION__) window.__ACTION__.error = message;
    const status = document.getElementById('status');
    if (status) {
      status.textContent = message;
      status.hidden = false;
    }
    console.error(error);
    return super.onFailure(error);
  }
}
