import { FaceDecoderRowsError, faceDecoderRowsProblem } from './format.js';
import {
  parseUvAttachment,
  prepareUvAttachment,
  type PreparedUvAttachment,
  parseUvAttachmentSliced,
  prepareUvAttachmentSliced,
} from './uvAttachment.js';

/**
 * DEC1 as the package carries it, on the runtime (`AosrigSplatRuntime.facePackageDecoder`): whether its rows are on
 * the package's own UV attachment (`applied`), and why not (`reason`, null when they are).
 */
export interface PackageDecoderState {
  applied: boolean;
  reason: string | null;
  block: Uint8Array | null;
}

/**
 * A package's own UV attachment (`character.json`'s `uvAttachment`, the bundle's bytes) on a character just built,
 * when its path can draw one, and where the attachment it was built with came from (`uvAttachmentFrom`: 'package',
 * else null). One that does not apply is said, never the reason the character does not load: its face then rides
 * `bindings.bin`, as a package without one does. DEC1's rows that do not fit the binding cost the decoder only: the
 * attachment goes on without them, and `facePackageDecoder` says why.
 *
 * @param runtime The character just built.
 * @param bytes The package's UV attachment, when it carries one.
 * @param drawable Whether this deformation can draw one (the TSL path on WebGPU).
 * @param decoderRows DEC1's rows, when the package carries its decoder.
 * @returns The same runtime.
 */
export async function applyPackageUvAttachment<
  T extends {
    setUvAttachment(bytes: ArrayBuffer | null, options?: UvAttachmentOptions): Promise<void>;
    uvAttachmentFrom?: 'package' | null;
    facePackageDecoder?: PackageDecoderState | null;
  },
>(
  runtime: T,
  bytes: Uint8Array | undefined,
  drawable: boolean,
  decoderRows?: Uint32Array,
): Promise<T> {
  runtime.uvAttachmentFrom = null;
  const decoder = runtime.facePackageDecoder ?? null;
  const refuse = (reason: string) => {
    if (!decoder) return;
    decoder.applied = false;
    decoder.reason ??= reason;
    decoder.block = null;
  };
  if (!bytes) {
    refuse('the package carries no UV attachment');
    return runtime;
  }
  if (!drawable) {
    console.info(
      "aosrig-splat: the package's UV attachment needs WebGPU; this face rides bindings.bin",
    );
    refuse("the package's UV attachment needs WebGPU");
    return runtime;
  }
  try {
    // (DEC1's rows, when the package carries its decoder: applied on this first attach, never a second one)
    if (decoderRows) {
      try {
        await runtime.setUvAttachment(bytes.slice().buffer, { decoderRows });
        if (decoder) decoder.applied = true;
      } catch (error) {
        if (!(error instanceof FaceDecoderRowsError)) throw error;
        // a malformed block costs the decoder, never the face's attachment
        console.warn("aosrig-splat: the package's decoder is not used:", error.message);
        refuse(error.message);
        await runtime.setUvAttachment(bytes.slice().buffer);
      }
    } else await runtime.setUvAttachment(bytes.slice().buffer);
    runtime.uvAttachmentFrom = 'package';
  } catch (error) {
    console.warn("aosrig-splat: the package's UV attachment is not used:", error);
    refuse(
      `the package's UV attachment is not used: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return runtime;
}

/**
 * The host's own `setUvAttachment` after the package's: once it succeeds the attachment is no longer the package's
 * (`uvAttachmentFrom` null) and the package decoder is retired, including its unread block.
 *
 * @param runtime The character, its package's attachment applied.
 * @returns The same runtime, its `setUvAttachment` saying so.
 */
export function trackHostUvAttachment<
  T extends {
    setUvAttachment(bytes: ArrayBuffer | null, options?: UvAttachmentOptions): Promise<void>;
    uvAttachmentFrom?: 'package' | null;
    facePackageDecoder?: PackageDecoderState | null;
  },
>(runtime: T): T {
  const attach = runtime.setUvAttachment.bind(runtime);
  runtime.setUvAttachment = async (bytes, options) => {
    await (options ? attach(bytes, options) : attach(bytes));
    const wasPackage = runtime.uvAttachmentFrom === 'package';
    runtime.uvAttachmentFrom = null;
    const decoder = runtime.facePackageDecoder;
    if (decoder && wasPackage) {
      decoder.applied = false;
      decoder.reason = "the package's UV attachment was replaced by setUvAttachment";
      decoder.block = null;
    }
  };
  return runtime;
}

/** What an attachment carries beside its binding. */
export interface UvAttachmentOptions {
  /**
   * DEC1, a texel character's expression decoder (the studio's texelDecoder.ts; the binding's DEC1 block): its rows
   * (splat rows, its own order). Covered rows must have a trained UV map to accept the decoder's answer
   * (`setFaceDecoderFrame`).
   */
  decoderRows?: Uint32Array;
}

/**
 * Install geometry and its draw metadata together, after asynchronous GPU preparation succeeds.
 *
 * @param o Attachment dependencies.
 * @param o.count Original splat count.
 * @param o.headRest Rest head positions.
 * @param o.disposed Whether the owner has been disposed.
 * @param o.install Prepare and install the GPU geometry.
 * @param o.setAntialiased Set the owned points' AA flags.
 * @param o.pause Awaited between blocks of the reading and the tables; omit to do them in one go.
 * @param o.invalidate Invalidate the last deformation frame.
 * @returns The attachment setter.
 */
export function createUvAttachmentSetter(o: {
  count: number;
  headRest: Float32Array;
  disposed: () => boolean;
  install: (prepared: PreparedUvAttachment | null, decoderRows?: Uint32Array) => Promise<void>;
  setAntialiased: (on: boolean) => void;
  invalidate: () => void;
  /** Awaited between blocks of the reading and the tables (the build's frame budget); omit to do them in one go. */
  pause?: () => Promise<void>;
}): (bytes: ArrayBuffer | null, options?: UvAttachmentOptions) => Promise<void> {
  return async (bytes, options) => {
    if (o.disposed()) return;
    const parsed =
      bytes === null
        ? null
        : o.pause
          ? await parseUvAttachmentSliced(bytes, o.pause)
          : parseUvAttachment(bytes);
    if (parsed && parsed.count !== o.count)
      throw new Error(
        `setUvAttachment: ${String(parsed.count)} rows do not match ${String(o.count)} splats`,
      );
    const rows = options?.decoderRows;
    // (before the preparation: a refused block's attachment is then retried without it at no extra cost)
    const problem = rows && parsed ? faceDecoderRowsProblem(rows, parsed.count) : null;
    if (problem) throw new FaceDecoderRowsError(`setUvAttachment: ${problem}`);
    const prepared = !parsed
      ? null
      : o.pause
        ? await prepareUvAttachmentSliced(parsed, o.headRest.length / 3, o.pause)
        : prepareUvAttachment(parsed, o.headRest.length / 3);
    if (prepared && rows) {
      for (const row of rows) {
        const index = prepared.map[row];
        if (!index) continue;
        const kind = prepared.rows[(index - 1) * 12 + 3] % 4;
        // The shader uses the trained map for the decoder's rest-space position and covariance.
        if (!(kind > 1.5))
          throw new FaceDecoderRowsError(
            `setUvAttachment: decoder row names splat ${String(row)} with unsupported UV class ${String(kind)} (requires a trained UV map)`,
          );
      }
    }
    if (prepared && rows) await o.install(prepared, rows);
    else await o.install(prepared);
    if (o.disposed()) return;
    o.setAntialiased(parsed?.antialiased ?? false);
    o.invalidate();
  };
}
