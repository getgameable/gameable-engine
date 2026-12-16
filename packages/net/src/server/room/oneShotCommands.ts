/**
 * Copies of the server adapter's pooled one-shots and per-player camera.
 *
 * The adapter rewrites its transient commands and its camera copy on every
 * step, and a view may cover several steps, so the replicator copies what it
 * forwards while the step is current (the reliable path's accepted
 * allocation).
 */
import { viewInfo } from '@gameable/sdk';
import type { CameraState, Command, Quat, Vec3 } from '@gameable/sdk';

/**
 * @param v A vector the adapter owns.
 * @returns A copy.
 */
const v3 = (v: Vec3): Vec3 => ({ x: v.x, y: v.y, z: v.z });

/**
 * @param q A quaternion the adapter owns.
 * @returns A copy.
 */
const q4 = (q: Quat): Quat => ({ x: q.x, y: q.y, z: q.z, w: q.w });

/**
 * @param command One of the adapter's transient commands (`say`,
 *   `play-sound`, `stop-sound`, `set-listener`, `load-asset`).
 * @returns A copy that aliases nothing the adapter reuses, or null for any other tag.
 */
export function copyTransient(command: Command): Command | null {
  switch (command.tag) {
    case 'play-music':
      return {
        tag: command.tag,
        val: {
          ...command.val,
          tracks: command.val.tracks.slice(),
          stems: command.val.stems.slice(),
          stemGains: command.val.stemGains.slice(),
        },
      };
    case 'stop-music':
      return { tag: command.tag, val: command.val };
    case 'set-music-layer':
    case 'play-sound-on-beat':
    case 'set-bus-fx':
    case 'set-sound-occlusion':
    case 'say':
    case 'stop-sound':
    case 'load-asset':
      return { tag: command.tag, val: { ...command.val } } as Command;
    case 'effect':
      return {
        tag: 'effect',
        val: {
          ...command.val,
          position: v3(command.val.position),
          direction: v3(command.val.direction),
          tint: command.val.tint === undefined ? undefined : v3(command.val.tint),
        },
      };
    case 'set-post':
      return {
        tag: 'set-post',
        val: {
          ...command.val,
          tint: command.val.tint === undefined ? undefined : v3(command.val.tint),
          fogColor: command.val.fogColor === undefined ? undefined : v3(command.val.fogColor),
        },
      };
    case 'play-sound': {
      const { position, ...rest } = command.val;
      return {
        tag: 'play-sound',
        val: position === undefined ? rest : { ...rest, position: v3(position) },
      };
    }
    case 'set-listener':
      return {
        tag: 'set-listener',
        val: {
          position: v3(command.val.position),
          rotation: q4(command.val.rotation),
          velocity: v3(command.val.velocity),
        },
      };
    default:
      return null;
  }
}

/**
 * @param command A transient command.
 * @returns The entity it is attached to, or undefined when it is not.
 */
export function transientEntity(command: Command): number | undefined {
  if (command.tag === 'say') return command.val.entity;
  if (command.tag === 'effect') return command.val.entity;
  if (command.tag === 'play-sound') return command.val.entity;
  return undefined;
}

/**
 * @param camera A camera the adapter owns.
 * @returns A deep copy.
 */
export function copyCamera(camera: CameraState): CameraState {
  return {
    ...camera,
    position: v3(camera.position),
    rotation: q4(camera.rotation),
    target: camera.target === undefined ? undefined : v3(camera.target),
    offset: v3(camera.offset),
    viewTargetPosition: camera.viewTargetPosition ? v3(camera.viewTargetPosition) : undefined,
    offCenterProjectionOffset: camera.offCenterProjectionOffset
      ? { ...camera.offCenterProjectionOffset }
      : undefined,
    asymmetricOverscan: camera.asymmetricOverscan ? { ...camera.asymmetricOverscan } : undefined,
    previousTransform: camera.previousTransform
      ? {
          position: v3(camera.previousTransform.position),
          rotation: q4(camera.previousTransform.rotation),
        }
      : undefined,
    postProcessSettings: camera.postProcessSettings
      ? {
          ...camera.postProcessSettings,
          depthOfField: camera.postProcessSettings.depthOfField
            ? { ...camera.postProcessSettings.depthOfField }
            : undefined,
          tint: camera.postProcessSettings.tint ? v3(camera.postProcessSettings.tint) : undefined,
        }
      : undefined,
  };
}

/**
 * Field-by-field camera equality; allocates nothing.
 *
 * @param a The camera last sent, or undefined.
 * @param b The camera now.
 * @returns True when nothing a client sees differs.
 */
export function sameCamera(a: CameraState | undefined, b: CameraState): boolean {
  return a !== undefined && viewInfo.equals(a, b);
}
