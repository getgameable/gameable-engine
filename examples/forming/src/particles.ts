/**
 * The forming's particles, the studio's own (Gameable CC webapp/src/viewer/materialise/Field.tsx and config.ts), line
 * for line: a cloud round the character's bounds (a dense nucleus, a halo, far dust) that drifts on simplex noise, spins
 * slowly, breathes, rolls a pulse ring out from its heart and sparkles, then flies, each particle on a curve, onto its
 * own point of the character in that point's colour, landing exactly when the point hook lets the point in, and fading
 * as it lands. Fine dots: one under a pixel across is drawn as a pixel with its light scaled by the area it should have
 * had.
 *
 * What a page drives (`Particles`): the clock, how charged the cloud is (`energy`), how loud (`cloud`: the studio fades
 * it in over 0.7 s while it waits, keeps it at 0.85 or more while the character forms, and has none once formed), and
 * whether the particles fly (`flying`). The forming's progress and bounds are the point hook's own uniforms.
 *
 * The studio's canvas takes its colours as they are (the file's space); here they are taken to the light's space
 * first, so the screen shows the studio's own shades.
 */
import {
  abs,
  attribute,
  cameraProjectionMatrix,
  clamp,
  cos,
  cross,
  Discard,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  If,
  length,
  max,
  min,
  mix,
  modelViewMatrix,
  normalize,
  positionGeometry,
  pow,
  sin,
  smoothstep,
  sqrt,
  sRGBTransferEOTF,
  step,
  uniform,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import {
  BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NodeMaterial,
  NormalBlending,
  Vector3,
  type Node,
  type UniformNode,
} from 'three/webgpu';

import { FORMING, landing, type FormingUniforms } from './forming';
import { byCell, cellOf, stream } from './sample';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** The studio's numbers for the cloud (materialise/config.ts MATERIALISE). */
export const CLOUD = {
  /** particles made for the page (the most any character draws) and how many one of radius r draws */
  count: { atUnit: 88000, exponent: 0.2, min: 36000, max: 120000 },
  /** a particle's diameter in metres at radius 1 m, times radius^0.5, times 0.55 for a character; 0.5..1.4 px */
  size: { atUnit: 0.00525, exponent: 0.5, subject: 0.55, px: [0.5, 1.4] as const },
  /** the cloud's shape, in the bounds' half extents: nucleus, halo, dust; halo and dust flattened by `tall` */
  shape: {
    nucleus: [0.25, 0.95],
    halo: [0.95, 1.5],
    dust: [1.5, 2.3],
    shares: [0.55, 0.33],
    tall: 0.62,
  },
  spin: [0.05, 0.5] as const,
  drift: { amp: [0.1, 0.2] as const, tempo: [0.1, 0.4] as const, freq: 1.0 },
  pulse: { rate: [0.15, 0.45] as const, push: 0.04, width: 4.8 },
  /** how charged: waiting for a download, for a making, and while it forms */
  energy: { download: 0.3, generation: 0.16, forming: 0.55 },
  /** seconds the waiting cloud takes to come in, and to go when called off */
  cloudInSeconds: 0.7,
  cloudOutSeconds: 0.9,
  /** the light stage's colours (the dark stage's under `dark`) */
  light: { base: [0.16, 0.17, 0.19], accent: [0.16, 0.66, 0.48], accent2: [0.3, 0.52, 0.72] },
  dark: { base: [0.88, 0.9, 0.94], accent: [0.5, 0.94, 0.77], accent2: [0.72, 0.78, 1.0] },
} as const;

/**
 * How many particles a character of this radius draws (the studio's `particleCount`).
 *
 * @param radius The bounds' longest half extent, metres.
 * @returns The count.
 */
export function particleCount(radius: number): number {
  const c = CLOUD.count;
  return Math.round(
    Math.max(c.min, Math.min(c.max, c.atUnit * Math.pow(Math.max(1e-3, radius), c.exponent))),
  );
}

export interface Particles {
  mesh: Mesh;
  /** seconds, the page's clock */
  time: UniformNode<'float', number>;
  /** how charged the cloud is, 0..1 (ease it toward CLOUD.energy's) */
  energy: UniformNode<'float', number>;
  /** how loud the cloud is, 0..1 */
  cloud: UniformNode<'float', number>;
  /** 1 while the particles fly onto the character (forming), 0 while the cloud waits */
  flying: UniformNode<'float', number>;
  /** 1 on a dark stage, 0 on a light one */
  dark: UniformNode<'float', number>;
  /** pixels a metre covers at one metre's depth, in CSS pixels (0.5 x the canvas's CSS height x the lens's y scale) */
  pxPerMetre: UniformNode<'float', number>;
  /** the drawing's pixel ratio */
  dpr: UniformNode<'float', number>;
}

/** Ashima's 3D simplex noise (MIT), the studio's `snoise`, in TSL. */
const mod289v3 = (x: V3): V3 => x.sub(floor(x.mul(1 / 289)).mul(289));
const mod289v4 = (x: V4): V4 => x.sub(floor(x.mul(1 / 289)).mul(289));
const permute = (x: V4): V4 => mod289v4(x.mul(34).add(1).mul(x));
const snoise = Fn(([v]: [V3]) => {
  const i = floor(v.add(dot(v, vec3(1 / 3)))).toVar();
  const x0 = v
    .sub(i)
    .add(dot(i, vec3(1 / 6)))
    .toVar();
  const g = step(x0.yzx, x0.xyz);
  const l = vec3(1).sub(g);
  const i1 = min(g.xyz, l.zxy).toVar();
  const i2 = max(g.xyz, l.zxy).toVar();
  const x1 = x0.sub(i1).add(1 / 6);
  const x2 = x0.sub(i2).add(1 / 3);
  const x3 = x0.sub(0.5);
  i.assign(mod289v3(i));
  const p = permute(
    permute(
      permute(vec4(i.z).add(vec4(0, i1.z, i2.z, 1)))
        .add(i.y)
        .add(vec4(0, i1.y, i2.y, 1)),
    )
      .add(i.x)
      .add(vec4(0, i1.x, i2.x, 1)),
  ).toVar();
  const ns = vec3(0.285714285714, -0.928571428571, 0.142857142857);
  const j = p.sub(floor(p.mul(ns.z.mul(ns.z))).mul(49)).toVar();
  const xq = floor(j.mul(ns.z)).toVar();
  const yq = floor(j.sub(xq.mul(7))).toVar();
  const xx = xq.mul(ns.x).add(ns.y).toVar();
  const yy = yq.mul(ns.x).add(ns.y).toVar();
  const h = vec4(1).sub(abs(xx)).sub(abs(yy)).toVar();
  const b0 = vec4(xx.xy, yy.xy);
  const b1 = vec4(xx.zw, yy.zw);
  const s0 = floor(b0).mul(2).add(1);
  const s1 = floor(b1).mul(2).add(1);
  const sh = step(h, vec4(0)).negate();
  const a0 = b0.xzyw.add(s0.xzyw.mul(sh.xxyy)).toVar();
  const a1 = b1.xzyw.add(s1.xzyw.mul(sh.zzww)).toVar();
  const p0 = vec3(a0.xy, h.x).toVar();
  const p1 = vec3(a0.zw, h.y).toVar();
  const p2 = vec3(a1.xy, h.z).toVar();
  const p3 = vec3(a1.zw, h.w).toVar();
  const norm = vec4(1.79284291400159).sub(
    vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)).mul(0.85373472095314),
  );
  p0.mulAssign(norm.x);
  p1.mulAssign(norm.y);
  p2.mulAssign(norm.z);
  p3.mulAssign(norm.w);
  const m = max(vec4(0.6).sub(vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3))), 0).toVar();
  m.assign(m.mul(m));
  return dot(m.mul(m), vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3))).mul(42);
});

