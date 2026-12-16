/**
 * Crowds of the same small thing drawn as one (the racing kit, from Roadkill): a model
 * that `least` or more things of the world are made from, none of them larger than `largest` metres (a house's 224
 * gilt chairs, a yard's 69 crates, a road's marker posts, candle stands, window panes), is drawn once for each of its
 * parts with every thing a copy in it, instead of once for each part of each thing (in the house the page drew 1,225
 * parts of chairs a frame and ran at 13 frames a second). Each thing keeps its holder and its body as before; a copy
 * follows its holder whenever the holder moves (a chair knocked aside); the holder itself leaves the scene (the copy
 * draws it; the world still places the holder). A crowd whose every member is in a group the game names (a house's
 * inside) is drawn only while the game says the group is near.
 *
 * It reads the world's thing holders by name (`thing:<id>` under the scene's `world` groups) and asks the game which
 * model each thing is made from (`modelOf`): the game reads that off its world's record.
 */
import {
  InstancedMesh,
  Matrix4,
  Vector3,
  type Mesh,
  type Object3D,
  type Scene,
} from 'three/webgpu';

import type { Vector3Like } from '@gameable/core';

import type { WorldThing } from '@gameable/sdk';

import type { WorldService } from './module.js';

export interface CrowdGroup {
  /** Whether a thing is in the group. */
  has(id: string): boolean;
  /** Whether the group is near the eye now (its crowds drawn). */
  near(eye: Vector3Like): boolean;
}

export interface CrowdsOptions {
  /** How many things of one model make a crowd (16). */
  least?: number;
  /** The largest thing drawn in a crowd, metres (3). */
  largest?: number;
  /** The model a thing is made from (its mesh file), or null for one never in a crowd. */
  modelOf: (thing: WorldThing) => string | null;
  /** Groups whose crowds are drawn only from near (a house's inside). */
  groups?: readonly CrowdGroup[];
}

interface Crowd {
  key: string;
  group: CrowdGroup | null;
  members: { holder: Object3D; rels: Matrix4[]; last: number[] }[];
  meshes: InstancedMesh[];
}

const _m = new Matrix4();
const _a = new Matrix4();
const _s = new Vector3(1, 1, 1);

/** The meshes under an object, in traversal order. */
function partsOf(o: Object3D): Mesh[] {
  const out: Mesh[] = [];
  o.traverse((c) => {
    if ((c as { isMesh?: boolean }).isMesh === true) out.push(c as Mesh);
  });
  return out;
}

export class Crowds {
  readonly #scene: Scene;
  readonly #world: WorldService;
  readonly #least: number;
  readonly #largest: number;
  readonly #modelOf: (thing: WorldThing) => string | null;
  readonly #groups: readonly CrowdGroup[];
  readonly #crowds: Crowd[] = [];
  readonly #made = new Set<string>();
  /** The holders of things drawn in a crowd (a far-things rule leaves them alone). */
  readonly #inCrowd = new Set<Object3D>();
  #lookedAt = -1;

  constructor(scene: Scene, world: WorldService, options: CrowdsOptions) {
    this.#scene = scene;
    this.#world = world;
    this.#least = options.least ?? 16;
    this.#largest = options.largest ?? 3;
    this.#modelOf = options.modelOf;
    this.#groups = options.groups ?? [];
  }

  /**
   * Whether a holder's thing is drawn in a crowd.
   *
   * @param holder The thing's holder.
   * @returns True for a member.
   */
  has(holder: Object3D): boolean {
    return this.#inCrowd.has(holder);
  }

