import { GameInstance, type GameBootContext, type GameHostContext } from 'gameable/game-host';
import type { Engine } from 'gameable/core';
import { audio } from 'gameable/audio';
import { anglesFromDirection, splat, strengthOf, type KeyLightEstimate } from 'gameable/splat';
import type { CharacterBridge } from 'gameable/host/characters';
import { characterFeature } from 'gameable/character/features';
import { multiplayerFeature } from 'gameable/rooms/features';
import { vfxFeature, type Vfx } from 'gameable/vfx/features';
import { DirectionalLight, HemisphereLight } from 'three/webgpu';
import { joltWasmUrl } from './hostAssets';
import { installTestHooks } from './testHooks';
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
export class HorrorInstance extends GameInstance {
  private sky = new HemisphereLight(0xbfd4ff, 0x30302c, 0.015);
  private sun = new DirectionalLight(0xfff3e0, 0.01);
  override physicsOptions() {
    return { gravity: [0, -9.81, 0] as const, wasmUrl: joltWasmUrl };
  }
  override features() {
    return { characters: characterFeature(), multiplayer: multiplayerFeature(), vfx: vfxFeature() };
  }
  override pageModules() {
    return [audio(), splat()];
  }
  override setupScene(_context: GameBootContext, engine: Engine): Promise<void> {
    const { sky, sun } = this;
    sun.position.set(6, 12, 4);
    engine.scene.add(sky, sun);
    return Promise.resolve();
  }
  override bind(context: GameHostContext): void {
    const { characters } = context;
    const bridge = characters as CharacterBridge | undefined;
    const { sun, sky } = this;
    const aimShadows = (): void => {
      bridge?.shadows?.setKeyLight(keyLightFrom(sun, sky));
    };
    aimShadows();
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
