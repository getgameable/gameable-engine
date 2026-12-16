import { GameInstance, type GameBootContext, type GameHostContext } from 'gameable/game-host';
import type { Engine } from 'gameable/core';
import { audio } from 'gameable/audio';
import { splat } from 'gameable/splat';
import { createCharacterBridge } from 'gameable/host/characters';
import { startGame, type HudRenderer, type EngineAdapterOptions } from 'gameable/host';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';
import { AmbientLight, DirectionalLight } from 'three/webgpu';
import type { StrategyHud } from './game';
import { createUi } from './ui';

/** Party presentation and controls; the engine owns the host loop. */
export class StrategyInstance extends GameInstance {
  /** A cursor game: the host never asks for pointer lock. */
  override pointerLockOnStart(): boolean {
    return false;
  }

  private model: StrategyHud | null = null;
  private startUi = (): void => {};
  override inputOptions({ canvas }: GameBootContext) {
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    return {
      target: canvas,
      pointerLock: false,
      touch: { sticks: 'none' as const },
      overlay: false,
    };
  }
  override physicsOptions() {
    return { wasmUrl: joltWasmUrl };
  }
  override pageModules() {
    return [audio(), splat()];
  }
  override setupScene(_context: GameBootContext, engine: Engine): Promise<void> {
    engine.scene.add(new AmbientLight(0xffffff, 2));
    const sun = new DirectionalLight(0xffffff, 3);
    sun.position.set(4, 12, 6);
    engine.scene.add(sun);
    return Promise.resolve();
  }
  override adapterOptions(_context: GameBootContext, engine: Engine): EngineAdapterOptions {
    const characters = createCharacterBridge({
      engine,
      renderer: engine.renderer,
      scene: engine.scene,
      shadows: 'auto',
    });
    const readModel = (): HudRenderer['model'] => this.model as HudRenderer['model'];
    const hud: HudRenderer = {
      element: document.createElement('div'),
      get model() {
        return readModel();
      },
      set: (json) => {
        if (json !== undefined) this.model = JSON.parse(json) as StrategyHud;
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
    const ui = createUi(tell);
    this.startUi = () => ui.start();
    ui.play.addEventListener('click', () => {
      void startGame({ reason: 'player' });
    });
    engine.events.on('engine:frame', () => ui.render(this.model));
  }
  override onStart(): void {
    this.startUi();
  }
}
