/** Source changes replace only the character, keeping the entity and its parent. */
import { Quaternion } from 'three/webgpu';
import type { Engine } from '@gameable/core';
import type { LiveCharacter } from './live.js';
import type { CharacterBridge, CharacterBridgeOptions } from './types.js';

/**
 * Build the source reader once; capture URLs before asynchronous loading.
 *
 * @param engine The character's asset registry owner.
 * @param srcOf The page's current source overrides.
 * @returns A reader of effective source URLs.
 */
export function characterSource(engine: Engine, srcOf: CharacterBridgeOptions['srcOf']) {
  return (id: string): string | undefined =>
    srcOf?.(id) ?? engine.assets.url(id) ?? engine.assets.entry(id)?.src;
}

/**
 * Reuse scratch rotation on unchanged frames; replace only changed visuals.
 *
 * @param order The bridge's character order.
 * @param live The bridge's live records.
 * @param source The effective source reader.
 * @param readBridge The bridge, once constructed.
 * @returns A scheduler; source checks and structural loads run outside the frame update.
 */
export function characterSourceRefresh(
  order: readonly LiveCharacter[],
  live: ReadonlyMap<LiveCharacter['entity'], LiveCharacter>,
  source: (id: string) => string | undefined,
  readBridge: () => CharacterBridge,
): () => void {
  const rotation = new Quaternion();
  let queued = false;
  const refresh = (): void => {
    queued = false;
    const bridge = readBridge();
    for (let i = order.length - 1; i >= 0; i -= 1) {
      const old = order[i];
      if (source(old.bundleId) === old.source) continue;
      old.holder.getWorldQuaternion(rotation);
      bridge.spawn({
        entity: old.entity,
        bundle: old.bundle,
        parent: old.parent,
        position: {
          x: old.parent.position.x + old.local[0],
          y: old.parent.position.y + old.local[1],
          z: old.parent.position.z + old.local[2],
        },
        rotation: { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w },
        groundOffset: old.groundOffset,
        ...(old.ownsBody === undefined ? {} : { ownsBody: old.ownsBody }),
        ...(old.onAttached === undefined ? {} : { onAttached: old.onAttached }),
      });
      const next = live.get(old.entity);
      if (next) {
        next.stateName = old.stateName;
        next.state.clips = old.state.clips;
        next.state.velocity[0] = old.state.velocity[0];
        next.state.velocity[1] = old.state.velocity[1];
        next.state.velocity[2] = old.state.velocity[2];
        next.state.grounded = old.state.grounded;
        next.state.lookAt = old.state.lookAt;
        next.arkit.set(old.arkit);
        if (old.state.expression === old.arkit) next.state.expression = next.arkit;
      }
    }
  };
  return () => {
    if (queued) return;
    queued = true;
    queueMicrotask(refresh);
  };
}
