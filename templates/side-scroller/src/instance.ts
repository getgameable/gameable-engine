import { GameInstance, type GameHostContext, type GameBootContext } from 'gameable/game-host';
import type { CharacterBridge } from 'gameable/host/characters';
import { joltWasmUrl } from './hostAssets';
import { PHYSICS_OPTIONS } from './physicsOptions';
import { installTestHooks, soloHero } from './testHooks';
import type { Engine } from 'gameable/core';
import type { RunHostOptions } from 'gameable/game-host';
// Types `engine.get('world')`.
import type {} from 'gameable/world';
import { Color } from 'three/webgpu';

/** The game's page choices; boot, start policy and failure screens belong to gameable/game-host. */
export class SideScrollerInstance extends GameInstance {
  override physicsOptions() {
    return { ...PHYSICS_OPTIONS, wasmUrl: joltWasmUrl };
  }
  override hero(context: GameHostContext): number {
    return context.characters ? soloHero(context.characters as CharacterBridge) : 0;
  }
  override installTestHooks({ adapter, engine, characters, hero }: GameHostContext): void {
    if (characters)
      installTestHooks(adapter, engine, characters as CharacterBridge, hero ?? undefined);
  }
  override readyCharacters(context: GameHostContext): string {
    return context.characters ? (context.query.get('gnm') === '1' ? 'gnm' : 'on') : 'off';
  }
  override inputOptions(context: GameBootContext) {
    return {
      ...super.inputOptions(context),
      pointerLock: false,
      touch: { sticks: 'left' as const },
    };
  }
  override pointerLockOnStart(): boolean {
    return false;
  }
  override async setupScene(
    context: GameBootContext,
    engine: Engine,
    options: RunHostOptions,
  ): Promise<void> {
    if (options.worldUrl) {
      await engine.get('world').load(options.worldUrl);
    } else {
      this.setupLights(context, engine);
      // The side-view course owns every solid surface; no room collider spans its gaps.
      engine.scene.background = new Color('#141519');
    }
  }
}
