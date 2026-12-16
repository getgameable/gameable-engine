/**
 * Types for the fork in `AnimatedGaussianSplat.js`.
 *
 * Hand-written, because the fork is verbatim upstream JavaScript plus marked insertions and
 * must not gain a single character of TypeScript. The shape below is `@types/three`'s
 * `GaussianSplat` declaration plus the fork's additions; it deliberately does not `extends`
 * that declaration, because dynamic mode widens `splatGeometry` to `BufferGeometry | null`,
 * which is not a legal property override.
 *
 * Every edit's number here is the fork's (`UPSTREAM.md`).
 */
import type {
  AmbientLight,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Camera,
  DepthTexture,
  DirectionalLight,
  HemisphereLight,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  Node,
  NodeMaterial,
  PointLight,
  Renderer,
  Sphere,
  SpotLight,
  StorageBufferAttribute,
  Vector3,
  Vector4,
} from 'three/webgpu';

/**
 * How each point is drawn (fork edits 18, 21, 26 and 27): three's point (`'engine'`), the Gameable
 * studio's kernel (`'studio'`), the studio's whole opacity on three's point (`'full-opacity'`), the
 * training renderer's box (`'trained'`, the align lab's measuring switch only) or the engine's point
 * while small on screen and the studio's once large (`'size-aware'`, every character's default
 * look).
 */
export type SplatPointShape = 'engine' | 'studio' | 'full-opacity' | 'trained' | 'size-aware';

/**
 * Where an sRGB splat's points add up (fork edits 20 and 22): in the sRGB pass only (`'pass'`, the
 * default: encoded back to the file's sRGB while `srgbOutput` is 1, drawn nowhere else), on the core's
 * splat layer (`'file'`: encoded back always, the layer's depth written beside the colour) or in linear
 * light wherever the splat is drawn (`'linear'`).
 */
export type SplatBlendSpace = 'pass' | 'file' | 'linear';

/** What a point hook is given for each point (fork edit 23). All are TSL nodes. */
export interface SplatPointInputs {
  /** The point's slot in the splat (uint). */
  index: Node;
  /** Where it stands now, in the splat's own space (vec3). */
  center: Node;
  /** Its rest place (vec3): `center` again unless the producer filled `ensureRestPoints()`. */
  restCenter: Node;
  /** Its group (uint): for a studio character, the joint that carries most of it; 0 without rest points. */
  group: Node;
  /** Its colour before any lighting, in the file's own space (vec3). */
  color: Node;
}

/** What a point hook may return for each point (fork edit 23); every field optional. All are TSL nodes. */
export interface SplatPointChange {
  /** Added to its centre, the splat's own space (vec3). */
  offset?: Node;
  /** Times its size (float). */
  scale?: Node;
  /** Added to its colour, the file's own space (vec3 or float). */
  brightness?: Node;
  /** Times its opacity (float). */
  opacity?: Node;
  /**
   * A screen blur, px^2 (float), added along both screen axes of the point's projected footprint before the point
   * shape's own blur (fork edit 47): a lens's circle of confusion drawn in the vertex stage. The main draw only.
   */
  screenVariance?: Node;
  /** With `screenVariance`: the opacity times (det before / det after)^(power / 2) (float; 0 keeps the opacity). */
  screenDimPower?: Node;
}

/** A per-point hook: builds, from each point's inputs, what to change about it (fork edit 23). */
export type SplatPointHook = (point: SplatPointInputs) => SplatPointChange;

