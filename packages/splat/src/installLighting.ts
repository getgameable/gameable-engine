/**
 * A page's lighting from a game's `lighting` block: the one call the play page and the templates
 * make, so every page lights a game the same way.
 */
import type { Engine } from '@gameable/core';
import type { LightingSettings } from '@gameable/sdk';
import type { Object3D } from 'three/webgpu';

import {
  createSceneLighting,
  LIGHTING_COLORS,
  LIGHTING_STYLES,
  type LightingThings,
  type PlaceLightingMode,
  type ResolvedLighting,
  type SceneLighting,
} from './lighting.js';
import { splatAssetOf, type SplatAsset } from './static.js';
import { AnimatedGaussianSplat } from './three-fork/AnimatedGaussianSplat.js';

/** The world's notices, as `engine.get('world').onNotice` gives them. */
export type LightingWorldNotices = (listener: (notice: { kind: string }) => void) => () => void;

/**
 * A page's lighting as a tool sees it (the sandbox's edit mode, a test, the console), published as
 * `window.__gameable.lighting` beside the editor: what is in force, and a live try of another
 * block that nothing saves. A tool that keeps a block writes it where the game keeps it (the
 * level file's `lighting`) and the page lights from it when it loads.
 */
export interface PageLighting {
  /** The block in force: what a tool would save. */
  readonly settings: LightingSettings;
  /**
   * The game's own block (`defineGame({ lighting })`), which a level without a block of its own
   * takes: what a tool previews when it takes a level's block away. Null when the game has none
   * (the level then loads unlit); absent when the page did not say (`installSceneLighting`'s
   * `game`).
   */
  readonly gameSettings?: LightingSettings | null;
  /** Every number the block comes to. */
  readonly resolved: ResolvedLighting;
  /** The style names a block may give. */
  readonly styles: readonly string[];
  /** The colour names a block may give, as `#rrggbb`. */
  readonly colors: Readonly<Record<string, string>>;
  /**
   * Light the page with another block now, unsaved: gone when the page loads again.
   *
   * @param settings The block to try.
   */
  preview(settings: LightingSettings): void;
  /** How each lit place is drawn now (`baking` while a bake is on its way). */
  modes(): (PlaceLightingMode | null)[];
}

/**
 * The page's lighting, when it published one.
 *
 * @returns It, or null.
 * @example
 * ```ts
 * import { pageLighting } from 'gameable/splat';
 *
 * pageLighting()?.preview({ style: 'night' });
 * ```
 */
export function pageLighting(): PageLighting | null {
  return (globalThis as { __gameable?: { lighting?: PageLighting } }).__gameable?.lighting ?? null;
}

/** What {@link installSceneLighting} gives back. */
export interface InstalledSceneLighting {
  /** The lighting: `lightCharacters` once the characters are bound, `set` to change it live. */
  readonly lighting: SceneLighting;
  /** Take the lights out and stop the flicker. A property, so it can be handed on alone. */
  readonly dispose: () => void;
}

/**
 * Light a page as a game's `lighting` block says: every splat the splat module added (the places)
 * relit, the triangle meshes lit by the same lights, the lamps' flicker run from the frame, and
 * the lamps placed `near` a thing placed again whenever a world loads. A splat drawn with a bake
 * (`bakedLighting`) keeps its hand-lit look. Places added to the scene later are lit as they
 * come (three's `childadded`) and forgotten as they go (`childremoved`); nothing is checked
 * per frame but the lamps' flicker. Light the characters with `lighting.lightCharacters` once
 * they are bound.
 *
 * @param engine The booted engine, its places added.
 * @param settings The `lighting` block.
 * @param things The world's things (`engine.get('world')`), for `near`; null without the module.
 * @param options What the page's tools are told. `game`: the game's own block when `settings`
 * may be a level's (null when the game has none), published as `gameSettings`.
 * @returns The lighting, and the call that takes it out again.
 *
 * @example
 * ```ts
 * import { lightingOf } from 'gameable';
 * import { installSceneLighting } from 'gameable/splat';
 *
 * const lit = lightingOf(definition, level);
 * if (lit) {
 *   const { lighting } = installSceneLighting(engine, lit, engine.get('world'), {
 *     game: definition.lighting ?? null,
 *   });
 *   if (characters) lighting.lightCharacters(characters);
 * }
 * ```
 */
