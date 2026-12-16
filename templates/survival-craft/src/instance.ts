import { GameInstance, type GameHostContext, type GameBootContext } from 'gameable/game-host';
import type { CharacterBridge } from 'gameable/host/characters';
import { joltWasmUrl } from './hostAssets';
import { PHYSICS_OPTIONS } from './physicsOptions';
import { installTestHooks, soloHero } from './testHooks';
import type { Engine } from 'gameable/core';
import type { Sandbox } from 'gameable/host';
import { DirectionalLight, HemisphereLight } from 'three/webgpu';
import { installCampPage } from './page';

/** The game's page choices; boot, start policy and failure screens belong to gameable/game-host. */
export class CampInstance extends GameInstance {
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
  private campSun: DirectionalLight | null = null;
  override setupLights(_context: GameBootContext, engine: Engine): void {
    const sky = new HemisphereLight(0xbfd4ff, 0x30302c, 1.4);
    const sun = new DirectionalLight(0xfff3e0, 2.1);
    sun.position.set(6, 12, 4);
    this.campSun = sun;
    engine.scene.add(sky, sun);
  }
  override afterAttach({ engine, adapter }: GameHostContext, sandbox: Sandbox): void {
    installCampPage(engine, sandbox, adapter, this.campSun);
  }
}