/** Optional diffuse environment and point lighting mixed with captured Gaussian radiance. */
export interface SplatEnvironmentLighting {
  /** Nine RGB radiance SH coefficients, in three's SphericalHarmonics3 world-space order. */
  radianceSH: ReadonlyArray<readonly [number, number, number]>;
  /** Weight of captured radiance. Defaults to 0. */
  emissionWeight?: number;
  /** Weight of Lambert diffuse lighting. Defaults to 1. */
  diffuseWeight?: number;
  /** Object-space interior point used to orient covariance-derived normals. Defaults to origin. */
  interiorPoint?: readonly [number, number, number];
  /** Colour space of the source splat colours. Defaults to 'srgb'. */
  inputColorSpace?: 'srgb' | 'linear';
  /** Host-owned point lights sampled per render (max 16). */
  pointLights?: readonly PointLight[];
  /** Allow lighting on both faces when normal orientation is unreliable. Defaults to false. */
  twoSided?: boolean;
  /** Scale the two-sided back-face wrap-around strength. Defaults to 1. */
  pointLightSoftness?: number;
  /**
   * Host-owned far lights sampled per render (max 4): each lights from `position` toward
   * `target`. The first is the key: when the splat receives a shadow, the shadow darkens the
   * key's share alone, never the surrounding light or the lamps.
   */
  directionalLights?: readonly DirectionalLight[];
  /**
   * Host-owned spot lights sampled per render (max 4): a lamp with three's cone (`angle`,
   * `penumbra`), aimed from `position` toward `target`. Wrapped and softened as the lamps are.
   */
  spotLights?: readonly SpotLight[];
  /**
   * Host-owned sky lights sampled per render (max 4): the ground colour below blending to the sky
   * colour above, as three's own `HemisphereLight` lights a mesh.
   */
  hemisphereLights?: readonly HemisphereLight[];
  /** Host-owned fill lights sampled per render (max 4): colour times intensity, everywhere. */
  ambientLights?: readonly AmbientLight[];
  /**
   * How far the light wraps past the edge of a surface, 0 (a hard Lambert edge) to 1. About 0.3
   * suits skin and cloth. Applies to the far lights, the lamps and the spots. Defaults to 0;
   * `setLightingWeights` changes it live.
   */
  wrap?: number;
  /** `'normals'` draws each gaussian's surface direction as a colour, for checking. */
  debug?: 'normals';
}

/** A baked lighting as the card takes it (fork edit 42): three log2 bytes a gaussian. */
export interface SplatBakedLightingCodes {
  /** Three bytes a gaussian, red, green, blue, in the splat's storage order. */
  readonly rgb: Uint8Array;
  /** Stops (log2 of the multiplier) byte 0 means. */
  readonly minStops: number;
  /** Stops byte 255 means. */
  readonly maxStops: number;
}

/** The lighting mix `setLightingWeights` changes live; an omitted value keeps its own. */
export type SplatLightingWeights = Partial<
  Pick<SplatEnvironmentLighting, 'emissionWeight' | 'diffuseWeight' | 'wrap'>
>;

/** Numbers a shadow receiver reads every render (fork edit 16). Mutate them; nothing rebuilds. */
export interface SplatShadowParams {
  /** How dark full shadow is, 0 to 1. */
  strength: number;
  /** Depth bias in the map's 0..1 depth units. */
  bias: number;
  /**
   * How many of `tiles` are live: 1 (the default) covers the whole map with the first; 2 to 4 lay
   * them out as a 2 x 2 atlas.
   */
  tileCount?: number;
  /** How dark the contact shadow under a foot is, 0 to 1. */
  contactStrength?: number;
  /** How many of `contacts` are live this frame. */
  contactCount?: number;
  /** Contact shadow radius in metres. Defaults to 0.18. */
  contactRadius?: number;
}

/** A key light's shadow as a splat (or a mesh) receives it (fork edit 16). */
export interface SplatShadowReceiverOptions {
  /** The key light's depth map, or null for the contact shadow alone. */
  map: DepthTexture | null;
  /** World to the light's clip space, depth 0..1; the owner keeps it current. */
  matrix?: Matrix4;
  /**
   * Instead of `matrix`: one to four light cameras sharing the map as an atlas, each world to its
   * own clip space; `params.tileCount` says how many are live. A point reads the first live tile
   * that holds it. The owner keeps them current.
   */
  tiles?: Matrix4[];
  /** The map's size in texels. */
  size?: number;
  /** The filter: flat `[dx, dy, weight, ...]` in texels, weights summing to 1. */
  taps?: readonly number[];
  /** Read every render. Needed with a `map`; defaults to no shadow without one. */
  params?: SplatShadowParams;
  /** One to sixteen floor points under the feet (xyz, weight in w), read every render. */
  contacts?: Vector4[] | null;
  /**
   * Read the shadow at each corner of a point's square instead of once at its centre, so it
   * changes smoothly across a large point (fork edit 38). For a place, whose points are
   * centimetres across; a character's points are too small to need it. Defaults to false.
   */
  spread?: boolean;
  /**
   * Placed shadow sources (fork edit 43): their own atlas, each darkening the whole colour
   * (they add no light), with or without the key light's `map`.
   */
  sources?: SplatShadowSourceReceiver | null;
}

/** Tiles in a shadow-source atlas at most: a spot or a sun takes one, a point six (fork edit 43). */
export const SHADOW_SOURCE_TILES: 16;

/**
 * Placed shadow sources as a receiver reads them (fork edit 43). The arrays are
 * {@link SHADOW_SOURCE_TILES} long; the owner keeps their contents and `live` current, and they
 * are read every render.
 */
