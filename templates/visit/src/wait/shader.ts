/**
 * THE PARTICLES' SHADER, the Gameable studio's own: carried over byte for byte from the Gameable studio's
 * stage (NOISE, VERT, FRAG and ARRIVAL_GLSL), by a script (never retyped), so this page's wait is the stage's and not a drawing like it. The
 * numbers it is written with are src/wait/numbers.ts, which carries the studio's. To change the look, change the
 * studio's files and carry them over again.
 *
 * Drawn here with plain WebGL (src/wait/drawer.ts): the three lines three.js adds for its own shader materials (the
 * precision, `position`, the two camera matrices) are `VERTEX_HEAD` and `FRAGMENT_HEAD` below. A place's rules (keeping
 * clear of its character, the soft oval) stay in the text and are never switched on.
 */
import { MATERIALISE } from './numbers';

const M = MATERIALISE;
const f = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));

/** Where in the noise the order's patches are read, and how the bunched sum is spread (the studio's arrival.ts). */
export const PATCH_AT = [11.3, 14.803, 8.701] as const;
export const SPREAD = { mid: 0.53, gain: 13.5 } as const;

// Ashima 3D simplex noise (MIT): the organic drift
const NOISE = /* glsl */ `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}
`;

/** When a point of the figure lands, 0 first .. 1 last: soft patches from the heart outward, never a wipe. */
const ARRIVAL_GLSL = /* glsl */ `
float gmMatHash(vec3 p) {
    p = fract(p * vec3(443.897, 441.423, 437.195));
    p += dot(p, p.yzx + 19.19);
    return fract((p.x + p.y) * p.z);
}
float gmMatNoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = mix(mix(gmMatHash(i), gmMatHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(gmMatHash(i + vec3(0.0, 1.0, 0.0)), gmMatHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y);
    float b = mix(mix(gmMatHash(i + vec3(0.0, 0.0, 1.0)), gmMatHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(gmMatHash(i + vec3(0.0, 1.0, 1.0)), gmMatHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y);
    return mix(a, b, f.z);
}
// p: object space, centred on the bounds, in radii; rim: 0 at the heart .. 1 at the rim of the bounds. 0 lands first, 1 last
float gmMatArrival(vec3 p, float rim) {
    float n1 = gmMatNoise(p * ${f(M.order.patchFreq)} + vec3(${f(PATCH_AT[0])}, ${f(PATCH_AT[1])}, ${f(PATCH_AT[2])}));
    float n2 = gmMatNoise(p * ${f(M.order.fineFreq)} + 47.1);
    float own = gmMatHash(p * 91.7 + 0.37);
    float r = clamp(rim, 0.0, 1.0);
    float raw = ${f(M.order.patch)} * n1 + ${f(M.order.fine)} * n2 + ${f(M.order.own)} * own + ${f(M.order.radial)} * r;
    return 1.0 / (1.0 + exp(-(raw - ${f(SPREAD.mid)}) * ${f(SPREAD.gain)}));
}
float gmMatLandsAt(float a) {
    return mix(${f(M.land[0])}, ${f(M.land[1])}, a);
}
`;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uEnergy;
uniform float uProgress;
uniform float uCloud;
uniform float uAlpha;
uniform float uGather;
uniform float uHasTargets;
uniform float uWhole;
uniform vec3 uCentre;
uniform vec3 uHalf;
uniform float uRadius;
uniform mat4 uObject;
uniform vec4 uBox;
uniform vec3 uInvHalf;
uniform float uSize;
uniform vec2 uPx;
uniform float uDpr;
uniform float uPxPerMetre;
uniform vec3 uBase;
uniform vec3 uAccent;
uniform vec3 uAccent2;
uniform float uDark;
uniform vec3 uClearA;
uniform vec3 uClearB;
uniform float uClearR;
uniform vec4 uOval;
uniform vec4 uOvalLens;
uniform float uOvalInner;
uniform vec4 uStream;
uniform vec4 uStreamK;
uniform vec4 uLoose;
attribute vec3 aTarget;
attribute vec3 aColor;
attribute vec4 aSeed;
varying vec4 vColor;
varying float vSolid;
${ARRIVAL_GLSL}
float easeInOut(float x) { return x < 0.5 ? 4.0 * x * x * x : 1.0 - pow(-2.0 * x + 2.0, 3.0) / 2.0; }

