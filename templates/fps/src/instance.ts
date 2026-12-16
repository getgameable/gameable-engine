import { GameInstance, type GameBootContext, type GameHostContext } from 'gameable/game-host';
import type { Engine } from 'gameable/core';
import { audio } from 'gameable/audio';
import {
  anglesFromDirection,
  splat,
  strengthOf,
  type KeyLightEstimate,
  AnimatedGaussianSplat,
  installSceneLighting,
} from 'gameable/splat';
import type { CharacterBridge } from 'gameable/host/characters';
import { characterFeature } from 'gameable/character/features';
import { multiplayerFeature } from 'gameable/rooms/features';
import { vfxFeature, type Vfx } from 'gameable/vfx/features';
import { DirectionalLight, HemisphereLight } from 'three/webgpu';
import { joltWasmUrl, addEnvironmentCollider } from './hostAssets';
import { installTestHooks } from './testHooks';
import { lightingOf } from 'gameable';
const ARENA_LIGHTING = { emissionWeight: 0.8, diffuseWeight: 0.4, wrap: 0.3 } as const;
function keyLightFrom(sun: DirectionalLight, sky: HemisphereLight): KeyLightEstimate {
  const direction = sun.position.clone().sub(sun.target.position).normalize();
  const [azimuth, elevation] = anglesFromDirection(direction.toArray());
  // A surface facing the sun takes the sun and the sky; one facing away, the sky alone.
  const keyToFill = (sun.intensity + sky.intensity) / sky.intensity;
  return {
    direction: [direction.x, direction.y, direction.z],
    azimuth,
    elevation,
    keyToFill,
    shadowStrength: strengthOf(keyToFill),
    confidence: 1,
  };
}

/** Scene and page choices; the engine owns boot and failures. */
export class FpsInstance extends GameInstance {
  private sky = new HemisphereLight(0xbfd4ff, 0x30302c, 1.4);
  private sun = new DirectionalLight(0xfff3e0, 2.1);
  private lighting: ReturnType<typeof installSceneLighting>['lighting'] | null = null;
  private arena: unknown = null;
  override physicsOptions() {
    return { gravity: [0, -9.81, 0] as const, wasmUrl: joltWasmUrl };
  }
  override features(context: GameBootContext) {
    const lit = lightingOf(context.definition);
    return {
      characters: characterFeature(
        lit !== undefined && lit.characters !== false ? { extras: { lighting: true } } : {},
      ),
      multiplayer: multiplayerFeature(),
      vfx: vfxFeature(),
    };
  }
  override pageModules(context: GameBootContext) {
    return [
      audio(),
      splat({ meshLightProbes: lightingOf(context.definition)?.meshProbes !== false }),
    ];
  }
  override async setupScene(context: GameBootContext, engine: Engine): Promise<void> {
    const { sky, sun } = this;
    sun.position.set(6, 12, 4);
    const lit = lightingOf(context.definition);
    if (lit === undefined) engine.scene.add(sky, sun);

    await engine.assets.load('env.arena');
    const arena = engine.get('splat').add(
      'env.arena',
      lit === undefined
        ? {
            environmentLighting: {
              // No probe: the sun and the sky are all the light the scene adds.
              radianceSH: Array.from({ length: 9 }, () => [0, 0, 0] as const),
              directionalLights: [sun],
              hemisphereLights: [sky],
              ...ARENA_LIGHTING,
            },
          }
        : {},
    );
    await addEnvironmentCollider(engine.get('physics'));
    // The game's own block is told too, for edit mode to preview when a level's own is taken away.
    this.lighting =
      lit === undefined
        ? null
        : installSceneLighting(engine, lit, null, { game: context.definition.lighting ?? null })
            .lighting;

    this.arena = arena;
  }
  override async bind(context: GameHostContext): Promise<void> {
    const { characters } = context;
    const bridge = characters as CharacterBridge | undefined;
    const { sun, sky } = this;
    const aimShadows = (): void => {
      bridge?.shadows?.setKeyLight(keyLightFrom(sun, sky));
    };
    const { lighting, arena } = this;
    const lit = lightingOf(context.definition);
    if (lighting && bridge) lighting.lightCharacters(bridge);
    else if (!lighting) aimShadows();
    if (
      import.meta.env.DEV &&
      lit === undefined &&
      new URLSearchParams(location.search).has('lighting') &&
      arena instanceof AnimatedGaussianSplat
    ) {
      const { mountLightingPanel } = await import('./lightingPanel');
      mountLightingPanel({
        splat: arena,
        sun,
        sky,
        weights: ARENA_LIGHTING,
        onSunChange: aimShadows,
      });
    }
  }
  override installTestHooks({ adapter, engine, characters, boundFeatures }: GameHostContext): void {
    if (characters)
      installTestHooks(
        adapter,
        engine,
        characters as CharacterBridge,
        boundFeatures.get('vfx') as Vfx | undefined,
      );
  }
  override loopOptions(): undefined {
    return undefined;
  }
}