export interface SplatShadowSourceReceiver {
  /** The atlas: `live.grid` x `live.grid` tiles, each with a one-texel gutter when more than one. */
  map: DepthTexture;
  /** The atlas's texels per side. */
  size: number;
  /** The filter: flat `[dx, dy, weight, ...]` in texels, weights summing to 1. */
  taps: readonly number[];
  /** The filter when this receiver reads more than two tiles. Defaults to `taps`. */
  smallTaps?: readonly number[];
  /** World to each tile's clip space, depth 0..1. */
  tiles: Matrix4[];
  /** Each tile's `(strength 0..1, bias in world units, softness 0..1, point face 0..5 or -1)`. */
  params: Vector4[];
  /** Each tile's source: `(position, range)`, or for a sun `(the way its shadows fall, 0)`. */
  at: Vector4[];
  /** Each tile's cone: `(a spot's axis, cos of its half-angle)`, or `w` -2 for none. */
  cones: Vector4[];
  /** How many tiles are live (the first ones), and the atlas's grid side, 1 to 4. */
  live: { count: number; grid: number };
  /**
   * The live tiles this receiver reads: `count` of them from `first`, so a place takes only its
   * own sources from an atlas it shares. Every live tile when omitted. The owner keeps it current.
   */
  span?: { first: number; count: number };
}

/**
 * The factor a colour keeps at a world point under placed shadow sources (fork edit 43).
 *
 * @param worldPosition A vec3 node in world space.
 * @param sources A receiver's built shadow sources.
 * @returns A float node, 1 where nothing is shaded.
 */
export function sourceShadowFactorAt(worldPosition: Node, sources: unknown): Node<'float'>;

/** The uniforms of one receiver, for {@link shadowFactorAt}. Opaque. */
export interface SplatShadowReceiver {
  readonly map: DepthTexture | null;
}

/**
 * Check a receiver's options and build its uniforms (shared by `setShadowReceiver` and meshes).
 *
 * @param options The receiver.
 * @returns The uniforms.
 */
export function createShadowReceiver(options: SplatShadowReceiverOptions): SplatShadowReceiver;

/**
 * The factor a colour keeps at a world point under the receiver's shadows (a float node).
 *
 * @param worldPosition A vec3 node in world space.
 * @param receiver From {@link createShadowReceiver}.
 * @returns A float node, 1 where fully lit.
 */
export function shadowFactorAt(worldPosition: Node, receiver: SplatShadowReceiver): Node<'float'>;

/** What a gaussian source's builder is given (fork edit 28). */
export interface SplatGaussianSourceInputs {
  /** The gaussian's slot, a uint node. */
  readonly index: Node;
  /** The camera in the splat's own space, a vec3 uniform node (upstream's, kept current each render). */
  readonly localCameraPosition: Node;
}

/** What a gaussian source's builder returns (fork edit 28): the buffers' own layout, as nodes. */
export interface SplatGaussianSourceOutputs {
  /** vec3, the centre in the splat's own space. */
  readonly center: Node;
  /** vec4 `(c00, c01, c02, c11)`. */
  readonly covA: Node;
  /** vec4 `(c12, c22, 0, 0)`. */
  readonly covB: Node;
  /** vec4 `(r, g, b, opacity)` in the colour buffer's convention, the harmonics already added. */
  readonly color: Node;
}

/** A gaussian source (fork edit 28): builds one gaussian's values from its slot, while the material is built. */
export type SplatGaussianSourceBuilder = (
  inputs: SplatGaussianSourceInputs,
) => SplatGaussianSourceOutputs;

/** Options accepted by the constructor, unchanged from upstream. */
export interface AnimatedGaussianSplatOptions {
  /** Sort in `onBeforeRender`. Defaults to `true`. */
  autoSort?: boolean | undefined;
}

/**
 * The dynamic constructor path: capacity instead of geometry.
 *
 * Handing this to the constructor allocates `capacity` gaussians of zero-filled GPU storage
 * with no CPU mirror and no O(N) repack. The storage is padded to the WebGL fallback's texture
 * shape (`padStorageCapacity`, edit 17); the padding stays invisible.
 */
