/**
 * Far things out of the scene (the racing kit, from Roadkill): a thing far from the
 * view, or too small to show at its distance, is taken out of the scene, not only hidden (hidden, each of its parts was
 * still visited three to four times a frame by the drawing and the places' upkeep). Its body is untouched; it comes
 * back as the view nears. A large thing (a wall, a tree, a house's face) stays whatever the distance. A thing in a
 * group the game names (a house's inside) is drawn only while the game says the group is near.
 *
 * It reads the world's thing holders by name (`thing:<id>` under the scene's `world` groups); the game says which
 * holders to leave alone (`skip`: its machines, a crowd's members, what a measurement hid).
 */
import type { Object3D, Scene } from 'three/webgpu';
import { Vector3 } from 'three/webgpu';

import type { Vector3Like } from '@gameable/core';

import type { CrowdGroup } from './crowds.js';
import type { WorldService } from './module.js';

export interface FarThingsOptions {
  /** Metres from the eye beyond which a thing is out (150). */
  far?: number;
  /** A thing this large or larger, metres, is never out for distance (30). */
  large?: number;
  /** Seconds between looks (0.3). */
  every?: number;
  /** A thing is out when its size over its distance is under this (0.012: about 0.7 degrees). */
  angle?: number;
  /** Groups whose things are drawn only from near (a house's inside), whatever their size. */
  groups?: readonly CrowdGroup[];
  /** Holders left alone (a machine's, a crowd's member, what a measurement hid). */
  skip?: (holder: Object3D) => boolean;
}

interface Held {
  o: Object3D;
  id: string;
  home: Object3D | null;
  size: number;
  group: CrowdGroup | null;
}

const _at = new Vector3();

export class FarThings {
  readonly #scene: Scene;
  readonly #world: WorldService;
  #far: number;
  readonly #large: number;
  readonly #every: number;
  readonly #angle: number;
  readonly #groups: readonly CrowdGroup[];
  readonly #skip: (holder: Object3D) => boolean;
  #held: Held[] | null = null;
  #listedAt = -1;
  #lookedAt = -1;
  /** Holders out of the scene now (a measurement). */
  out = 0;

  constructor(scene: Scene, world: WorldService, options: FarThingsOptions = {}) {
    this.#scene = scene;
    this.#world = world;
    this.#far = options.far ?? 150;
    this.#large = options.large ?? 30;
    this.#every = options.every ?? 0.3;
    this.#angle = options.angle ?? 0.012;
    this.#groups = options.groups ?? [];
    this.#skip = options.skip ?? (() => false);
  }

  /** Metres from the eye beyond which a thing is out; 0 draws every one (set, the rule looks again at once). */
  get far(): number {
    return this.#far;
  }

  set far(metres: number) {
    this.#far = metres;
    this.#lookedAt = -1;
    // (with 0 every one is drawn again at once: the rule no longer runs to show them)
    if (metres <= 0) {
      for (const h of this.#held ?? []) {
        if (this.#skip(h.o)) continue;
        h.o.visible = true;
        if (h.o.parent === null && h.home !== null) h.home.add(h.o);
      }
      this.out = 0;
    }
  }

  /**
   * Every `every` seconds: each thing's holder in or out of the scene by its distance and size from the eye.
   *
   * @param eye Where the view is.
   * @param now Seconds.
   */
  frame(eye: Vector3Like, now: number): void {
    if (this.#far <= 0 || now - this.#lookedAt < this.#every) return;
    this.#lookedAt = now;
    // (the list of the world's thing holders, read again every 5 s while things come in; one taken out of the
    // scene stays on the list)
    if (this.#held === null || now - this.#listedAt > 5) {
      this.#listedAt = now;
      const sizes = new Map(
        this.#world.things.map((t) => [t.id, Math.max(t.size.x, t.size.y, t.size.z)]),
      );
      const list: Held[] = this.#held ?? [];
      const known = new Set(list.map((h) => h.o));
      for (const top of this.#scene.children) {
        if (!top.name.startsWith('world')) continue;
        for (const o of top.children) {
          if (!o.name.startsWith('thing:') || known.has(o)) continue;
          const id = o.name.slice(6);
          const size = sizes.get(id) ?? 0;
          const group = this.#groups.find((g) => g.has(id)) ?? null;
          if (size > this.#large && group === null) continue;
          list.push({ o, id, home: o.parent, size, group });
        }
      }
      this.#held = list;
    }
    const far2 = this.#far * this.#far;
    let out = 0;
    for (const h of this.#held) {
      const home = h.home;
      if (home === null || this.#skip(h.o)) continue;
      // (its holder's place is the world's own when the world stands at the map's origin, as it does)
      const e = home.matrixWorld.elements;
      const plain = e[12] === 0 && e[13] === 0 && e[14] === 0 && e[0] === 1;
      if (plain) _at.copy(h.o.position);
      else h.o.getWorldPosition(_at);
      const d2 = (_at.x - eye.x) ** 2 + (_at.z - eye.z) ** 2;
      let near =
        (h.size > this.#large || d2 < far2) && h.size * h.size >= this.#angle * this.#angle * d2;
      if (h.group !== null && !h.group.near(eye)) near = false;
      if (plain) {
        if (!h.o.visible) h.o.visible = true;
        if (near && h.o.parent === null) home.add(h.o);
        else if (!near && h.o.parent === home) home.remove(h.o);
      } else if (h.o.visible !== near) h.o.visible = near;
      if (!near) out += 1;
    }
    this.out = out;
  }

  /**
   * What the rule is doing (a measurement).
   *
   * @returns The holders listed and how many are out.
   */
  info(): { listed: number; out: number } {
    return { listed: this.#held?.length ?? 0, out: this.out };
  }
}
