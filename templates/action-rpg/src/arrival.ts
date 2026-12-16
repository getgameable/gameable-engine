/**
 * The arrival: a character forms out of its own points, each fading, growing and settling into its place at ITS
 * moment, in soft patches growing from the heart, never a wipe: the studio's forming as a point hook (the engine's
 * `examples/forming/src/forming.ts`, carried here until the core has it as a helper; the maths are the studio's own,
 * line for line). The page gives a character the hook when it first stands (`arrive()` below) and drives the
 * progress from 0 to 1 over `FORMING.formSeconds`.
 *
 * One builder for every character: the numbers that change (the progress, the bounds) are uniforms the page owns, so
 * every character given `formingHook(u)` builds the same shader, which the renderer compiles once.
 */
import type { SplatPointHook } from 'gameable/splat';
import { dot, exp, floor, fract, length, mix, smoothstep, uniform, vec3 } from 'three/tsl';
import { Vector3, Vector4, type Node, type UniformNode } from 'three/webgpu';

/** The studio's numbers (materialise/config.ts MATERIALISE). */
export const FORMING = {
  /** seconds from "can be drawn" to "fully present" */
  formSeconds: 1.7,
  /** the first point lands at land[0] of the progress, the last at land[1] */
  land: [0.2, 0.82] as const,
  /** a point's opacity ramps from `pre` before its landing to `post` after */
  splat: { pre: 0.04, post: 0.17 },
  /** a point starts at this share of its size */
  grow: 0.45,
  /** and this far out from the heart, as a share of the distance, settling in */
  settle: 0.035,
  /** a brightening as a point arrives */
  glow: 0.3,
  /** the order of arrival: soft patches, finer patches, each point's own grain, heart to rim */
  order: { patch: 0.5, patchFreq: 3.7, fine: 0.17, fineFreq: 6.5, own: 0.13, radial: 0.2 },
  patchAt: [11.3, 14.803, 8.701] as const,
  spread: { mid: 0.53, gain: 13.5 },
  /** particles: how long one flies before it lands, and its fade round the landing */
  travel: 0.36,
  particleFade: { before: 0.07, after: 0.06 },
} as const;

type V3 = Node<'vec3'>;
type F = Node<'float'>;

/** A number 0..1 from a point, no sine (Dave Hoskins' hash): the studio's gmMatHash. */
export function hash3(p: V3): F {
  const q = fract(p.mul(vec3(443.897, 441.423, 437.195))).toVar();
  q.addAssign(dot(q, q.yzx.add(19.19)));
  return fract(q.x.add(q.y).mul(q.z));
}

/** Smooth value noise 0..1: the studio's gmMatNoise. */
export function noise3(p: V3): F {
  const i = floor(p).toVar();
  const f = fract(p).toVar();
  f.assign(f.mul(f).mul(f.mul(-2).add(3)));
  const h = (x: number, y: number, z: number): F => hash3(i.add(vec3(x, y, z)));
  const a = mix(mix(h(0, 0, 0), h(1, 0, 0), f.x), mix(h(0, 1, 0), h(1, 1, 0), f.x), f.y);
  const b = mix(mix(h(0, 0, 1), h(1, 0, 1), f.x), mix(h(0, 1, 1), h(1, 1, 1), f.x), f.y);
  return mix(a, b, f.z);
}

/** When a point lands, 0 first .. 1 last: `p` centred on the bounds in radii, `rim` 0 at the heart .. 1 at the rim. */
export function arrival(p: V3, rim: F): F {
  const o = FORMING.order;
  const n1 = noise3(p.mul(o.patchFreq).add(vec3(...FORMING.patchAt)));
  const n2 = noise3(p.mul(o.fineFreq).add(47.1));
  const own = hash3(p.mul(91.7).add(0.37));
  const raw = n1
    .mul(o.patch)
    .add(n2.mul(o.fine))
    .add(own.mul(o.own))
    .add(rim.clamp(0, 1).mul(o.radial));
  return exp(raw.sub(FORMING.spread.mid).mul(-FORMING.spread.gain)).add(1).reciprocal();
}