export interface AnimatedGaussianSplatDescriptor {
  /** How many gaussians to allocate. Fixed for the object's lifetime. */
  capacity: number;
  /**
   * Where the gaussians will be, in local space.
   *
   * Not cosmetic: the sort's depth range is derived from it. Defaults to the unit sphere at
   * the origin, which is almost never what you want. See `setBoundingSphere`.
   */
  boundingSphere?: Sphere | undefined;
  /**
   * What the packed colour bytes mean. `'linear'` (the default, upstream's assumption) is
   * encoded to sRGB once more by the renderer's output pass; `'srgb'` is decoded per gaussian in
   * the vertex shader first, so a cloud whose colours are already sRGB (a Gameable studio character,
   * trained against photographs) draws with the colours its file holds (edit 14), and encoded
   * back for the pass or the layer that adds its points up in that space (edits 20 and 22).
   */
  colorSpace?: 'linear' | 'srgb' | undefined;
  /**
   * The kernel it draws with: three's (`'three'`, the default) or the Gameable studio's
   * (`'studio'`: 2.83 sigma, tail subtracted, trained opacity, a 0.075 px² blur), which exported
   * characters were made on. Edit 18. The same switch as `pointShape`: `'studio'` is
   * `pointShape: 'studio'`, `'three'` is `'engine'`; a `pointShape` wins when both are given.
   */
  kernel?: 'three' | 'studio' | undefined;
  /** How each point is drawn (edits 18, 21, 26 and 27); `'engine'` by default. See {@link SplatPointShape}. */
  pointShape?: SplatPointShape | undefined;
  /**
   * Spherical-harmonics bands for the dynamic buffers, 0 (the default) to 3 (fork edit 30): the padded
   * capacity of gaussians of each band's packed words (`SH_BAND_WORDS`: 3, 4, 6), written by the owner
   * with the gaussians.
   */
  shDegree?: number | undefined;
}

/**
 * Something the splat cannot do on the backend it was given.
 *
 * Today: asking dynamic mode for spherical-harmonics degree above 0 through a geometry, and
 * `setSortCenters` on a static splat.
 */
export declare class SplatUnsupportedError extends Error {
  constructor(message: string);
  name: string;
}

/**
 * three r186's `GaussianSplat` with a dynamic-capacity constructor, a forced re-sort and
 * owner-supplied bounds.
 */
export declare class AnimatedGaussianSplat extends Mesh<InstancedBufferGeometry, NodeMaterial> {
  constructor(
    source: AnimatedGaussianSplatDescriptor | BufferGeometry,
    options?: AnimatedGaussianSplatOptions,
  );

  readonly isGaussianSplat: true;

  /** The source geometry, or `null` in dynamic mode, which keeps no CPU mirror. */
  splatGeometry: BufferGeometry | null;
  boundingBox: Box3 | null;
  boundingSphere: Sphere | null;
  autoSort: boolean;
  /** What the colour buffer's bytes mean; fixed at construction (see the descriptor). */
  readonly colorSpace: 'linear' | 'srgb';
  /**
   * For an sRGB cloud (`colorSpace: 'srgb'`), 1 while an sRGB pass draws it: the colour is encoded
   * back to sRGB per gaussian, after tint, light and shadow, so it blends on sRGB values as it was
   * trained. At 0, in the `'pass'` blend space, the cloud draws nothing (and warns once, on the second
   * frame that draws it so: a compile ahead of the first frame, `renderer.compileAsync`, is one sighting
   * and draws nothing). Null for a linear cloud. Edit 20.
   */
  readonly srgbOutput: { value: number } | null;
  /**
   * How many points lie further away than a distance along the view axis: where in the sorted order (the furthest
   * first) that distance falls, right to a few centimetres. Edit 49.
   *
   * @param camera The camera, its matrices current.
   * @param distance Metres in front of the camera.
   * @returns The count, `Infinity` when no point is nearer; null when a part of the cloud cannot be drawn alone (its
   * points move or are not on the CPU, an indirect draw, projected squares).
   * @example
   * ```ts
   * const far = place.pointsBeyond(camera, 3); // the points more than 3 m away, or null
   * ```
   */
  pointsBeyond(camera: Camera, distance: number): number | null;
  /**
   * Draw only a part of the sorted order from now on, so something else can be drawn between two parts of the cloud
   * (the core's splat layer draws the characters between a place's far part and its near part). Edit 49.
   *
   * @param first Where the part begins; 0, the default, is the furthest point.
   * @param count How many points; the rest of the order by default.
   * @example
   * ```ts
   * place.setDrawSpan(0, far); // the far part
   * place.setDrawSpan(far); // the near part
   * place.setDrawSpan(); // all of it again
   * ```
   */
  setDrawSpan(first?: number, count?: number): void;
  /** How each point is drawn, as set (edit 21). */
  readonly pointShape: SplatPointShape;
  /** Edit 18's name for the same switch: `'studio'` for the studio's point, `'three'` for any other. */
  readonly kernel: 'three' | 'studio';
  /** Where the points' colours add up, as set (edit 22); `'pass'` by default. */
  readonly blendSpace: SplatBlendSpace;
  /** The size-aware point's band, as set (edit 27). */
  readonly sizeAwareBand: { lo: number; hi: number };
  /**
   * How far each point's square reaches, as a share of the shape's own reach (fork edit 39): 1 the whole shape,
   * 0.85 a 1.7-sigma square for the engine's 2-sigma point. Fragments fall by the share squared. A uniform.
   */
  setExtentShare(share: number): void;
  readonly extentShare: number;
  /**
   * A point whose whole contribution on screen (opacity x 2 pi x the root of its footprint's determinant, pixels)
   * is under this is not drawn (fork edit 40); 0 draws every one. A uniform.
   */
  setMinimumContribution(pixels: number): void;
  readonly minimumContribution: number;
  /**
   * Cap a point's square on screen at this many pixels from its centre along either axis (fork edit 41); 0 is no
   * cap. A uniform; both draw shapes read it.
   */
  setFootprintCapPx(px: number): void;
  readonly footprintCapPx: number;
  /**
   * The vertex stage that draws the points (fork edit 41): 'full' (upstream's) or 'disc' (the cheap one for a far or
   * small character: no covariance projection, no eigen split). Rebuilds the material's vertex node.
   */
  setDrawShape(shape: 'full' | 'disc'): void;
  readonly drawShape: 'full' | 'disc';
  /**
   * The fragment opacity builder last given to `setFragmentAlpha` (fork edit 15), or null (fork edit 25).
   *
   * @example
   * ```ts
   * const own = splat.fragmentAlpha;
   * ```
   */
  readonly fragmentAlpha: ((view: Node) => Node) | null;
  /**
   * The point hook last given to `setPointHook`, or null (fork edit 25).
   *
   * @example
   * ```ts
   * const hook = splat.pointHook;
   * ```
   */
  readonly pointHook: SplatPointHook | null;
  /**
   * How far (local units) the camera may move before the view-dependent colour pass runs again (fork edit 32).
   * 0 (the default): every move. A camera that only turns never runs the pass.
   */
  sphericalHarmonicsUpdateDistance?: number;

