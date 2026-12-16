/**
 * An exported character's points as the bridge builds them, the same for a character's first
 * copy and for every copy swapped in later (upgrade.ts): the look (the point shape and where the
 * colours add up), the inside of the mouth as the host asked for it, and how the points follow
 * the bones (`deform`: the TSL passes by default on both backends, the WGSL compute deformation on
 * WebGPU, or the vertex-stage fallback skin).
 *
 * `gameable/character` and `gameable/splat` are named type-only here, as in the bridge: the
 * caller hands over the modules it imported on demand.
 */
import { SPLAT_LAYER_FLAG } from '@gameable/core';
import type { Engine } from '@gameable/core';
import type {
  AosrigMouthOptions,
  AosrigSplatBundle,
  AosrigSplatRuntime,
  BoneMaskChoice,
  CharacterLook,
} from '@gameable/character';
import type { Entity } from '@gameable/sdk';
import type { AnimatedSplat } from '@gameable/splat';
import type { Object3D, WebGPURenderer } from 'three/webgpu';

import type { CharacterSplat } from './live.js';
import type { CharacterBridgeOptions, CharacterDeform } from './types.js';

/** The character package, imported by the caller. */
export type CharacterModule = typeof import('@gameable/character');
/** The splat package, imported by the caller. */
export type SplatModule = typeof import('@gameable/splat');

/**
 * The look of a character from a package when nothing asks for one by name: the colours as stored on the engine's
 * splat layer and the size-aware point: the default, chosen by eye against the other looks (the character package's
 * `DEFAULT_CHARACTER_LOOK`, repeated here because `gameable/character` is type-only in this module).
 */
export const DEFAULT_LOOK: Readonly<Required<CharacterLook>> = Object.freeze({
  pointShape: 'size-aware',
  blend: 'stored',
});

/** What building an exported character's points needs of the bridge. */
export interface ExportedContext {
  /**
   * First copies (a character's first points) being loaded or built now: while any is, a fuller
   * copy behind a character already on screen gives way (`upgradePauseOf`).
   */
  readonly firstCopies?: { count: number };
  readonly engine: Engine;
  readonly renderer: WebGPURenderer;
  readonly options: CharacterBridgeOptions;
  /** The renderer is on the WebGL2 fallback. */
  readonly webgl: boolean;
  /** How the points follow the bones, already settled for this renderer ({@link deformOf}). */
  readonly deform: CharacterDeform;
  /** Warn once per distinct message. */
  warn(message: string): void;
}

/** What {@link buildExportedPoints} made. */
export interface ExportedBuild {
  readonly runtime: AosrigSplatRuntime;
  /** The character's points, hidden until the bridge's first update poses them. */
  readonly sink: CharacterSplat;
  /** The teeth's own points, when the mouth was built from them; else null. */
  readonly teethSink: AnimatedSplat | null;
  /** The look the points were made with. */
  readonly look: Readonly<Required<CharacterLook>>;
}

/**
 * How the points follow the bones on this renderer: what the host asked for, `'tsl'` by default;
 * the WGSL compute deformation cannot run on the WebGL fallback, so there it is the TSL passes.
 *
 * @param options The bridge's options.
 * @param webgl The renderer is on the WebGL2 fallback.
 * @param warn Where the one warning goes.
 * @returns The deformation to build.
 */
export function deformOf(
  options: CharacterBridgeOptions,
  webgl: boolean,
  warn: (message: string) => void,
): CharacterDeform {
  const asked = options.deform ?? 'tsl';
  if (asked === 'wgsl' && webgl) {
    warn(
      'gameable: deform "wgsl" needs WebGPU and this renderer is on the WebGL fallback; ' +
        'exported characters deform through the TSL passes instead.',
    );
    return 'tsl';
  }
  return asked;
}

/**
 * The optional parts of an exported package the host asked for, as the loader takes them: the same for a
 * character's first copy and for every copy swapped in later.
 *
 * @param ctx The bridge's options and drawing path.
 * @returns The loader's options for them.
 */
export function packageExtras(ctx: Pick<ExportedContext, 'options' | 'webgl' | 'deform'>): {
  mouth: boolean;
  corrective: boolean;
  mouthMesh: 'off' | 'plain' | 'textured';
  hair: boolean;
  cloth: boolean;
} {
  const extras = ctx.options.extras;
  return {
    mouth: extras?.mouth ?? true,
    corrective: extras?.corrective ?? true,
    mouthMesh: extras?.mouthMesh ?? 'off',
    hair: extras?.hair ?? true,
    cloth: !ctx.webgl && ctx.deform !== 'webgl-skin' && (extras?.cloth ?? true),
  };
}

