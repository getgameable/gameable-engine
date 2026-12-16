import { GameInstance, type GameBootContext, type GameHostContext } from 'gameable/game-host';
import type { Engine } from 'gameable/core';
import { audio } from 'gameable/audio';
import { splat } from 'gameable/splat';
import type { CharacterBridge } from 'gameable/host/characters';
import { startGame } from 'gameable/host';
import { joltWasmUrl } from './hostAssets';
import { PHYSICS_OPTIONS } from './physicsOptions';
import { installTestHooks, soloHero } from './testHooks';

/** Dungeon page choices; the engine owns boot, start and errors. */
export class DungeonInstance extends GameInstance {
  /** A cursor game: the host never asks for pointer lock. */
  override pointerLockOnStart(): boolean {
    return false;
  }

  override inputOptions({ canvas }: GameBootContext) {
    return {
      pointerLock: false,
      target: canvas,
      touch: { sticks: 'none' as const },
      overlay: true,
    };
  }
  override physicsOptions() {
    return { ...PHYSICS_OPTIONS, wasmUrl: joltWasmUrl };
  }
  override pageModules() {
    return [audio(), splat()];
  }
  override setupScene(context: GameBootContext, engine: Engine): Promise<void> {
    this.setupLights(context, engine);
    // Visible dungeon geometry and collision are guest level actors.
    return Promise.resolve();
  }
  override hero({ characters }: GameHostContext): number {
    return characters ? soloHero(characters as CharacterBridge) : 0;
  }
  override installTestHooks({ adapter, engine, characters }: GameHostContext): void {
    if (characters) installTestHooks(adapter, engine, characters as CharacterBridge);
  }
  override afterAttach(): void {
    document.getElementById('play')!.addEventListener('click', () => {
      void startGame({ reason: 'player' });
    });
  }
}