  /**
   * Mix captured radiance with diffuse environment lighting. Pass null to restore the original shader.
   * Derives approximate normals from current covariance; needs no CPU mirror or new GPU buffers.
   * Call when the probe or light list changes, not per frame. Probe data is copied; lights stay live.
   * Point lights use softened distance attenuation and approximate Lambert normals, without shadows.
   *
   * @example
   * ```ts
   * import { AmbientLight, DirectionalLight, HemisphereLight, PointLight, SpotLight } from 'three/webgpu';
   * import { AnimatedGaussianSplat } from 'gameable/splat';
   * const splat = new AnimatedGaussianSplat({ capacity: 1000 });
   * splat.setEnvironmentLighting({
   *   radianceSH: [[3.5449, 3.5449, 3.5449], ...Array.from({ length: 8 }, () => [0, 0, 0] as const)],
   *   emissionWeight: 0.2, diffuseWeight: 0.8,
   * });
   * // Optional live point lighting, including static splat geometry on WebGL:
   * const lamp = new PointLight(0xffbd78, 2.6, 3.4);
   * splat.setEnvironmentLighting({
   *   radianceSH: Array.from({ length: 9 }, () => [0, 0, 0] as const),
   *   pointLights: [lamp], twoSided: true, emissionWeight: 0.3,
   * });
   * lamp.intensity = 3; // uniform update, no shader rebuild
   * // Host lights alone (a zero probe), every kind three draws a mesh with:
   * splat.setEnvironmentLighting({
   *   radianceSH: Array.from({ length: 9 }, () => [0, 0, 0] as const),
   *   directionalLights: [new DirectionalLight(0xfff3e0, 2.1)],
   *   spotLights: [new SpotLight(0xffffff, 4)],
   *   hemisphereLights: [new HemisphereLight(0xbfd4ff, 0x30302c, 1.4)],
   *   ambientLights: [new AmbientLight(0x404040, 1)],
   *   wrap: 0.3, emissionWeight: 0.3,
   * });
   * splat.setEnvironmentLighting(null);
   * ```
   */
  setEnvironmentLighting(options: SplatEnvironmentLighting | null): void;
  /**
   * Change the lighting mix live, with no shader rebuild: cheap enough for a slider or a fade
   * every frame. Throws when `setEnvironmentLighting` has not been called (or was given null),
   * and throws `RangeError` on the same bounds it enforces, changing nothing.
   *
   * @example
   * ```ts
   * import { DirectionalLight } from 'three/webgpu';
   * import { AnimatedGaussianSplat } from 'gameable/splat';
   * const splat = new AnimatedGaussianSplat({ capacity: 1000 });
   * splat.setEnvironmentLighting({
   *   radianceSH: Array.from({ length: 9 }, () => [0, 0, 0] as const),
   *   directionalLights: [new DirectionalLight(0xffffff, 3)],
   *   emissionWeight: 1, diffuseWeight: 0,
   * });
   * // Fade the captured light out and the scene's light in:
   * splat.setLightingWeights({ emissionWeight: 0.1, diffuseWeight: 1 });
   * ```
   */
  setLightingWeights(weights: SplatLightingWeights): void;
  /**
   * Change the surrounding light live (fork edit 44): nine RGB radiance SH coefficients, as
   * `setEnvironmentLighting` takes them. Uniform writes only, never a rebuild, so it is cheap every
   * frame (a character taking the light where it stands). Throws when `setEnvironmentLighting`
   * has not been called (or was given null), and a `RangeError` for anything but nine finite triples.
   */
  setEnvironmentProbe(radianceSH: readonly (readonly [number, number, number])[]): void;
  /**
   * Scale each fragment's opacity by a node built from the splat's view-space centre, or
   * null to draw as upstream (edit 15).
   *
   * @example
   * ```ts
   * splat.setFragmentAlpha((view) => float(1));
   * splat.setFragmentAlpha(null);
   * ```
   */
  setFragmentAlpha(builder: ((view: Node) => Node) | null): void;

