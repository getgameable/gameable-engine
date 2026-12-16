/**
 * Body collision proxy: tapered capsules carried by named bones.
 *
 * Preferred source is assets/body/colliders.json (fitted to the skin by tools/). When
 * that file is not there yet we derive an equivalent set straight from the skeleton,
 * one capsule per bone->child segment with a radius from a per-name table, so the app
 * is useful with nothing but the GLB — or with the procedural placeholder.
 */

import { Matrix4, Mesh, MeshBasicMaterial, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import * as THREE from 'three/webgpu';
import type { Capsule, ColliderDef } from '../sim/types';
import { fallbackRadius, isSkippedJoint } from './body';

const _a = new Vector3();
const _b = new Vector3();
const _m = new Matrix4();

/** Bones that get a stubby capsule of their own even though every child is skipped. */
const STUB_ENDS = /(Head|Hand|Foot)$/;

export class CapsuleRig {
  readonly defs: ColliderDef[];
  private readonly caps: Capsule[];

  constructor(defs: ColliderDef[]) {
    this.defs = defs;
    this.caps = defs.map((d) => ({
      name: d.name, joint: d.joint, ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0,
      radiusStart: d.radiusStart, radiusEnd: d.radiusEnd,
    }));
  }

  /**
   * Derive capsules from a skeleton standing in its rest pose. World matrices must be
   * up to date; the offsets are captured in each bone's local frame so they then
   * follow any pose.
   */
  static fromSkeleton(bones: Map<string, Object3D>): CapsuleRig {
    const defs: ColliderDef[] = [];
    const worldPos = (o: Object3D) => _a.setFromMatrixPosition(o.matrixWorld).clone();

    for (const [name, bone] of bones) {
      if (isSkippedJoint(name)) continue;
      const kids = bone.children.filter((c) => c.name && bones.has(c.name));
      let targets = kids.filter((c) => !isSkippedJoint(c.name));
      // Hips->thigh stubs would double the pelvis; the thigh capsules already start there.
      if (name === 'Hips') targets = targets.filter((c) => !/Leg$/.test(c.name));

      if (targets.length === 0) {
        if (!STUB_ENDS.test(name) || kids.length === 0) continue;
        // Head / hand / foot: a short capsule towards the first (skipped) child, which
        // is HeadEnd, the middle finger or the toe.
        const stub = kids[0];
        const dir = worldPos(stub).sub(worldPos(bone));
        const len = Math.min(dir.length(), 0.14);
        if (len < 1e-4) continue;
        dir.normalize().multiplyScalar(len * (name.endsWith('Head') ? 0.7 : 1.0));
        const r = fallbackRadius(name);
        defs.push(makeDef(name, name, undefined, bone, worldPos(bone).add(dir), r, r));
        continue;
      }

      for (const child of targets) {
        const r0 = fallbackRadius(name);
        const r1 = 0.5 * (r0 + fallbackRadius(child.name));
        defs.push(makeDef(`${name}->${child.name}`, name, child.name, bone, worldPos(child), r0, r1));
      }
    }
    return new CapsuleRig(defs);
  }

  /** Recompute world-space capsules for the current pose. The array is reused. */
  /**
   * Transform every capsule by its bone's current world matrix. `scale` is the body's uniform scale: the
   * matrices carry it for the segment ends, the radii (authored in metres) must be multiplied here, from
   * the defs every time, never cumulatively on the reused array.
   */
  update(getBoneMatrixWorld: (name: string) => Matrix4 | null, scale = 1): Capsule[] {
    for (let i = 0; i < this.defs.length; i++) {
      const d = this.defs[i], c = this.caps[i];
      const m = getBoneMatrixWorld(d.joint);
      if (!m) continue;
      _a.fromArray(d.startLocal).applyMatrix4(m);
      _b.fromArray(d.endLocal).applyMatrix4(m);
      c.ax = _a.x; c.ay = _a.y; c.az = _a.z;
      c.bx = _b.x; c.by = _b.y; c.bz = _b.z;
      c.radiusStart = d.radiusStart * scale;
      c.radiusEnd = d.radiusEnd * scale;
    }
    return this.caps;
  }

}

function makeDef(
  name: string, joint: string, childJoint: string | undefined,
  bone: Object3D, endWorld: Vector3, r0: number, r1: number,
): ColliderDef {
  _m.copy(bone.matrixWorld).invert();
  const end = endWorld.clone().applyMatrix4(_m);
  const def: ColliderDef = {
    name, joint,
    startLocal: [0, 0, 0],
    endLocal: [end.x, end.y, end.z],
    radiusStart: r0, radiusEnd: r1,
  };
  if (childJoint) def.childJoint = childJoint;
  return def;
}

/** Translucent capsule meshes for the "Show colliders" toggle. */
export class CapsuleDebugView {
  readonly object = new Object3D();
  private readonly parts: { shaft: Mesh; capA: Mesh; capB: Mesh }[] = [];

  constructor(rig: CapsuleRig) {
    const mat = new MeshBasicMaterial({ color: 0x55ddff, transparent: true, opacity: 0.18, depthWrite: false });
    for (const d of rig.defs) {
      // Unit-height cylinder so only the Y scale changes per frame; the radii are baked
      // in because a fitted capsule never changes thickness.
      const shaft = new Mesh(new THREE.CylinderGeometry(d.radiusEnd, d.radiusStart, 1, 12, 1, true), mat);
      const capA = new Mesh(new THREE.SphereGeometry(d.radiusStart, 12, 8), mat);
      const capB = new Mesh(new THREE.SphereGeometry(d.radiusEnd, 12, 8), mat);
      this.object.add(shaft, capA, capB);
      this.parts.push({ shaft, capA, capB });
    }
    this.object.renderOrder = 2;
  }

  update(caps: Capsule[]): void {
    const up = new Vector3(0, 1, 0);
    const q = new Quaternion();
    for (let i = 0; i < this.parts.length && i < caps.length; i++) {
      const c = caps[i], p = this.parts[i];
      _a.set(c.ax, c.ay, c.az); _b.set(c.bx, c.by, c.bz);
      const dir = _b.clone().sub(_a);
      const len = dir.length() || 1e-6;
      p.capA.position.copy(_a);
      p.capB.position.copy(_b);
      p.shaft.position.copy(_a).addScaledVector(dir, 0.5);
      q.setFromUnitVectors(up, dir.divideScalar(len));
      p.shaft.quaternion.copy(q);
      p.shaft.scale.set(1, len, 1);
    }
  }

  dispose(): void {
    this.object.traverse((o) => { if ((o as Mesh).geometry) (o as Mesh).geometry.dispose(); });
  }
}

/** One entry as the exporter writes it: a capsule, or a sphere for the head. */
type RawCollider = Partial<ColliderDef> & {
  type?: string;
  centerLocal?: [number, number, number];
  radius?: number;
  childJoint?: string | null;
};

/**
 * Load assets/body/colliders.json; returns null when the exporter has not run.
 * A sphere entry is folded into a zero-length capsule so the solver has one primitive.
 */
export async function loadColliderDefs(url: string): Promise<ColliderDef[] | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = (await res.json()) as { colliders?: RawCollider[] } | RawCollider[];
    const list = Array.isArray(json) ? json : json.colliders;
    if (!list || !list.length) return null;
    const defs: ColliderDef[] = [];
    for (const c of list) {
      if (!c.joint) continue;
      // A sphere becomes a 1 mm capsule: the solver's round-cone query needs a
      // non-degenerate axis, and at that length the two end spheres are the sphere.
      const centre = c.centerLocal;
      const def: ColliderDef = {
        name: c.name ?? c.joint,
        joint: c.joint,
        startLocal: c.startLocal ?? centre ?? [0, 0, 0],
        endLocal: c.endLocal ?? (centre ? [centre[0], centre[1] + 0.001, centre[2]] : [0, 0, 0]),
        radiusStart: c.radiusStart ?? c.radius ?? 0.05,
        radiusEnd: c.radiusEnd ?? c.radius ?? 0.05,
      };
      if (typeof c.childJoint === 'string') def.childJoint = c.childJoint;
      defs.push(def);
    }
    return defs.length ? defs : null;
  } catch {
    return null;
  }
}