void main() {
  float t = uTime;
  // ---- the free cloud: its home in the slot's bounds, a slow differential spin, organic drift, breathing
  vec3 unit = position * mix(1.0, 0.6, uGather);
  float rr = length(unit);
  float spin = t * mix(${f(M.spin[0])}, ${f(M.spin[1])}, uEnergy) * (1.35 - clamp(rr / 1.9, 0.0, 1.0));
  float cs = cos(spin);
  float sn = sin(spin);
  unit.xz = vec2(cs * unit.x - sn * unit.z, sn * unit.x + cs * unit.z);
  vec3 outward = normalize(unit + vec3(0.0, 0.0001, 0.0));
  float tv = t * mix(${f(M.drift.tempo[0])}, ${f(M.drift.tempo[1])}, uEnergy);
  vec3 q = unit * ${f(M.drift.freq)} + aSeed.x * 0.37;
  vec3 drift = vec3(snoise(q + vec3(tv, 0.0, 0.0)), snoise(q + vec3(0.0, tv, 31.0)), snoise(q + vec3(71.0, 0.0, tv)));
  unit += drift * mix(${f(M.drift.amp[0])}, ${f(M.drift.amp[1])}, uEnergy);
  unit *= 1.0 + 0.035 * sin(t * 0.7 + aSeed.y * 0.6);
  // a pulse ring rolling outwards from the heart, faster while charged
  float w = fract(t * mix(${f(M.pulse.rate[0])}, ${f(M.pulse.rate[1])}, uEnergy));
  float ring = exp(-pow((rr - w * 1.7) * ${f(M.pulse.width)}, 2.0)) * (1.0 - w);
  unit += outward * ring * ${f(M.pulse.push)};
  vec3 p = uCentre + unit * uHalf;
  float pulse = 0.5 + 0.5 * sin(t * (0.9 + 1.7 * aSeed.y) + aSeed.x * 6.2832);

  // ---- onto its gaussian: a curved flight that lands when the splat's shader lets that gaussian in
  float e = 0.0;
  float gone = 0.0;
  vec3 pos = p;
  // the lower body as points (stage.ts StreamBand): how much this particle is one of them, where it is in its fall
  float streaming = 0.0;
  float sLife = 0.0;
  float sDepth = 0.0;
  // a particle of a loose shape still out in the cloud (uLoose): 0 .. 1
  float sFree = 0.0;
  if (uHasTargets > 0.5) {
    vec3 d = aTarget - uBox.xyz;
    float land = gmMatLandsAt(gmMatArrival(d * uBox.w, length(d * uInvHalf)));
    e = easeInOut(smoothstep(land - ${f(M.travel)} - 0.08 * aSeed.w, land, uProgress));
    gone = smoothstep(land - ${f(M.particleFade.before)}, land + ${f(M.particleFade.after)}, uProgress);
    vec3 target = (uObject * vec4(aTarget, 1.0)).xyz;
    bool inBand = uStream.x > 0.5 && aSeed.w < uStreamK.x && target.y < uStream.y + uStream.z;
    // THE SHAPE KEPT LOOSE (stage.ts StreamBand loose, engine/engineShape.ts): where a particle of the shape stands, and
    // flies to: its place moved by a slow drift of the space round it (neighbours together, so the figure breathes and
    // flows rather than shimmers) and its own breath, or, for a share of them, out in the cloud about the figure still
    vec3 stand = target;
    if (inBand && uLoose.x > 0.0) {
      vec3 lq = target * 2.3 + aSeed.xyz * 0.6;
      float lt = t * uLoose.z;
      vec3 sway = vec3(snoise(lq + vec3(lt, 0.0, 0.0)), snoise(lq + vec3(0.0, lt, 23.0)), snoise(lq + vec3(57.0, 0.0, lt)));
      stand += sway * uLoose.x * (0.55 + 0.45 * aSeed.y) + outward * (pulse - 0.5) * uLoose.x * 0.35;
      sFree = step(0.0001, uLoose.y) * (1.0 - smoothstep(uLoose.y - 0.05, uLoose.y + 0.05, fract(aSeed.w * 5.37 + aSeed.x * 0.73)));
      stand = mix(stand, p, sFree * (0.5 + 0.5 * aSeed.z));
    }
    vec3 dir = stand - p;
    float len = length(dir);
    vec3 side = cross(normalize(dir + vec3(0.0, 0.0, 0.0001)), vec3(0.0, 1.0, 0.0));
    vec3 ctrl = p + dir * 0.5 + side * (aSeed.z - 0.5) * 0.5 * len + vec3(0.0, 0.12 * aSeed.y * len, 0.0);
    pos = mix(mix(p, ctrl, e), mix(ctrl, stand, e), e);
    // a particle whose gaussian lies below the band keeps standing in for it once it has landed (the gaussian is not
    // drawn there: glsl.ts gmBand): dense by the body, it streams gently downward and thins, over and over
    if (inBand) {
      float below = smoothstep(uStream.y + uStream.z, uStream.y - uStream.z, target.y);
      float landed = smoothstep(land, land + 0.03, uProgress);
      sLife = fract(t * (0.12 + 0.16 * aSeed.y) + aSeed.x);
      sDepth = clamp((uStream.y - target.y) / max(uStreamK.y, 0.01), 0.0, 1.0);
      float fall = pow(sLife, 1.35) * uStreamK.y * (0.25 + sDepth);
      float bow = sin(sLife * 3.14159) * (aSeed.z - 0.5) * 0.16 * uStreamK.y * sDepth + sin(t * (0.6 + 1.2 * aSeed.y) + aSeed.x * 6.2832) * 0.004;
      vec3 spos = stand + vec3(bow, -fall, 0.0);
      streaming = landed * below;
      pos = mix(pos, spos, streaming);
    }
  } else {
    // nothing to land on (a packed file): the cloud lets go as the object fades in
    gone = smoothstep(0.1, 0.7, uProgress);
  }

  // ---- size: metres from the object's size, clamped to pixels; sparkles, the ring and the heartbeat swell it
  float kind = aSeed.z;
  float sz = kind < 0.12 ? 1.65 : (kind > 0.78 ? 0.6 : 1.0);
  sz *= 0.8 + 0.4 * aSeed.y;
  sz *= 0.85 + 0.3 * pulse;
  float beat = pow(max(sin(t * 2.4), 0.0), 10.0) * uEnergy * 0.6;
  float spark = pow(max(sin(t * (1.2 + 2.6 * aSeed.y) + aSeed.x * 6.2832), 0.0), 28.0) * step(0.5, aSeed.w);
  sz *= 1.0 + beat + ring * 0.9 + spark * 1.8;
  sz = mix(sz, 1.0 + 0.25 * step(0.9, aSeed.x), e);
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  float depth = max(-mv.z, 0.05);
  // fine particles: most are under a pixel across. A point cannot be drawn smaller than a pixel, so one that should be
  // is drawn AS a pixel with its light scaled by the area it should have had; and a one-pixel point is all core (the
  // sprite's soft edge and halo need a few pixels to exist), so it carries about the sprite's mean light, not its peak.
  // (0.8: measured on Home's waiting cloud in light, the mist at the sprite's true mean, 0.34, put 0.6 of the ink of the
  // old dots on the page and read fainter still; at 0.8 it puts 1.2 of it: never less full than it was)
  float wantPx = clamp(sz * uSize * uPxPerMetre / depth, uPx.x, uPx.y * (1.0 + spark)) * 1.8 * uDpr;
  wantPx *= mix(1.0, uStreamK.z, streaming); // the streaming points a touch bigger than the flying ones
  gl_PointSize = max(wantPx, 1.0);
  float fineLight = (wantPx / gl_PointSize) * (wantPx / gl_PointSize) * mix(0.8, 1.0, smoothstep(1.0, 3.0, wantPx));

  // ---- colour: a gradient per theme while free, the splat's own colour as it lands
  float g1 = smoothstep(0.30, 0.95, aSeed.x);
  vec3 idle = mix(uBase, uAccent, g1);
  idle = mix(idle, uAccent2, smoothstep(0.55, 1.0, aSeed.w) * (0.5 + 0.5 * sin(t * 0.45 + aSeed.y * 6.2832)));
  idle = mix(idle, uAccent, ring * 0.8);
  idle = mix(idle, mix(uAccent, vec3(1.0), uDark), spark);
  float idleA = (0.50 + 0.25 * uDark) * (0.7 + 0.3 * aSeed.y) * (0.72 + 0.28 * pulse) + spark * 0.45 + ring * 0.35;
  idleA *= kind > 0.78 ? 0.55 : 1.0;
  idleA *= uCloud * uAlpha;
  // the splat's own colour, lifted a touch toward light so a swarm of them glimmers rather than muddies
  vec3 formed = mix(aColor, vec3(1.0), 0.1 + 0.05 * sin(t * 3.0 + aSeed.x * 6.2832));
  vec3 col = mix(idle, formed, e);
  float a = mix(idleA, 0.95 * uAlpha, e) * (1.0 - gone);
  // a character's own points come in whole, together (config.ts whole): its particles give way to them as they come, so
  // none is left lying over a face that is already there (uWhole: how much of the character is drawn, 0 for a place)
  a *= 1.0 - uWhole;
  if (streaming > 0.0) {
    // in its own colour, fading as it falls, denser near the body, and gone before the page's foot (uStream.w: the
    // picture's height at which nothing is left, -1 .. 1)
    float sa = (1.0 - sDepth * 0.3) * pow(1.0 - sLife, 0.9) * smoothstep(uStream.w, uStream.w + 0.16, gl_Position.y / gl_Position.w);
    a = mix(a, uAlpha * sa, streaming);
    // (one still out in the cloud keeps some of the cloud's own colour: it becomes the character's as it joins)
    col = mix(col, mix(aColor, idle, sFree * 0.55), streaming);
  }

  // ---- a surround keeps clear of its subject: nothing in front of it, nothing over its silhouette
  if (uClearR > 0.0) {
    // on the screen (view space over depth): how far the particle is from the subject's axis, against the subject's
    // own width there. Over it, in front or behind, it fades out: the three canvas has no depth of the splat's
    vec2 p2 = mv.xy / depth;
    vec2 a2 = uClearA.xy / max(-uClearA.z, 0.05);
    vec2 b2 = uClearB.xy / max(-uClearB.z, 0.05);
    vec2 ab = b2 - a2;
    float along = clamp(dot(p2 - a2, ab) / max(dot(ab, ab), 1e-8), 0.0, 1.0);
    float miss = length(p2 - (a2 + ab * along));
    float subjectDepth = max(-mix(uClearA.z, uClearB.z, along), 0.05);
    float r2 = uClearR / subjectDepth;
    a *= smoothstep(r2 * ${f(M.occlude.radius)}, r2 * ${f(M.occlude.radius * (1 + M.occlude.feather))}, miss);
    // and nothing of the surround is drawn nearer the camera than the subject
    a *= smoothstep(subjectDepth - ${f(M.occlude.nearMetres[0])}, subjectDepth - ${f(M.occlude.nearMetres[1])}, depth);
  }
  if (uOval.x > 0.0) {
    // a surround lives inside the same soft oval its splat fades in (envFadeSoft.ts): never over the page's own words
    vec2 s = vec2(mv.x * uOvalLens.x, mv.y * uOvalLens.y) / depth - uOvalLens.zw;
    float od = length(vec2(s.x / uOval.x, s.y / (s.y >= 0.0 ? uOval.y : uOval.z)));
    float ot = clamp((od - uOvalInner) / (1.0 - uOvalInner), 0.0, 1.0);
    a *= 1.0 - ot * ot * (3.0 - 2.0 * ot);
  }
  vColor = vec4(col, a * fineLight);
  vSolid = e;
}
`;

// a lit, translucent sphere with a soft edge and a faint halo, not a flat disc
const FRAG = /* glsl */ `
varying vec4 vColor;
varying float vSolid;
void main() {
  vec2 c = (gl_PointCoord - 0.5) * 2.0;
  float d = length(c);
  float cd = d / 0.55;
  float z = sqrt(max(0.0, 1.0 - cd * cd));
  float core = smoothstep(1.0, 0.55, cd);
  float halo = smoothstep(1.0, 0.0, d) * (0.16 - 0.06 * vSolid);
  vec3 n = normalize(vec3(c / 0.55, z + 0.001));
  float lit = 0.6 + 0.4 * max(0.0, dot(n, normalize(vec3(-0.35, 0.55, 0.75))));
  float spec = pow(max(0.0, dot(n, normalize(vec3(-0.5, 0.7, 0.6)))), 14.0) * (0.45 - 0.38 * vSolid);
  float rim = pow(1.0 - z, 2.0);
  vec3 col = vColor.rgb * lit + spec + vColor.rgb * rim * 0.35;
  float a = (core * (0.9 - 0.35 * rim) + halo) * vColor.a;
  if (a < 0.003) discard;
  gl_FragColor = vec4(col * a, a);
}
`;

/** What three.js puts before a shader material's own text. */
const VERTEX_HEAD = /* glsl */ `
precision highp float;
attribute vec3 position;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
`;
const FRAGMENT_HEAD = /* glsl */ `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

/** The vertex shader, whole. */
export const VERTEX = VERTEX_HEAD + NOISE + VERT;
/** The fragment shader, whole. */
export const FRAGMENT = FRAGMENT_HEAD + FRAG;