  /**
   * Multiply every gaussian's colour (linear, after the colour-space decode): a tint and an
   * exposure. `(1, 1, 1)`, the default, draws the colours as they are. Edit 19.
   *
   * @example
   * ```ts
   * splat.setColorScale(1.1, 1.0, 0.85); // warmer
   * ```
   */
  setColorScale(r: number, g: number, b: number): void;

  /** Per-view AA on a slot range; off by default. */
  setAntialiased(on: boolean, offset?: number, count?: number): void;
  /**
   * Multiply each gaussian's colour by its own baked RGB light (fork edit 42), or null to draw
   * as before. Applied in linear light right after the colour scale, where live lighting
   * would light it, so a bake of a set of lights draws as those lights do. Each channel is a
   * byte on a log2 scale between `minStops` and `maxStops`; gaussian `i` takes bytes `3i` to
   * `3i + 2`. Rebuilds the material. Not with `useProjectedDraw`.
   *
   * Returns the buffer of the bake it replaced (null when there was none), dispose event sent but
   * its GPU memory still held: three frees a storage buffer only when told, and the frame in
   * flight may still read it. Free it later (`releaseStorageAttribute`), or it stays on the card.
   *
   * @example
   * ```ts
   * import { AnimatedGaussianSplat } from 'gameable/splat';
   * const splat = new AnimatedGaussianSplat({ capacity: 2 });
   * // Gaussian 0 one stop darker, gaussian 1 one stop brighter, on a range of -1 to +1 stops.
   * splat.setBakedLighting({ rgb: new Uint8Array([0, 0, 0, 255, 255, 255]), minStops: -1, maxStops: 1 });
   * splat.setBakedLighting(null);
   * ```
   */
  setBakedLighting(bake: SplatBakedLightingCodes | null): StorageBufferAttribute | null;
  /**
   * Darken each gaussian a key light's depth map says is blocked and each one on the floor under
   * a foot (fork edit 16), or null to draw as before. Rebuilds the material; call it when the
   * shadow's setup changes (a quality level), never per frame: the numbers in `params`, the
   * matrix and the contact points are read every render.
   *
   * @example
   * ```ts
   * import { DepthTexture, Matrix4 } from 'three/webgpu';
   * import { AnimatedGaussianSplat } from 'gameable/splat';
   * const splat = new AnimatedGaussianSplat({ capacity: 1000 });
   * const params = { strength: 0.5, bias: 0.001 };
   * splat.setShadowReceiver({
   *   map: new DepthTexture(1024, 1024), matrix: new Matrix4(), size: 1024,
   *   taps: [0, 0, 1], params,
   * });
   * splat.setShadowReceiver(null);
   * ```
   */
  setShadowReceiver(options: SplatShadowReceiverOptions | null): void;
  /**
   * Draw each point the engine's way (a small point fades, it reaches 2 sigma), the Gameable studio's (edit 18's
   * kernel, edit 21: `'studio'`), with the studio's whole opacity on the engine's point (`'full-opacity'`), the
   * engine's point while small on screen and the studio's once large (edit 27: `'size-aware'`, every character's
   * default look) or the training renderer's (edit 26: `'trained'`, the align lab's measuring switch only, rejected
   * for characters). Rebuilds the material; not per frame.
   *
   * @example
   * ```ts
   * splat.setPointShape('size-aware');
   * ```
   */
  setPointShape(shape: SplatPointShape): void;
  /**
   * The size-aware point's band (edit 27): a point whose footprint on screen (the width of the engine's own square,
   * in pixels) is under `lo` keeps the engine's soft point, one over `hi` takes the studio's; between, the two blend.
   * A uniform, no rebuild. 4 to 8 px by default.
   *
   * @example
   * ```ts
   * splat.setPointShape('size-aware');
   * splat.setSizeAwareBand(6, 14);
   * ```
   */
  setSizeAwareBand(lo: number, hi: number): void;
  /**
   * Where the points' colours add up (edits 20 and 22; an `'srgb'` splat only): `'pass'` (the default: in the sRGB
   * pass of `gameable/core`'s `attachSrgbPass`, and nowhere else), `'file'` (on the core's splat layer, which
   * draws the splat on its own target and lays it over the scene, the layer's depth written beside the colour) or
   * `'linear'` (in linear light, wherever the splat is drawn). Rebuilds the material.
   *
   * @example
   * ```ts
   * splat.setBlendSpace('file');
   * ```
   */
  setBlendSpace(space: SplatBlendSpace): void;
  /**
   * Keep each point's rest centre and group on the GPU for a point hook (fork edit 23): a vec4 a point, filled by the
   * producer. Idempotent; allocates on the first call only.
   *
   * @example
   * ```ts
   * const rest = splat.ensureRestPoints(); // the producer writes xyz = rest centre, w = group
   * ```
   */
  ensureRestPoints(): StorageBufferAttribute;
  /**
   * A per-point hook (fork edit 23): move, scale, brighten or fade every point from TSL the game builds. Built with the
   * material (twice: the drawing and the depth sort), never per frame; animate it with uniforms created outside the
   * builder. The same builder on several splats compiles one shader. Null removes it.
   *
   * @example
   * ```ts
   * import { uniform, vec3 } from 'three/tsl';
   * const lift = uniform(0);
   * splat.setPointHook(() => ({ offset: vec3(0, lift, 0) }));
   * splat.setPointHook(null);
   * ```
   */
  setPointHook(builder: SplatPointHook | null): void;
  /**
   * Take on another splat's drawing as a game set it (fork edit 25): its environment lighting, point shape (the
   * kernel's name included), blend space, size-aware band and point hook. For a character's copy swapped in for
   * another, so the new copy looks as the old one was made to look. This splat's own fragment opacity and shadow
   * receiver are kept; the other splat is not changed.
   *
   * @example
   * ```ts
   * fullCopy.splat.copyDrawingFrom(lighterCopy.splat);
   * ```
   */
  copyDrawingFrom(other: AnimatedGaussianSplat): void;

