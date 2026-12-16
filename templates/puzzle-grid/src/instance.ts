import { GameInstance, type GameBootContext, type GameHostContext } from 'gameable/game-host';
import type { Engine, EngineModule } from 'gameable/core';
import { startGame } from 'gameable/host';
import { DirectionalLight, HemisphereLight } from 'three/webgpu';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';

/** Fixed-camera puzzle choices; the engine owns boot and the guest loop. */
export class PuzzleInstance extends GameInstance {
  /** A cursor game: the host never asks for pointer lock. */
  override pointerLockOnStart(): boolean {
    return false;
  }

  override inputOptions({ canvas }: GameBootContext) {
    return { target: canvas, pointerLock: false, touch: {}, overlay: false };
  }
  override physicsOptions() {
    return { wasmUrl: joltWasmUrl };
  }
  override pageModules(): EngineModule[] {
    return [];
  }
  override setupScene(_context: GameBootContext, engine: Engine): Promise<void> {
    const sky = new HemisphereLight(0xf2f2f4, 0x141519, 2);
    const sun = new DirectionalLight(0xf2f2f4, 2);
    sun.position.set(3, 10, 6);
    engine.scene.add(sky, sun);
    return Promise.resolve();
  }
  override onStart(): void {
    document.querySelector<HTMLButtonElement>('#play')!.hidden = true;
  }
  override afterAttach({ engine }: GameHostContext): void {
    const play = document.querySelector<HTMLButtonElement>('#play')!;
    play.disabled = false;
    play.addEventListener('click', () => {
      void startGame({ reason: 'player' });
    });
    window.addEventListener(
      'pagehide',
      () => {
        void engine.dispose();
      },
      { once: true },
    );
  }
}