export function installSceneLighting(
  engine: Engine,
  settings: LightingSettings,
  things: (LightingThings & { onNotice?: LightingWorldNotices }) | null,
  options: { game?: LightingSettings | null } = {},
): InstalledSceneLighting {
  const splats = engine.get('splat');
  // Each object by the asset it was made from: an asset loaded again later is a new object in
  // `loaded`, with new geometry, while what is on screen keeps the first.
  const madeFrom = (object: object): SplatAsset | null => splatAssetOf(object);
  const lighting = createSceneLighting({
    scene: engine.scene,
    renderer: engine.renderer,
    settings,
    things,
    objectsOf: (id) => {
      const asset = splats.loaded.get(id);
      return asset === undefined
        ? []
        : splats.added.filter((object) => {
            const from = madeFrom(object);
            return from === asset || (from !== null && from.url === asset.url);
          });
    },
  });
  // A place: a fork splat the module made, not someone's hand-lit prop (its `bakedLighting`).
  const isPlace = (object: unknown): object is AnimatedGaussianSplat => {
    if (!(object instanceof AnimatedGaussianSplat)) return false;
    const from = madeFrom(object);
    return from !== null && from.bakedLighting === undefined;
  };
  for (const object of splats.added)
    if (isPlace(object) && object.parent) lighting.lightPlace(object);
  // Places that come and go later (a level switch, a world loaded), as three says so: the scene
  // tells its listeners each child it gains or loses, and nothing is looked at between.
  let disposed = false;
  const onAdded = ({ child }: { child: Object3D }): void => {
    if (!isPlace(child)) return;
    // After `add` returns: the splat module makes the meshes' probe light after `scene.add`,
    // and lighting the place sets that light's share.
    queueMicrotask(() => {
      if (disposed || child.parent === null) return;
      lighting.lightPlace(child);
      // Lamps `near: 'centre'` and the far lights stand round every place's middle.
      lighting.relocate();
    });
  };
  const onRemoved = ({ child }: { child: Object3D }): void => {
    if (child instanceof AnimatedGaussianSplat) lighting.forgetPlace(child);
  };
  engine.scene.addEventListener('childadded', onAdded);
  engine.scene.addEventListener('childremoved', onRemoved);
  // Published for the page's tools, beside the editor (`window.__gameable.editor`).
  const published: PageLighting = {
    get settings() {
      return lighting.settings;
    },
    get resolved() {
      return lighting.resolved;
    },
    ...(options.game === undefined
      ? {}
      : { gameSettings: options.game === null ? null : structuredClone(options.game) }),
    styles: Object.keys(LIGHTING_STYLES),
    colors: LIGHTING_COLORS,
    preview: (next) => {
      lighting.set(next);
    },
    modes: () =>
      splats.added
        .filter(
          (object): object is AnimatedGaussianSplat => object instanceof AnimatedGaussianSplat,
        )
        .map((object) => lighting.modeOf(object))
        .filter((mode) => mode !== null),
  };
  const holder = globalThis as { __gameable?: { lighting?: PageLighting } };
  holder.__gameable ??= {};
  holder.__gameable.lighting = published;
  const offFrame = engine.events.on('engine:frame', () => {
    lighting.update(engine.ctx.time.elapsed);
  });
  const offWorld = things?.onNotice?.((notice) => {
    if (notice.kind === 'loaded') lighting.relocate();
  });
  return {
    lighting,
    dispose: () => {
      disposed = true;
      if (holder.__gameable?.lighting === published) delete holder.__gameable.lighting;
      engine.scene.removeEventListener('childadded', onAdded);
      engine.scene.removeEventListener('childremoved', onRemoved);
      offFrame();
      offWorld?.();
      lighting.dispose();
    },
  };
}
