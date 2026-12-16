import { GameInstance, type GameBootContext, type GameHostContext } from 'gameable/game-host';
import type { CharacterBridge } from 'gameable/host/characters';
import { joltWasmUrl } from './hostAssets';
import { PHYSICS_OPTIONS } from './physicsOptions';
import { installTestHooks, soloHero } from './testHooks';

/** The game's page choices; boot, start policy and failure screens belong to gameable/game-host. */
export class BallSportInstance extends GameInstance {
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
  private played = false;
  override inputOptions(context: GameBootContext) {
    return { ...super.inputOptions(context), pointerLock: false };
  }
  override pointerLockOnStart(): boolean {
    return false;
  }
  override bind({ canvas }: GameHostContext): void {
    canvas.addEventListener('click', () => {
      if (this.played) canvas.focus();
    });
  }
  override onStart(reason: 'player' | 'capture' | 'playtest'): void {
    this.played = true;
    if (reason === 'player') document.getElementById('canvas')?.focus();
    super.onStart(reason);
  }
}