  /**
   * What the crowds are (a measurement).
   *
   * @returns Each crowd's model and its members' count, and the holders in crowds.
   */
  info(): { crowds: { key: string; members: number; parts: number }[]; members: number } {
    return {
      crowds: this.#crowds.map((c) => ({
        key: c.key,
        members: c.members.length,
        parts: c.meshes.length,
      })),
      members: this.#inCrowd.size,
    };
  }

  /**
   * Once a frame: now and then the crowds whose things are all in are made; each crowd's copies follow a holder that
   * moved; a group's crowds are shown only while the group is near.
   *
   * @param eye Where the view is.
   * @param now Seconds.
   */
  frame(eye: Vector3Like, now: number): void {
    if (now - this.#lookedAt >= 1) {
      this.#lookedAt = now;
      this.#make();
    }
    for (const c of this.#crowds) {
      const show = c.group === null || c.group.near(eye);
      for (const im of c.meshes) if (im.visible !== show) im.visible = show;
      let moved = false;
      for (let j = 0; j < c.members.length; j += 1) {
        const m = c.members[j];
        const p = m.holder.position;
        const q = m.holder.quaternion;
        const l = m.last;
        if (
          l[0] === p.x &&
          l[1] === p.y &&
          l[2] === p.z &&
          l[3] === q.x &&
          l[4] === q.y &&
          l[5] === q.z &&
          l[6] === q.w
        ) {
          continue;
        }
        l[0] = p.x;
        l[1] = p.y;
        l[2] = p.z;
        l[3] = q.x;
        l[4] = q.y;
        l[5] = q.z;
        l[6] = q.w;
        _m.compose(p, q, _s.copy(m.holder.scale));
        m.rels.forEach((rel, k) => {
          c.meshes[k].setMatrixAt(j, _a.multiplyMatrices(_m, rel));
        });
        moved = true;
      }
      if (moved) for (const im of c.meshes) im.instanceMatrix.needsUpdate = true;
    }
  }

  /** The holders of the world's things in the scene, by id. */
  #holders(): Map<string, Object3D> {
    const out = new Map<string, Object3D>();
    for (const top of this.#scene.children) {
      if (!top.name.startsWith('world')) continue;
      for (const holder of top.children)
        if (holder.name.startsWith('thing:')) out.set(holder.name.slice(6), holder);
    }
    return out;
  }

  /** Make the crowds whose things are all in. */
  #make(): void {
    const things = this.#world.things;
    if (things.length === 0) return;
    const byKey = new Map<string, WorldThing[]>();
    for (const t of things) {
      const key = this.#modelOf(t);
      if (key === null || Math.max(t.size.x, t.size.y, t.size.z) > this.#largest) continue;
      const list = byKey.get(key) ?? [];
      list.push(t);
      byKey.set(key, list);
    }
    let holders: Map<string, Object3D> | null = null;
    for (const [key, members] of byKey) {
      if (this.#made.has(key) || members.length < this.#least) continue;
      if (members.some((t) => !this.#world.isIn(t))) continue;
      holders ??= this.#holders();
      const held = members.map((t) => holders?.get(t.id) ?? null);
      if (held.some((h) => h === null)) continue;
      // (every member's parts, in the same order; a member drawn otherwise than the first is left out of the crowd)
      const first = partsOf(held[0] as Object3D);
      if (first.length === 0) continue;
      const ok = (held as Object3D[]).filter((h) => partsOf(h).length === first.length);
      const home = ok[0].parent ?? this.#scene;
      const meshes = first.map((part, k) => {
        const im = new InstancedMesh(part.geometry, part.material, ok.length);
        im.name = `crowd:${key}#${String(k)}`;
        im.frustumCulled = false;
        im.matrixAutoUpdate = false;
        home.add(im);
        return im;
      });
      const ids = new Set(members.map((t) => t.id));
      const group = this.#groups.find((g) => [...ids].every((id) => g.has(id))) ?? null;
      const crowd: Crowd = { key, group, members: [], meshes };
      for (const h of ok) {
        const parts = partsOf(h);
        // (each part's place in its holder, through the objects between)
        const rels = parts.map((part) => {
          const rel = new Matrix4();
          for (let at: Object3D | null = part; at !== null && at !== h; at = at.parent) {
            at.updateMatrix();
            rel.premultiply(at.matrix);
          }
          return rel;
        });
        for (const part of parts) part.visible = false;
        this.#inCrowd.add(h);
        // (its holder out of the scene: the copy draws it; the world still places the holder)
        h.parent?.remove(h);
        crowd.members.push({ holder: h, rels, last: [NaN, 0, 0, 0, 0, 0, 0] });
      }
      this.#crowds.push(crowd);
      this.#made.add(key);
    }
  }
}