/**
 * How an exported character is drawn: the host's `extras` over the manifest entry's `rig.look` over the
 * package's own `look` over the engine's default, the studio's look ({@link DEFAULT_LOOK}), field by field.
 * The host's `kernel` (the splat package's own name for the point) stands in for `pointShape` when that is
 * not given: `'studio'` is the studio's point, `'three'` three's own.
 *
 * @param ctx The bridge.
 * @param character The character, whose manifest entry is read by its bundle id.
 * @param character.bundleId Its bundle id.
 * @param bundle Its package.
 * @returns The point shape and the blend.
 */
export function lookOf(
  ctx: ExportedContext,
  character: { bundleId: string },
  bundle: AosrigSplatBundle,
): Readonly<Required<CharacterLook>> {
  const extras = ctx.options.extras;
  const manifest = ctx.engine.assets.entry(character.bundleId)?.rig?.look;
  const pack = bundle.descriptor.look;
  const hostShape =
    extras?.pointShape ??
    (extras?.kernel === 'studio' ? 'studio' : extras?.kernel === 'three' ? 'engine' : undefined);
  return {
    pointShape: hostShape ?? manifest?.pointShape ?? pack?.pointShape ?? DEFAULT_LOOK.pointShape,
    blend: extras?.blend ?? manifest?.blend ?? pack?.blend ?? DEFAULT_LOOK.blend,
  };
}

/**
 * Flag a character's points for the engine's splat layer by its look: `'stored'` puts them on the layer, where
 * their colours add up in the file's own space (the layer takes the flagged splats; with no layer, `renderer.
 * splatBlend: 'linear'`, the flag does nothing); `'linear'` leaves them in the scene.
 *
 * @param sink The character's points.
 * @param look Its look.
 */
export function flagForLayer(sink: CharacterSplat, look: Readonly<Required<CharacterLook>>): void {
  // Studio-mode occlusion needs to recognize characters with either blend preference.
  sink.object3D.userData.splatCharacter = true;
  sink.object3D.userData[SPLAT_LAYER_FLAG] = look.blend === 'stored';
}

/**
 * The pause a build awaits between its blocks, so frames keep drawing while a character is unpacked and
 * built behind one already on screen: the character package's own (`yieldingPause`, 8 ms of work then a
 * frame), else a frame whenever 6 ms of work has gone by.
 *
 * @param characterModule The character package.
 * @returns The pause.
 */
export function pauseOf(characterModule: CharacterModule): () => Promise<void> {
  if (typeof characterModule.yieldingPause === 'function') return characterModule.yieldingPause();
  let worked = performance.now();
  return async (): Promise<void> => {
    if (performance.now() - worked < 6) return;
    await new Promise<void>((next) =>
      requestAnimationFrame(() => {
        next();
      }),
    );
    worked = performance.now();
  };
}

/**
 * The pause of a fuller copy built behind a character already on screen (an upgrade): the usual
 * pause (`pauseOf`) while no character's first copy is being loaded or built; while one is, a
 * frame whenever 6 ms of work has gone by, so the first copies go ahead. A first copy puts a
 * character on screen and the full one only sharpens it; with a first copy built in one go and
 * an upgrade giving way a frame at a time, every character stands sooner than with the usual
 * pause for every copy (Millennial's seven: with the usual pause the light copies stood 0.2 to
 * 1.4 s later, the full ones at the same time).
 *
 * @param characterModule The character package.
 * @param firstCopies The bridge's count of first copies under way.
 * @param firstCopies.count How many.
 * @returns The pause.
 */
export function upgradePauseOf(
  characterModule: CharacterModule,
  firstCopies: { count: number } | undefined,
): () => Promise<void> {
  const own = pauseOf(characterModule);
  let worked = performance.now();
  return async (): Promise<void> => {
    if (!firstCopies || firstCopies.count === 0) {
      await own();
      worked = performance.now();
      return;
    }
    if (performance.now() - worked < 6) return;
    await new Promise<void>((next) =>
      requestAnimationFrame(() => {
        next();
      }),
    );
    worked = performance.now();
  };
}

/**
 * The pause of a character's first copy (its package unpacked and its points built): none while no
 * character stands yet, since then no frame shows anything to keep moving (the loading screen); the
 * usual pause (`pauseOf`) once one does. Pausing every first copy, the very first too, made the
 * first character stand 0.3 s later (Millennial).
 *
 * @param characterModule The character package.
 * @param someoneStands Whether any character of the bridge is ready (drawn) now.
 * @returns The pause.
 */
export function firstCopyPauseOf(
  characterModule: CharacterModule,
  someoneStands: () => boolean,
): () => Promise<void> {
  const own = pauseOf(characterModule);
  return async (): Promise<void> => {
    if (someoneStands()) await own();
  };
}