  /**
   * Hand the vertex stage each gaussian's centre, covariance and colour from a builder (fork
   * edit 28), in place of the four storage buffers: a character skinned in the vertex stage on the
   * WebGL fallback. The builder runs while the material is built; everything after the reads
   * (projection, point shape, colour space, lighting, shadows, the fragment) is the same as for
   * a buffer-fed splat. Null draws from the buffers again. `count` says how many slots the source
   * answers for (the owner's capacity; the padded rest draw nothing); every slot by default.
   *
   * @example
   * ```ts
   * import { vec3, vec4 } from 'three/tsl';
   * splat.setGaussianSource(({ index }) => ({
   *   center: vec3(0, 1, 0), covA: vec4(0.01, 0, 0, 0.01), covB: vec4(0, 0.01, 0, 0), color: vec4(1, 1, 1, 1),
   * }), 144_492);
   * splat.setGaussianSource(null);
   * ```
   */
  setGaussianSource(
    builder: SplatGaussianSourceBuilder | null,
    count?: number,
    options?: { attributesOnly?: boolean },
  ): void;

  /**
   * Take the draw order from the owner (fork edit 29): on the WebGL fallback a dynamic splat has
   * no GPU sort, and an owner that skins in the vertex stage sorts its posed centres itself (4096
   * depth bins, far first) and hands the order in; edit 9's readback is never asked for. From the
   * first call `updateSort` never sorts this splat again. The order may cover the owner's capacity
   * or the whole padded storage; slots left out go last.
   *
   * @example
   * ```ts
   * const order = new Uint32Array(splat.geometry.instanceCount);
   * for (let i = 0; i < order.length; i++) order[i] = i;
   * splat.setSortOrder(order, camera);
   * ```
   */
  setSortOrder(order: Uint32Array, camera: Camera, textureOnly?: boolean): void;

