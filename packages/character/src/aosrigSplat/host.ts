/**
 * An exported character's splats, built for a host: the character's sink (its splats and its
 * pose corrections' own), the teeth's sink when the mouth is drawn, and the runtime over both.
 * The engine's character bridge (its first load and a fuller copy's upgrade) and
 * `gameable/three` build a character the same way through here.
 *
 * The sinks come from the host (`gameable/splat`'s `createAnimatedSplat`): this package never
 * imports the splat renderer (see splatSink.ts).
 */
import type { Object3D, WebGPURenderer } from 'three/webgpu';

import type { SplatSink } from '../splatSink.js';
import { correctivePoints } from './corrective.js';
import { clothRowCount } from '../cloth/clothRuntime.js';
import type { AosrigSplatBundle } from './format.js';
import type { AosrigMouthOptions } from './mouthRuntime.js';
import { createAosrigSplat, type AosrigSplatRuntime } from './runtime.js';

/** What a host's sink maker is asked for. */
export interface AosrigSinkRequest {
  /** Splats it must hold. */
  readonly capacity: number;
  /** The package's colours: sRGB unless its descriptor says otherwise. */
  readonly colorSpace: 'linear' | 'srgb';
  /** The Gameable studio's splat kernel, for the character's own splats (not the teeth's). */
  readonly kernel?: 'studio';
}

/** A sink the host made, which the host also frees. */
export type AosrigHostSink = SplatSink & { dispose(): void };

/** A built character: its runtime and the sinks it writes. */
export interface AosrigCharacterBuild<S extends AosrigHostSink> {
  readonly runtime: AosrigSplatRuntime;
  /** The character's splats; hidden until the host first shows it. */
  readonly sink: S;
  /** The teeth's splats, when the mouth was built from the teeth's points; else null. */
  readonly teethSink: S | null;
}

/** The frozen mouth's settings and the window's, as a host passes them on (see `AosrigMouthOptions`). */
export type AosrigMouthSettings = Pick<
  AosrigMouthOptions,
  'mode' | 'look' | 'textureSize' | 'window'
>;

/**
 * Build an exported character's splats and its runtime.
 *
 * On failure every sink made here is freed and the error is thrown on.
 *
 * @param o The package, its rig, the renderer and how to make a sink.
 * @param o.bundle The loaded package.
 * @param o.rig The rig the bindings follow.
 * @param o.renderer The renderer that owns the sinks.
 * @param o.makeSink Makes a sink (`createAnimatedSplat`), with whatever the host adds (a draw order).
 * @param o.mouth Draw the inside of the mouth when the package carries the teeth's points or its frozen mouth.
 * @param o.mouthSettings The frozen mouth's mode, look and picture size, and the window's rule.
 * @param o.mouthMotion Mouth expression motion: frame (default) or studio translation only.
 * @param o.deform The deformation: the TSL passes (default) or the WGSL pipeline (`createAosrigSplat`'s `deform`).
 * @param o.webgl The renderer is on the WebGL2 fallback.
 * @param o.releaseBuffer Frees a storage attribute's GPU buffers (`releaseStorageAttribute`).
 * @param o.acquireBuffer The WGSL mouth's buffer behind a storage attribute (`acquireStorageGPUBuffer`).
 * @param o.releaseCopy Drops the copy here of an input the card holds (`releaseStorageCopies`); with `acquireBuffer`.
 * @param o.restPoints Keep every point's rest centre and group for a game's point hook.
 * @param o.pause Awaited between blocks of the build, so frames keep drawing.
 * @param o.onMouthError Told when the mouth cannot be built; the character draws without it.
 * @param o.frame The object a sink shared with other characters draws in (`createAosrigSplat`'s `frame`).
 * @returns The runtime and the sinks.
 * @example
 * ```ts
 * const { runtime, sink } = await buildAosrigCharacter({
 *   bundle, rig, renderer, mouth: true,
 *   makeSink: (request) => createAnimatedSplat(renderer, request),
 * });
 * group.add(sink.object3D);
 * ```
 */
