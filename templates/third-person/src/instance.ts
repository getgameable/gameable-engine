import { lightingOf } from 'gameable';
import { audio } from 'gameable/audio';
import type { Engine } from 'gameable/core';
import { installSceneLighting, splat } from 'gameable/splat';
import { world } from 'gameable/world';
import {
  GameInstance,
  type GameBootContext,
  type GameHostContext,
  type RunHostOptions,
} from 'gameable/game-host';
import type { CharacterBridge } from 'gameable/host/characters';
import { joltWasmUrl } from './hostAssets';
import { PHYSICS_OPTIONS } from './physicsOptions';
import { installTestHooks, soloHero } from './testHooks';

/** The game's page choices; boot, start policy and failure screens belong to gameable/game-host. */
export class AdventureInstance extends GameInstance {
  private lighting: ReturnType<typeof installSceneLighting>['lighting'] | null = null;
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
  override pageModules(context: GameBootContext) {
    const lit = lightingOf(context.definition, context.levelName || undefined);
    return [audio(), splat({ meshLightProbes: lit?.meshProbes !== false }), world()];
  }
  override setupLights(context: GameBootContext, engine: Engine): void {
    if (lightingOf(context.definition, context.levelName || undefined) === undefined)
      super.setupLights(context, engine);
  }
  override async setupScene(
    context: GameBootContext,
    engine: Engine,
    options: RunHostOptions,
  ): Promise<void> {
    await super.setupScene(context, engine, options);
    const lit = lightingOf(context.definition, context.levelName || undefined);
    if (lit !== undefined)
      this.lighting = installSceneLighting(engine, lit, engine.get('world'), {
        game: context.definition.lighting ?? null,
      }).lighting;
  }
  override bind(context: GameHostContext): void {
    if (context.characters) this.lighting?.lightCharacters(context.characters as CharacterBridge);
  }
  override readyCharacters(context: GameHostContext): string {
    return context.characters ? (context.query.get('gnm') === '1' ? 'gnm' : 'on') : 'off';
  }
}