/**
 * The cloud's homes, in the bounds' half extents, and each particle's four seeds: the studio's own cloud (the same
 * stream, 4242), made once.
 *
 * @returns Homes (x y z), seeds (4 a particle) and each particle's rank in the pairing order.
 */
function makeCloud(): { homes: Float32Array; seeds: Float32Array; rank: Uint32Array } {
  const max = CLOUD.count.max;
  const rand = stream(4242);
  const homes = new Float32Array(max * 3);
  const [sn, sh] = CLOUD.shape.shares;
  for (let i = 0; i < max; i += 1) {
    const u = rand() * 2 - 1;
    const az = rand() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const k = rand();
    const band = k < sn ? CLOUD.shape.nucleus : k < sn + sh ? CLOUD.shape.halo : CLOUD.shape.dust;
    const r =
      band[0] + (band[1] - band[0]) * Math.pow(rand(), k < sn ? 0.55 : k < sn + sh ? 1.4 : 1);
    homes[i * 3] = s * Math.cos(az) * r;
    homes[i * 3 + 1] = u * r * (k < sn ? 1 : CLOUD.shape.tall);
    homes[i * 3 + 2] = s * Math.sin(az) * r;
  }
  const order = byCell(max, (i) => cellOf(homes[i * 3], homes[i * 3 + 1] / 1.9, homes[i * 3 + 2]));
  const rank = new Uint32Array(max);
  for (let k = 0; k < max; k += 1) rank[order[k]] = k;
  const seeds = new Float32Array(max * 4);
  for (let i = 0; i < seeds.length; i += 1) seeds[i] = rand();
  return { homes, seeds, rank };
}