export async function buildAosrigCharacter<S extends AosrigHostSink>(o: {
  readonly bundle: AosrigSplatBundle;
  readonly rig: Object3D;
  readonly renderer: WebGPURenderer;
  readonly makeSink: (request: AosrigSinkRequest) => Promise<S>;
  readonly mouth: boolean;
  readonly mouthSettings?: AosrigMouthSettings;
  readonly mouthMotion?: 'frame' | 'studio';
  readonly deform?: 'tsl' | 'wgsl';
  readonly webgl?: boolean;
  readonly releaseBuffer?: (attribute: object) => void;
  readonly acquireBuffer?: (attribute: object) => GPUBuffer;
  /** Drop the copy here of an input the card holds (`createAosrigSplat`'s `releaseCopy`); with `acquireBuffer`. */
  readonly releaseCopy?: (attribute: object) => void;
  readonly restPoints?: boolean;
  /** Give every point a surface direction at load, for the splat's lighting (`createAosrigSplat`'s `surfaceNormals`). */
  readonly surfaceNormals?: boolean;
  readonly pause?: () => Promise<void>;
  readonly onMouthError?: (error: unknown) => void;
  /**
   * The sink is shared with other characters and draws in this object's frame (`createAosrigSplat`'s
   * `frame`): it is not hidden while the character is built (its unwritten slots draw nothing), and the
   * mouth's inside is not built.
   */
  readonly frame?: Object3D;
}): Promise<AosrigCharacterBuild<S>> {
  const d = o.bundle.descriptor;
  const colorSpace = d.colorSpace ?? 'srgb';
  let sink: S | null = null;
  let teethSink: S | null = null;
  try {
    // Room for the captured splats, pose corrections and any cloth this renderer can draw.
    sink = await o.makeSink({
      capacity:
        d.splatCount +
        correctivePoints(o.bundle.corrective) +
        (!o.webgl && o.bundle.cloth ? clothRowCount(o.bundle.cloth.manifest) : 0),
      colorSpace,
      kernel: 'studio',
    });
    // Hidden until the host's first update has written the gaussians (a shared sink holds others too:
    // its slots are blank until written).
    if (!o.frame) sink.object3D.visible = false;
    // The teeth's points get a sink of their own; the package's frozen mouth has no points.
    const drawMouth = o.mouth && !o.frame;
    const teeth = drawMouth && !o.bundle.mouthMesh ? o.bundle.teeth : undefined;
    if (teeth) teethSink = await o.makeSink({ capacity: teeth.info.points, colorSpace });
    const mouth: AosrigMouthOptions | null =
      drawMouth && (teethSink || o.bundle.mouthMesh)
        ? {
            ...(teethSink ? { sink: teethSink } : {}),
            ...(o.mouthSettings ?? {}),
            ...(o.onMouthError ? { onError: o.onMouthError } : {}),
          }
        : null;
    const runtime = await createAosrigSplat({
      bundle: o.bundle,
      rig: o.rig,
      sink,
      renderer: o.renderer,
      ...(o.frame ? { frame: o.frame } : {}),
      ...(o.deform ? { deform: o.deform } : {}),
      ...(o.mouthMotion ? { mouthMotion: o.mouthMotion } : {}),
      ...(o.webgl ? { webgl: true } : {}),
      ...(o.releaseBuffer ? { releaseBuffer: o.releaseBuffer } : {}),
      ...(o.acquireBuffer ? { acquireBuffer: o.acquireBuffer } : {}),
      ...(o.releaseCopy ? { releaseCopy: o.releaseCopy } : {}),
      ...(o.restPoints ? { restPoints: true } : {}),
      ...(o.surfaceNormals ? { surfaceNormals: true } : {}),
      ...(o.pause ? { pause: o.pause } : {}),
      ...(mouth ? { mouth } : {}),
    });
    // A mouth that was not built needs no teeth.
    if (runtime.mouth === null && teethSink) {
      teethSink.dispose();
      teethSink = null;
    }
    return { runtime, sink, teethSink };
  } catch (error) {
    // (a shared sink's object is the cloud the other characters draw in: it stays where the app put it)
    if (!o.frame) sink?.object3D.removeFromParent();
    sink?.dispose();
    teethSink?.dispose();
    throw error;
  }
}