/**
 * The inside of an exported package's mouth as the host asked for it: the package's frozen mouth (meshes, no
 * points of its own) when it carries one, else the teeth's own points in a sink of their own, else nothing. The
 * one builder for a character's first copy and every copy swapped in later, so a swapped-in copy has the same
 * mouth as one loaded whole from the start.
 *
 * @param ctx The bridge.
 * @param character The character.
 * @param character.bundleId Its bundle id, for the warning.
 * @param bundle Its package.
 * @param splatModule The splat package, already imported.
 * @param colorSpace The package's colour space.
 * @param look How the character is drawn: the teeth's points take its point shape.
 * @returns The mouth's options for the runtime, and the teeth's sink (null without one).
 */
export async function mouthOf(
  ctx: ExportedContext,
  character: { bundleId: string },
  bundle: AosrigSplatBundle,
  splatModule: SplatModule,
  colorSpace: 'srgb' | 'linear',
  look: Readonly<Required<CharacterLook>>,
): Promise<{ mouth: AosrigMouthOptions | undefined; teethSink: AnimatedSplat | null }> {
  const { acquireStorageGPUBuffer, releaseStorageAttribute, createAnimatedSplat } = splatModule;
  const renderer = ctx.renderer;
  const extras = ctx.options.extras;
  const onError = (error: unknown): void => {
    console.warn(
      `gameable: character "${character.bundleId}" draws without its mouth interior: ${String(error)}`,
    );
  };
  if (bundle.mouthMesh) {
    // The package's frozen mouth: no points of its own, so no second sink.
    return {
      mouth: {
        renderer,
        mode: extras?.mouthMesh ?? 'off',
        ...(extras?.mouthTextureSize ? { textureSize: extras.mouthTextureSize } : {}),
        ...(extras?.mouthLook ? { look: extras.mouthLook } : {}),
        acquireBuffer: (attribute) => acquireStorageGPUBuffer(renderer, attribute),
        releaseBuffer: (attribute) => {
          releaseStorageAttribute(renderer, attribute);
        },
        onError,
      },
      teethSink: null,
    };
  }
  if (!bundle.teeth) return { mouth: undefined, teethSink: null };
  const teethSink = await createAnimatedSplat(renderer, {
    capacity: bundle.teeth.info.points,
    colorSpace,
    pointShape: look.pointShape,
  });
  return {
    mouth: {
      sink: teethSink,
      renderer,
      acquireBuffer: (attribute) => acquireStorageGPUBuffer(renderer, attribute),
      releaseBuffer: (attribute) => {
        releaseStorageAttribute(renderer, attribute);
      },
      onError,
    },
    teethSink,
  };
}

/**
 * Build an exported character's points and the runtime that poses them, by the bridge's `deform`:
 *
 * - `'tsl'` and `'wgsl'`: the character package's runtime (`createAosrigSplat`, handed the renderer; on the
 *   WebGL fallback `webgl: true`; for `'wgsl'` the device too) over a compute-fed sink with room for the pose
 *   corrections' new points, the inside of the mouth as the host asked, and the rest points when the host wants
 *   point hooks.
 * - `'webgl-skin'`: the fallback skin (`createWebglAosrigSplat`) over a splat skinned in the vertex stage and
 *   sorted in a worker; no mouth interior there.
 *
 * Either way the look (the point shape, the layer for the colours as stored) is the same, and on failure every
 * sink made here is freed before the error goes on.
 *
 * @param ctx The bridge.
 * @param character The character.
 * @param character.bundleId Its bundle id.
 * @param character.entity Its entity, for the host's `webglCapacity` (a headset page sizing a sink for its levels).
 * @param character.boneMask The bone mask it is made with (a headset hero's arms and hands), when the spawn named one.
 * @param bundle Its package, its files still loaded.
 * @param rig The rig the bindings follow.
 * @param characterModule The character package, already imported.
 * @param splatModule The splat package, already imported.
 * @param extra The sink's draw order (a swapped-in copy draws over the old points) and the build's pause.
 * @param extra.renderOrder The sink's draw order, when not the splats' default.
 * @param extra.pause Awaited between blocks of the build.
 * @returns The runtime, the sinks and the look.
 */