  /**
   * Whether the view has turned past the sort's own threshold (about 1.81 degrees) since the last
   * `setSortOrder`, for an owner that sorts.
   *
   * @example
   * ```ts
   * if (splat.sortViewMoved(camera)) requestSort();
   * ```
   */
  sortViewMoved(camera: Camera): boolean;

  updateSphericalHarmonics(renderer: Renderer, camera: Camera): boolean;

  /** No-op in dynamic mode. */
  computeBoundingBox(): void;

  /** In dynamic mode, guarantees a non-null sphere and otherwise leaves the owner's alone. */
  computeBoundingSphere(): void;

  /**
   * Sorts when the camera turned or the gaussians changed. On the WebGL fallback a dynamic
   * splat sorts on the CPU from the centres last passed to `setSortCenters`, and returns false
   * (index order) until the first call; an owner-sorted splat (`setSortOrder`) is left alone.
   */
  updateSort(renderer: Renderer, camera: Camera): boolean;

  /**
   * Hands the WebGL fallback's CPU sort the centres to sort by, `capacity * 3` floats of local
   * xyz (the padded capacity, see `padStorageCapacity`). Kept by reference. Dynamic mode only.
   *
   * @throws {SplatUnsupportedError} on a static splat.
   */
  setSortCenters(centers: Float32Array): void;

  /** Forces the next `updateSort` to dispatch, whatever the camera did, and the colour pass again (edit 32). */
  markGaussiansChanged(): void;

  /** Declares where the gaussians are, in local space. */
  setBoundingSphere(center: Vector3, radius: number): void;

  /**
   * Spend the sort's depth bins near the camera (fork edit 33): a bin's depth grows as `log(1 + depth / nearScale)`
   * across the sort's range. 0 or a negative goes back to even bins. With it (fork edit 35), free slots and
   * gaussians whose centre is further than `cullMargin` from the view's centre (clip units, 1 = the screen's edge;
   * default 2) sort last, and the draw's instance count, written on the GPU after each sort, stops before them.
   */
  setSortDepthCurve(nearScale: number, cullMargin?: number): void;

  /**
   * Spend the stable sort's depth steps near the camera (fork edit 48): a step's depth grows as `log(1 + depth /
   * nearScale)` across the range, and the order stays stable. For one cloud holding a place hundreds of metres deep and
   * characters close to the eye. 0 or a negative goes back to even steps. Nothing on a cloud whose counting sort a place
   * took back (`setSortDepthCurve`).
   */
  setStableSortDepthCurve(nearScale: number): void;

  /**
   * Project each gaussian once a frame in a compute pass (in sorted order, up to the draw count) and draw the
   * squares from that, instead of four times in the vertex stage (fork edit 36). Needs `setSortDepthCurve` first;
   * the engine's point shape only; 32 bytes a gaussian more graphics memory. A gaussian whose whole contribution on
   * screen (opacity x 2 pi x sqrt of its footprint's determinant, in pixels) is under `minimumContribution` (default
   * 0) is not drawn, as PlayCanvas's `minContribution` (SuperSplat's viewer: 1). Call again to change it.
   */
  useProjectedDraw(minimumContribution?: number): void;

  /**
   * Releases the geometry, the material and every storage buffer this splat owns — the four in
   * `_buffers`, the lazily created spherical-harmonics contribution buffer, the bands, the rest
   * points, a place's indirect arguments and projected squares, and the four the `CountingSort`
   * holds. Idempotent.
   *
   * Disposing a `BufferAttribute` only dispatches its `dispose` event, which nothing in three
   * listens for on a storage attribute, so `release` is what actually frees the `GPUBuffer`.
   * Pass `releaseStorageAttribute` bound to the renderer (`src/backendBuffers.ts`).
   */
  dispose(release?: ((attribute: BufferAttribute) => void) | null): void;

  /** Every `StorageBufferAttribute` this splat owns, deduplicated; the four gaussian buffers first. */
  storageAttributes(): Set<BufferAttribute>;
}

/**
 * The storage capacity a dynamic splat allocates for a requested one: the `width * height` of
 * the WebGL fallback's PBO texture, `width = 2^ceil(log2(sqrt(capacity)))`. Padded slots stay
 * zero and invisible. Edit 17.
 *
 * @param capacity Requested gaussians, a positive integer.
 * @returns The padded capacity, at least capacity.
 */
export declare function padStorageCapacity(capacity: number): number;
