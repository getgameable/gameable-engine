import { lightingOf } from 'gameable';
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
import { installStarterFloor } from './starterFloor';
import { installTestHooks, soloHero } from './testHooks';

/** The game's page choices; boot, start policy and failure screens belong to gameable/game-host. */
export class EmptyInstance extends GameInstance {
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
    return [splat({ meshLightProbes: lit?.meshProbes !== false }), world()];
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
    this.use(
      installStarterFloor(
        options.worldUrl,
        engine.scene,
        engine.modules.has('physics') ? engine.get('physics') : undefined,
      ),
    );
    const lit = lightingOf(context.definition, context.levelName || undefined);
    if (lit !== undefined)
      this.lighting = installSceneLighting(engine, lit, engine.get('world'), {
        game: context.definition.lighting ?? null,
      }).lighting;
  }
  override async bind(context: GameHostContext): Promise<void> {
    if (import.meta.env.DEV) (await import('./persistStart')).bindStartPersistence(context);
    if (context.characters) this.lighting?.lightCharacters(context.characters as CharacterBridge);
  }
  override readyCharacters(context: GameHostContext): string {
    return context.characters ? 'on' : 'off';
  }
}