export async function buildExportedPoints(
  ctx: ExportedContext,
  character: { bundleId: string; entity?: Entity; boneMask?: BoneMaskChoice },
  bundle: AosrigSplatBundle,
  rig: Object3D,
  characterModule: CharacterModule,
  splatModule: SplatModule,
  extra: { renderOrder?: number; pause?: () => Promise<void> } = {},
): Promise<ExportedBuild> {
  const d = bundle.descriptor;
  // The export's colours are sRGB unless its descriptor says otherwise (see format.ts): the sink
  // decodes them before blending, so the character keeps the studio's colours.
  const colorSpace = d.colorSpace ?? 'srgb';
  // How it is drawn: the host's extras, the manifest, the package, else the studio's look.
  const look = lookOf(ctx, character, bundle);
  // Room for the captured splats, pose corrections and any cloth this drawing path can use.
  const capacity =
    d.splatCount +
    characterModule.correctivePoints(bundle.corrective) +
    (!ctx.webgl && ctx.deform !== 'webgl-skin' && bundle.cloth
      ? characterModule.clothRowCount(bundle.cloth.manifest)
      : 0);
  const renderer = ctx.renderer;
  if (ctx.deform === 'webgl-skin') {
    // The fallback skin: the same package, its records skinned in the vertex stage and sorted
    // in a worker; no compute pass, so no mouth interior and no teeth points. The sink is sized
    // for the heaviest level the host will swap into this runtime in place (`webglCapacity`),
    // never under the character's own points.
    const asked =
      character.entity !== undefined
        ? ctx.options.webglCapacity?.({
            bundleId: character.bundleId,
            entity: character.entity,
            points: capacity,
          })
        : undefined;
    const webglSplat = splatModule.createWebglSkinnedSplat(renderer, {
      capacity: Math.max(capacity, Math.floor(asked ?? 0)),
      colorSpace,
      pointShape: look.pointShape,
    });
    if (extra.renderOrder !== undefined) webglSplat.object3D.renderOrder = extra.renderOrder;
    webglSplat.object3D.visible = false;
    flagForLayer(webglSplat, look);
    try {
      const runtime = await characterModule.createWebglAosrigSplat({
        bundle,
        rig,
        renderer,
        splat: webglSplat,
        ...(extra.pause ? { pause: extra.pause } : {}),
        ...(character.boneMask !== undefined ? { skin: { boneMask: character.boneMask } } : {}),
      });
      return { runtime, sink: webglSplat, teethSink: null, look };
    } catch (cause) {
      webglSplat.object3D.removeFromParent();
      webglSplat.dispose();
      throw cause;
    }
  }
  const sink = await splatModule.createAnimatedSplat(renderer, {
    capacity,
    colorSpace,
    pointShape: look.pointShape,
    ...(extra.renderOrder !== undefined ? { renderOrder: extra.renderOrder } : {}),
  });
  sink.object3D.visible = false;
  flagForLayer(sink, look);
  let teethSink: AnimatedSplat | null = null;
  let runtime: AosrigSplatRuntime;
  try {
    // The inside of the mouth, when the package carries the teeth's points (seen through the
    // lips' opening, a soft mask the mouth renders for itself) or its frozen mouth. A package
    // without them draws exactly as before.
    const inside = await mouthOf(ctx, character, bundle, splatModule, colorSpace, look);
    teethSink = inside.teethSink;
    runtime = await characterModule.createAosrigSplat({
      bundle,
      rig,
      sink,
      renderer,
      deform: ctx.deform,
      ...(ctx.webgl ? { webgl: true } : {}),
      // The WGSL compute deformation borrows the renderer's device (it throws on WebGL, which
      // `deformOf` has already ruled out); the TSL passes take the renderer alone.
      ...(ctx.deform === 'wgsl' ? { device: characterModule.prepareLiftDevice(renderer) } : {}),
      releaseBuffer: (attribute) => {
        splatModule.releaseStorageAttribute(renderer, attribute);
      },
      // On WebGPU each full chunk of the deformation's inputs goes to the card as it is packed,
      // between frames, rather than all at once inside the compile.
      ...(ctx.webgl
        ? {}
        : {
            acquireBuffer: (attribute: object) =>
              splatModule.acquireStorageGPUBuffer(renderer, attribute),
            // and the copies here of what the card then holds go (the head's and the deformation's inputs)
            releaseCopy: (attribute: object) => {
              splatModule.releaseStorageCopies(renderer, [attribute]);
            },
          }),
      ...(inside.mouth ? { mouth: inside.mouth } : {}),
      ...(extra.pause ? { pause: extra.pause } : {}),
      restPoints: ctx.options.extras?.pointHooks === true,
      surfaceNormals: ctx.options.extras?.lighting === true,
      ...(character.boneMask !== undefined ? { boneMask: character.boneMask } : {}),
    });
  } catch (cause) {
    teethSink?.dispose();
    sink.object3D.removeFromParent();
    sink.dispose();
    throw cause;
  }
  // A mouth that was not built needs no teeth.
  if (runtime.mouth === null && teethSink) {
    teethSink.dispose();
    teethSink = null;
  }
  return { runtime, sink, teethSink, look };
}

/**
 * Let a package's bytes go once the GPU has them: the PLY, the bindings, the head pack, the mouth's and the
 * corrections' files are not kept, nor the parsed clips (the animator holds them as tracks).
 *
 * @param bundle The package.
 */
export function releasePackageBytes(bundle: AosrigSplatBundle): void {
  bundle.files.clear();
  delete bundle.soma;
  delete bundle.teeth;
  delete bundle.corrective;
  delete bundle.mouthHidden;
  delete bundle.mouthMesh;
}