/**
 * Build the particles.
 *
 * @param targets The character's sampled points (x y z, its own space), in the pairing order (sample.ts).
 * @param colours Their colours, the file's own (sRGB) values.
 * @param centre The bounds' centre.
 * @param half The bounds' half extents.
 * @param u The forming's uniforms (the same the point hook reads).
 * @returns The mesh and what the page drives.
 */
export function createParticles(
  targets: Float32Array,
  colours: Float32Array,
  centre: Vector3,
  half: Vector3,
  u: FormingUniforms,
): Particles {
  const radius = Math.max(half.x, half.y, half.z);
  const count = particleCount(radius);
  const most = CLOUD.count.max;
  const { homes, seeds, rank } = makeCloud();
  // particle i takes the target at its own place in the pairing order (assign.ts)
  const n = targets.length / 3;
  const aTarget = new Float32Array(count * 3);
  const aColor = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const j = Math.min(n - 1, Math.floor((rank[i] * n) / most)) * 3;
    aTarget.set(targets.subarray(j, j + 3), i * 3);
    aColor.set(colours.subarray(j, j + 3), i * 3);
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute('aHome', new InstancedBufferAttribute(homes.subarray(0, count * 3), 3));
  geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds.subarray(0, count * 4), 4));
  geometry.setAttribute('aTarget', new InstancedBufferAttribute(aTarget, 3));
  geometry.setAttribute('aColor', new InstancedBufferAttribute(aColor, 3));
  geometry.instanceCount = count;

  const time = uniform(0);
  const energy = uniform(CLOUD.energy.download);
  const cloud = uniform(0);
  const flying = uniform(0);
  const dark = uniform(0);
  const pxPerMetre = uniform(1000);
  const dpr = uniform(1);
  const cCentre = uniform(centre.clone());
  const cHalf = uniform(half.clone());
  const sizeM =
    CLOUD.size.atUnit * Math.pow(Math.max(1e-3, radius), CLOUD.size.exponent) * CLOUD.size.subject;
  const theme = (k: 'base' | 'accent' | 'accent2'): V3 =>
    sRGBTransferEOTF(mix(vec3(...CLOUD.light[k]), vec3(...CLOUD.dark[k]), dark)) as unknown as V3;
  const vColor = varyingProperty('vec4', 'vParticleColor');
  const vSolid = varyingProperty('float', 'vParticleSolid');
  const vUv = varyingProperty('vec2', 'vParticleUv');
  const mixE = (range: readonly [number, number]): F =>
    mix(float(range[0]), float(range[1]), energy);

  const vertexNode = Fn(() => {
    const home = attribute('aHome', 'vec3') as unknown as V3;
    const seed = attribute('aSeed', 'vec4') as unknown as V4;
    const target = attribute('aTarget', 'vec3') as unknown as V3;
    const colour = attribute('aColor', 'vec3') as unknown as V3;
    const t = time;
    // ---- the free cloud: its home in the bounds, a slow differential spin, organic drift, breathing
    const unit = home.toVar();
    const rr = length(unit);
    const spin = t.mul(mixE(CLOUD.spin)).mul(float(1.35).sub(clamp(rr.div(1.9), 0, 1)));
    const cs = cos(spin);
    const sn = sin(spin);
    unit.assign(
      vec3(cs.mul(unit.x).sub(sn.mul(unit.z)), unit.y, sn.mul(unit.x).add(cs.mul(unit.z))),
    );
    const outward = normalize(unit.add(vec3(0, 0.0001, 0)));
    const tv = t.mul(mixE(CLOUD.drift.tempo));
    const q = unit.mul(CLOUD.drift.freq).add(seed.x.mul(0.37)).toVar();
    const drift = vec3(
      snoise(q.add(vec3(tv, 0, 0))),
      snoise(q.add(vec3(float(0), tv, float(31)))),
      snoise(q.add(vec3(float(71), float(0), tv))),
    );
    unit.addAssign(drift.mul(mixE(CLOUD.drift.amp)));
    unit.mulAssign(
      sin(t.mul(0.7).add(seed.y.mul(0.6)))
        .mul(0.035)
        .add(1),
    );
    // a pulse ring rolling outwards from the heart, faster while charged
    const w = fract(t.mul(mixE(CLOUD.pulse.rate)));
    const ring = exp(pow(rr.sub(w.mul(1.7)).mul(CLOUD.pulse.width), 2).negate()).mul(w.oneMinus());
    unit.addAssign(outward.mul(ring).mul(CLOUD.pulse.push));
    const p = cCentre.add(unit.mul(cHalf));
    const pulse = sin(t.mul(seed.y.mul(1.7).add(0.9)).add(seed.x.mul(6.2832)))
      .mul(0.5)
      .add(0.5);

    // ---- onto its point: a curved flight that lands when the point hook lets that point in
    const land = landing(target, u);
    const x = smoothstep(land.sub(FORMING.travel).sub(seed.w.mul(0.08)), land, u.progress);
    const eased = x
      .lessThan(0.5)
      .select(x.mul(x).mul(x).mul(4), float(1).sub(pow(x.mul(-2).add(2), 3).div(2)));
    const e = eased.mul(flying);
    const gone = smoothstep(
      land.sub(FORMING.particleFade.before),
      land.add(FORMING.particleFade.after),
      u.progress,
    ).mul(flying);
    const dir = target.sub(p);
    const len = length(dir);
    const side = cross(normalize(dir.add(vec3(0, 0, 0.0001))), vec3(0, 1, 0));
    const ctrl = p
      .add(dir.mul(0.5))
      .add(side.mul(seed.z.sub(0.5).mul(0.5).mul(len)))
      .add(vec3(0, seed.y.mul(0.12).mul(len), 0));
    const pos = mix(mix(p, ctrl, e), mix(ctrl, target, e), e);

    // ---- size: metres from the character's size, clamped to pixels; sparkles, the ring and the heartbeat swell it
    const kind = seed.z;
    const sz = kind
      .lessThan(0.12)
      .select(float(1.65), kind.greaterThan(0.78).select(float(0.6), float(1)))
      .toVar();
    sz.mulAssign(seed.y.mul(0.4).add(0.8));
    sz.mulAssign(pulse.mul(0.3).add(0.85));
    const beat = pow(max(sin(t.mul(2.4)), 0), 10)
      .mul(energy)
      .mul(0.6);
    const spark = pow(max(sin(t.mul(seed.y.mul(2.6).add(1.2)).add(seed.x.mul(6.2832))), 0), 28).mul(
      step(0.5, seed.w),
    );
    sz.mulAssign(float(1).add(beat).add(ring.mul(0.9)).add(spark.mul(1.8)));
    sz.assign(mix(sz, step(0.9, seed.x).mul(0.25).add(1), e));
    const mv = modelViewMatrix.mul(vec4(pos, 1)).toVar();
    const depth = max(mv.z.negate(), 0.05);
    const wantPx = clamp(
      sz.mul(sizeM).mul(pxPerMetre).div(depth),
      CLOUD.size.px[0],
      spark.add(1).mul(CLOUD.size.px[1]),
    )
      .mul(1.8)
      .mul(dpr);
    const px = max(wantPx, 1);
    const fineLight = wantPx
      .div(px)
      .mul(wantPx.div(px))
      .mul(mix(0.8, 1, smoothstep(1, 3, wantPx)));

    // ---- colour: a gradient per theme while free, the point's own colour as it lands
    const g1 = smoothstep(0.3, 0.95, seed.x);
    const idle = mix(theme('base'), theme('accent'), g1).toVar();
    idle.assign(
      mix(
        idle,
        theme('accent2'),
        smoothstep(0.55, 1, seed.w).mul(
          sin(t.mul(0.45).add(seed.y.mul(6.2832)))
            .mul(0.5)
            .add(0.5),
        ),
      ),
    );
    idle.assign(mix(idle, theme('accent'), ring.mul(0.8)));
    idle.assign(mix(idle, mix(theme('accent'), vec3(1), dark), spark));
    const idleA = float(0.5)
      .add(dark.mul(0.25))
      .mul(seed.y.mul(0.3).add(0.7))
      .mul(pulse.mul(0.28).add(0.72))
      .add(spark.mul(0.45))
      .add(ring.mul(0.35))
      .mul(kind.greaterThan(0.78).select(float(0.55), float(1)))
      .mul(cloud);
    // the point's own colour, lifted a touch toward light so a swarm of them glimmers rather than muddies
    const formed = sRGBTransferEOTF(
      mix(
        colour,
        vec3(1),
        sin(t.mul(3).add(seed.x.mul(6.2832)))
          .mul(0.05)
          .add(0.1),
      ),
    ) as unknown as V3;
    const a = mix(idleA, float(0.95), e).mul(gone.oneMinus());
    vColor.assign(vec4(mix(idle, formed, e), a.mul(fineLight)));
    vSolid.assign(e);
    // a one-pixel particle is all core, as the studio's one-pixel point sprite is (its pixel sits at the sprite's
    // centre): the quad covers one pixel wherever it falls, so its corner must not read as the sprite's soft edge
    vUv.assign(vec2(positionGeometry.x, positionGeometry.y.negate()).mul(smoothstep(1.2, 2, px)));
    const halfMetres = px.mul(0.5).mul(depth).div(pxPerMetre.mul(dpr));
    return cameraProjectionMatrix.mul(mv.add(vec4(positionGeometry.xy.mul(halfMetres), 0, 0)));
  })();

  // a lit, translucent sphere with a soft edge and a faint halo, not a flat disc (the studio's particle)
  const fragmentNode = Fn(() => {
    const c = vUv as unknown as Node<'vec2'>;
    const d = length(c);
    const cd = d.div(0.55);
    const z = sqrt(max(cd.mul(cd).oneMinus(), 0));
    const core = smoothstep(1, 0.55, cd);
    const halo = smoothstep(1, 0, d).mul(float(0.16).sub(vSolid.mul(0.06)));
    const nrm = normalize(vec3(c.div(0.55), z.add(0.001)));
    const lit = max(dot(nrm, normalize(vec3(-0.35, 0.55, 0.75))), 0)
      .mul(0.4)
      .add(0.6);
    const spec = pow(max(dot(nrm, normalize(vec3(-0.5, 0.7, 0.6))), 0), 14).mul(
      float(0.45).sub(vSolid.mul(0.38)),
    );
    const rim = pow(z.oneMinus(), 2);
    const a = core
      .mul(float(0.9).sub(rim.mul(0.35)))
      .add(halo)
      .mul(vColor.a);
    If(a.lessThan(0.003), () => {
      Discard();
    });
    return vec4(vColor.rgb.mul(lit).add(spec).add(vColor.rgb.mul(rim).mul(0.35)), a);
  })();

  const material = new NodeMaterial();
  material.vertexNode = vertexNode;
  material.colorNode = fragmentNode;
  material.transparent = true;
  material.depthWrite = false;
  // the studio draws its particles on a canvas over the character's: always over, never hidden by her
  material.depthTest = false;
  material.blending = NormalBlending;
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2000;
  mesh.name = 'forming-particles';
  return { mesh, time, energy, cloud, flying, dark, pxPerMetre, dpr };
}
