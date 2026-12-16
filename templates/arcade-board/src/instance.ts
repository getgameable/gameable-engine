import { GameInstance, type GameBootContext, type GameHostContext } from 'gameable/game-host';
import type { Engine } from 'gameable/core';
import { audio } from 'gameable/audio';
import { splat } from 'gameable/splat';
import { createCharacterBridge, type CharacterBridge } from 'gameable/host/characters';
import { xr } from 'gameable/xr';
import { startGame, type HudRenderer, type EngineAdapterOptions } from 'gameable/host';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';
import cast from './cast.json';
import { createLoadingScreen } from './loading';
import type { ArcadeHud } from './hud';
import { buildBoard } from './room';
import { createUi } from './ui';
import { readHigh, writeHigh } from './save';

/** Board presentation, loading and record storage; the engine owns boot. */
export class ArcadeInstance extends GameInstance {
  /** A cursor game: the host never asks for pointer lock. */
  override pointerLockOnStart(): boolean {
    return false;
  }

  private loading = createLoadingScreen(
    cast.title,
    cast.subtitle,
    cast.heroes.map((h) => h.name),
    null,
  );
  private characters: CharacterBridge | null = null;
  private model: ArcadeHud | null = null;
  private high = 0;
  override inputOptions({ canvas }: GameBootContext) {
    return { target: canvas, pointerLock: false, touch: { sticks: 'left' as const } };
  }
  override physicsOptions() {
    return { gravity: [0, 0, 0] as const, wasmUrl: joltWasmUrl };
  }
  override pageModules() {
    return [audio(), splat(), xr({ views: { vr: ['tabletop'], ar: ['tabletop'] } })];
  }
  override setupScene(): Promise<void> {
    return Promise.resolve();
  }
  override adapterOptions(_context: GameBootContext, engine: Engine): EngineAdapterOptions {
    const loading = this.loading;
    const characters = createCharacterBridge({
      engine,
      renderer: engine.renderer,
      scene: engine.scene,
      loading: {
        order: cast.heroes.map((h) => `char.hero.${h.id}`),
        onProgress: (p) => loading.progress(p),
      },
      onLoadFailed: ({ message }) => loading.fail(message),
    });
    this.characters = characters;
    try {
      this.high = readHigh(localStorage);
    } catch {
      /* Storage may be disabled. */
    }
    const readModel = (): HudRenderer['model'] => this.model;
    const hud: HudRenderer = {
      element: document.createElement('div'),
      get model() {
        return readModel();
      },
      set: (json) => {
        if (json !== undefined) this.model = JSON.parse(json) as ArcadeHud;
        if (this.model && this.model.high > this.high) {
          this.high = this.model.high;
          try {
            writeHigh(localStorage, this.high);
          } catch {
            /* Play without persistence. */
          }
        }
        return false;
      },
      clear: () => {
        this.model = null;
      },
      dispose() {},
    };
    return { characters, hud, placeholders: 'never' };
  }
  override afterAttach({ adapter, engine }: GameHostContext): void {
    const tell = (text: string): void => {
      adapter.events.push({ tag: 'conversation-event', val: { entity: 0, kind: 'status', text } });
    };
    const loading = this.loading;
    tell(`high:${this.high}`);
    const board = buildBoard(engine);
    const ui = createUi(() => {
      if (this.model?.phase === 'over') tell('retry');
      else void startGame({ reason: 'player' });
    });
    const key = (): void => {
      if (this.model?.phase === 'ready') void startGame({ reason: 'player' });
      else if (this.model?.phase === 'over') tell('retry');
    };
    window.addEventListener('keydown', key);
    let ready = false;
    const off = engine.events.on('engine:frame', () => {
      ui.render(this.model);
      board.render(this.model);
      if (!ready && this.model && this.characters?.entryOf(this.model.hero)?.ready) {
        loading.done();
        ready = true;
      }
    });
    window.addEventListener(
      'pagehide',
      () => {
        off();
        board.dispose();
        ui.dispose();
        window.removeEventListener('keydown', key);
        void engine.dispose();
      },
      { once: true },
    );
  }
  override onStart(): void {
    /* Start is latched by the guest. */
  }
}
