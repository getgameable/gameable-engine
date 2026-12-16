import { GameInstance, type GameHostContext, type GameBootContext } from 'gameable/game-host';
import type { CharacterBridge } from 'gameable/host/characters';
import { joltWasmUrl } from './hostAssets';
import { PHYSICS_OPTIONS } from './physicsOptions';
import { installTestHooks, soloHero } from './testHooks';
import { loadSave } from './save';
import { installLifePage } from './pageLife';

/** The game's page choices; boot, start policy and failure screens belong to gameable/game-host. */
export class LifeInstance extends GameInstance {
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
    return { ...super.inputOptions(context), pointerLock: false };
  }
  override pointerLockOnStart(): boolean {
    return false;
  }
  override loopOptions(context: GameHostContext): string {
    let lifeSave = null;
    if (!context.online) {
      try {
        lifeSave = loadSave(window.localStorage);
      } catch {
        /* Storage may be restricted. */
      }
    }
    return JSON.stringify({ ...(context.levelName ? { level: context.levelName } : {}), lifeSave });
  }
  override afterAttach(context: GameHostContext): void {
    if (!context.online)
      installLifePage(
        context.engine,
        context.adapter,
        context.characters as CharacterBridge | undefined,
      );
  }
}
