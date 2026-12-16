import { GameInstance, type GameBootContext, type GameHostContext } from 'gameable/game-host';
import type { Engine } from 'gameable/core';
import { audio } from 'gameable/audio';
import { AnimatedGaussianSplat, splat } from 'gameable/splat';
import { clientFeatures } from 'gameable/host/features';
import type { CharacterBridge } from 'gameable/host/characters';
import type { Vfx } from 'gameable/vfx/features';
import { DirectionalLight, HemisphereLight } from 'three/webgpu';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';
import { mountHorrorHud } from './pageHud';
import { addEnvironmentCollider, keyLightFrom } from './hostAssets';
import { installTestHooks } from './testHooks';
const ARENA_LIGHTING = { emissionWeight: 0.03, diffuseWeight: 0.9, wrap: 0.3 } as const;

/** Night Ledger's scene, lighting and HUD choices. */
export class HorrorInstance extends GameInstance {
  private characters: CharacterBridge | undefined;
  private aimShadows = (): void => {};
  override features() {
    return clientFeatures();
  }
  override physicsOptions() {
    return { gravity: [0, -9.81, 0] as const, wasmUrl: joltWasmUrl };
  }
  override pageModules() {
    return [audio(), splat()];
  }
  override async setupScene(_context: GameBootContext, engine: Engine): Promise<void> {
    // One key light and a sky fill light the whole scene: the placeholder meshes
    // through three's own lighting, the arena's gaussians through the same two
    // lights. The splat keeps most of its captured look and the lights add shape
    // on top. Move or recolour either light (or call `setLightingWeights` on the
    // object `add` returns) and both follow, with no shader rebuild.
    const sky = new HemisphereLight(0xf2f2f4, 0x141519, 0.08);
    const sun = new DirectionalLight(0xf2f2f4, 0.08);
    sun.position.set(6, 12, 4);
    engine.scene.add(sky, sun);

    await engine.assets.load('env.arena');
    const arena = engine.get('splat').add('env.arena', {
      environmentLighting: {
        // No probe: the sun and the sky are all the light the scene adds.
        radianceSH: Array.from({ length: 9 }, () => [0, 0, 0] as const),
        directionalLights: [sun],
        hemisphereLights: [sky],
        ...ARENA_LIGHTING,
      },
    });
    await addEnvironmentCollider(engine.get('physics'));

    // Splat shadows run only once a splat character (a Gameable studio export) is in the
    // scene; when one is, they fall away from this sun, not from a light guessed from the
    // capture. This template's enemy is a skinned mesh, so the arena receives none.
    const aimShadows = (): void => {
      this.characters?.shadows?.setKeyLight(keyLightFrom(sun, sky));
    };
    this.aimShadows = aimShadows;
    aimShadows();
    // `?lighting` is a development tool: `npm run dev` only. A build replaces
    // `import.meta.env.DEV` with false, so the panel's module is never bundled into a game.
    if (
      import.meta.env.DEV &&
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
  override adapterOptions() {
    return { hud: false as const };
  }
  override bind({ engine, adapter, characters }: GameHostContext): void {
    this.characters = characters as CharacterBridge | undefined;
    this.aimShadows();
    mountHorrorHud(engine, adapter);
  }
  override installTestHooks({
    adapter,
    engine,
    characters,
    canvas,
    boundFeatures,
  }: GameHostContext): void {
    if (characters)
      installTestHooks(
        adapter,
        engine,
        characters as CharacterBridge,
        boundFeatures.get('vfx') as Vfx | undefined,
        canvas,
      );
  }
}
