/**
 * A character's slice of a cloud of points several characters share (`createSharedCharacterSplat`), as the sink
 * the character is built over: its slots are the cloud's, cleared when it gives them back; the sphere and the
 * colour are the cloud's own (a character's are not taken).
 */
import type { AosrigHostSink } from '@gameable/character/aosrig';
import type { AnimatedSplat, SlotRange } from '@gameable/splat';
import type { Object3D } from 'three/webgpu';

/** A character's points as the loader holds them: a cloud of its own, or its slice of a shared one. */
export type CharacterSink = AosrigHostSink & {
  setColorScale(r: number, g: number, b: number): void;
  /** A slice of a shared cloud: blank its points (the character is hidden). */
  hide?(): void;
};

/**
 * A character's slice of a shared cloud.
 *
 * @param cloud The shared cloud.
 * @param reserved Room taken in the cloud when the loader chose it, before any await: given back when the
 *   character first allocates, so the allocation that follows (same call, no await) lands in it, and two loads
 *   at once cannot both count on the same free room.
 * @returns The slice, a sink over the cloud's buffers.
 * @example
 * ```ts
 * const sink = sliceOf(cloud, cloud.allocate(need)); // makeSink's answer for a character in the cloud
 * ```
 */
export function sliceOf(cloud: AnimatedSplat, reserved?: SlotRange): CharacterSink {
  const held = new Set<SlotRange>();
  let room: SlotRange | null = reserved ?? null;
  const release = (): void => {
    if (room) cloud.free(room);
    room = null;
  };
  const slice: CharacterSink = {
    get capacity() {
      return cloud.capacity;
    },
    get storageCapacity() {
      return cloud.storageCapacity;
    },
    get buffers() {
      return cloud.buffers;
    },
    get nodes() {
      return cloud.nodes;
    },
    get object3D() {
      return cloud.object3D;
    },
    restPoints: () => cloud.restPoints(),
    allocate(count) {
      release();
      const range = cloud.allocate(count);
      held.add(range);
      return range;
    },
    free(range) {
      if (!held.delete(range)) return;
      cloud.clearSlots(range);
      cloud.free(range);
    },
    setAntialiased(on, range) {
      if (range && held.has(range)) cloud.setAntialiased(on, range);
      else if (!range) for (const owned of held) cloud.setAntialiased(on, owned);
    },
    markGaussiansChanged() {
      cloud.markGaussiansChanged();
    },
    // the cloud's own sphere holds every character in it, and its colour is the cloud's
    setBoundingSphere() {},
    setColorScale() {},
    hide() {
      for (const range of held) cloud.clearSlots(range);
      cloud.markGaussiansChanged();
    },
    dispose() {
      release();
      for (const range of [...held]) slice.free(range);
    },
  };
  return slice;
}

/**
 * Whether an object is drawn as far as visibility goes: it and every ancestor visible. A character in a shared
 * cloud is not drawn under its object3D, so a hidden parent (a team's group) does not hide its points by itself.
 *
 * @param object The character's object.
 * @returns True when it and each of its parents is visible.
 * @example
 * ```ts
 * if (!shownInTree(character.object3D)) sink.hide?.();
 * ```
 */
export function shownInTree(object: Object3D): boolean {
  for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}