/** When in the forming (progress 0..1) a point with that arrival lands. */
export function landsAt(a: F): F {
  return mix(FORMING.land[0], FORMING.land[1], a);
}

/** What the page drives: the progress and the character's bounds (its own space, feet at 0). */
export interface FormingUniforms {
  progress: UniformNode<'float', number>;
  /** xyz the bounds' centre, w = 1 / radius */
  box: UniformNode<'vec4', Vector4>;
  /** 1 / the bounds' half extents */
  invHalf: UniformNode<'vec3', Vector3>;
}

/**
 * The uniforms, at progress 1 (present: the hook changes nothing).
 *
 * @returns Uniforms for {@link formingHook} and the particles.
 */
export function formingUniforms(): FormingUniforms {
  return {
    progress: uniform(1),
    box: uniform(new Vector4(0, 0.9, 0, 1)),
    invHalf: uniform(new Vector3(1, 1, 1)),
  };
}

/** Where a point lands in the forming: its rest centre against the bounds. */
export function landing(rest: V3, u: FormingUniforms): F {
  const d = rest.sub(u.box.xyz);
  return landsAt(arrival(d.mul(u.box.w), length(d.mul(u.invHalf))));
}

/**
 * The studio's per-point forming as a point hook.
 *
 * @param u The page's uniforms (share one set across characters, or one each: the shader is the same).
 * @returns The hook for `splat.setPointHook`.
 */
export function formingHook(u: FormingUniforms): SplatPointHook {
  return ({ restCenter, color }) => {
    const rest = restCenter as V3;
    const d = rest.sub(u.box.xyz);
    const t = landing(rest, u);
    const k = smoothstep(t.sub(FORMING.splat.pre), t.add(FORMING.splat.post), u.progress);
    const glow = k.mul(k.oneMinus()).mul(4);
    const away = k.oneMinus().mul(k.oneMinus());
    return {
      offset: d.mul(away.mul(FORMING.settle)),
      scale: mix(FORMING.grow, 1, k),
      brightness: (color as V3).mul(glow.mul(FORMING.glow)),
      opacity: k,
    };
  };
}

/** One character's arrival in flight: its uniforms and the clock. */
export interface Arrival {
  uniforms: FormingUniforms;
  /** Seconds since it began. */
  elapsed: number;
  done: boolean;
}

/**
 * Begin a character's arrival: its bounds from its own measures (its stature and width, feet at 0), the hook on its
 * points, the progress at 0.
 *
 * @param splat The character's points (`entry.splat`).
 * @param stature Floor to crown, metres.
 * @param width How wide its points reach, metres.
 * @returns The arrival to advance each frame with {@link advanceArrival}.
 */
export function arrive(
  splat: { setPointHook(hook: SplatPointHook | null): void },
  stature: number,
  width: number,
): Arrival {
  const u = formingUniforms();
  const halfY = Math.max(0.3, stature / 2);
  const halfX = Math.max(0.15, width / 2);
  u.box.value.set(0, halfY, 0, 1 / Math.max(halfX, halfY));
  u.invHalf.value.set(1 / halfX, 1 / halfY, 1 / halfX);
  u.progress.value = 0;
  splat.setPointHook(formingHook(u));
  return { uniforms: u, elapsed: 0, done: false };
}

/**
 * Advance an arrival by `dt` seconds; at the end the hook changes nothing (progress 1).
 *
 * @param a The arrival.
 * @param dt Seconds since the previous frame.
 * @returns True once the character is fully present.
 */
export function advanceArrival(a: Arrival, dt: number): boolean {
  if (a.done) return true;
  a.elapsed += dt;
  const p = Math.min(1, a.elapsed / FORMING.formSeconds);
  a.uniforms.progress.value = p;
  if (p >= 1) a.done = true;
  return a.done;
}
