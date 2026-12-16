/**
 * Triangle meshes lit from a place's light probe grid: props, weapons, level meshes and skinned
 * characters take the capture's light where they stand, as the exported splat characters do.
 *
 * The grids are packed into one small 3D texture (each probe's 27 numbers in 7 RGBA half-float
 * texels) and read per pixel by a three light of the engine's own ({@link GridProbeLight}), so a
 * long floor is lit along its length and nothing is sampled per object on the CPU. Every lit node
 * material (standard, physical, Lambert, Phong) takes it, on WebGPU and on the WebGL fallback.
 *
 * Inside a grid its light stands in for the scene's sky and fill (`HemisphereLight`,
 * `AmbientLight`, three's `LightProbe`): the sum of those a render's camera sees, written as nine
 * spherical-harmonic coefficients, is taken away where the grid covers, so a scene keeps its sky
 * outside and the capture's light inside. Suns, lamps and an environment map are left as they are. At a
 * grid's edge the light fades out over one spacing across, and from one metre to two above its
 * top layer or below its bottom one.
 */
import {
  Fn,
  If,
  clamp,
  float,
  max,
  min,
  normalWorld,
  normalize,
  positionWorld,
  texture3D,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import {
  AnalyticLightNode,
  ClampToEdgeWrapping,
  Data3DTexture,
  DataUtils,
  HalfFloatType,
  Light,
  LinearFilter,
  Matrix3,
  Matrix4,
  NodeUpdateType,
  RGBAFormat,
  Vector3,
  Vector4,
} from 'three/webgpu';
import type { Layers, Node, NodeBuilder, NodeFrame, Object3D } from 'three/webgpu';

import { createLightProbeGrid, type LightProbeGridData } from './lightProbeGrid.js';

/** At most this many places light meshes at once; a place past them is left out, with a warning. */
export const MAX_MESH_PROBE_GRIDS = 4;

/** The largest side of the packed texture: WebGL2 promises 256 for a 3D texture, no more. */
const MAX_SIDE = 256;

/** Texels per probe: 27 numbers in RGBA. */
const SLABS = 7;

/** Three's irradiance constants for the nine coefficients (`getShIrradianceAt`). */
const K0 = 0.886227;
const K1 = 2 * 0.511664;
const K2 = 2 * 0.429043;

/** Where one grid sits in the packed texture, and its layout in its own frame. */
export interface PackedGridSlot {
  /** Probes across (x) and deep (z), and layers. */
  readonly nx: number;
  readonly nz: number;
  readonly layers: number;
  /** The grid's first z slice in the texture. */
  readonly zOffset: number;
  /** Metres between probes of a layer. */
  readonly spacing: number;
  /** The bottom layer's height, and metres between layers (1 for a single layer). */
  readonly y0: number;
  readonly yStep: number;
  /** The first probe's x and z, and the last's. */
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
}

/** The grids as one texture's data. */
export interface PackedGrids {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  /** RGBA floats, x fastest, then y, then z. */
  readonly data: Float32Array;
  /** One per grid that fitted, in order; null for one that did not. */
  readonly slots: readonly (PackedGridSlot | null)[];
}

/**
 * Pack grids into one 3D texture. A probe's coefficients are seven texels stacked in y, a layer
 * apart (texel y = slab x layers + layer), so the hardware blends probes and layers but never one
 * coefficient into the next; grids follow each other in z. Layers that are not evenly spaced are
 * resampled to even ones over the same height.
 *
 * @param grids The grids.
 * @returns The texture's data and where each grid went.
 */
export function packMeshProbeGrids(grids: readonly LightProbeGridData[]): PackedGrids {
  let width = 1;
  let height = 1;
  let depth = 0;
  const slots: (PackedGridSlot | null)[] = [];
  const samplers: (ReturnType<typeof createLightProbeGrid> | null)[] = [];
  for (const grid of grids) {
    const layers = grid.layerYs.length;
    const { nx, nz } = grid.dims;
    if (nx > MAX_SIDE || SLABS * layers > MAX_SIDE || depth + nz > MAX_SIDE) {
      slots.push(null);
      samplers.push(null);
      continue;
    }
    const ys = grid.layerYs.slice().sort((a, b) => a - b);
    const y0 = ys[0];
    const yStep = layers > 1 ? (ys[layers - 1] - y0) / (layers - 1) : 1;
    slots.push({
      nx,
      nz,
      layers,
      zOffset: depth,
      spacing: grid.spacing,
      y0,
      yStep,
      minX: grid.bounds.min[0],
      minZ: grid.bounds.min[2],
      maxX: grid.bounds.min[0] + (nx - 1) * grid.spacing,
      maxZ: grid.bounds.min[2] + (nz - 1) * grid.spacing,
    });
    samplers.push(createLightProbeGrid(grid));
    width = Math.max(width, nx);
    height = Math.max(height, SLABS * layers);
    depth += nz;
  }
  depth = Math.max(depth, 1);
  const data = new Float32Array(width * height * depth * 4);
  const sh = new Float32Array(27);
  slots.forEach((slot, g) => {
    const sampler = samplers[g];
    if (slot === null || sampler === null) return;
    for (let iy = 0; iy < slot.layers; iy += 1)
      for (let iz = 0; iz < slot.nz; iz += 1)
        for (let ix = 0; ix < slot.nx; ix += 1) {
          // At the probe itself: an even layer reads its own probe, an uneven one is blended.
          sampler.sample(
            slot.minX + ix * slot.spacing,
            slot.y0 + iy * slot.yStep,
            slot.minZ + iz * slot.spacing,
            sh,
          );
          for (let k = 0; k < SLABS; k += 1) {
            const at = (((slot.zOffset + iz) * height + k * slot.layers + iy) * width + ix) * 4;
            for (let c = 0; c < 4; c += 1) {
              const i = k * 4 + c;
              data[at + c] = i < 27 ? sh[i] : 0;
            }
          }
        }
  });
  return { width, height, depth, data, slots };
}

/** The lights a grid stands in for: three's sky and fill lights, as they say of themselves. */
interface SkyLike {
  readonly isHemisphereLight?: boolean;
  readonly isAmbientLight?: boolean;
  readonly isLightProbe?: boolean;
  readonly color: { r: number; g: number; b: number };
  readonly intensity: number;
  readonly groundColor?: { r: number; g: number; b: number };
  readonly matrixWorld?: Matrix4;
  readonly sh?: { coefficients: readonly { x: number; y: number; z: number }[] };
}

const skyUp = new Vector3();

/**
 * The scene's sky and fill lights as nine coefficients that three's irradiance sum
 * (`getShIrradianceAt`) turns into exactly the light they give: a hemisphere light's blend is
 * linear in the normal (bands 0 and 1), an ambient light is band 0, a light probe is itself.
 *
 * @param lights The lights; any that are not sky or fill are skipped.
 * @param out 27 numbers, written in place.
 * @returns `out`.
 */
export function skyLightSH(lights: Iterable<SkyLike>, out: Float32Array): Float32Array {
  out.fill(0);
  for (const light of lights) {
    const scale = light.intensity;
    if (light.isHemisphereLight === true && light.groundColor && light.matrixWorld) {
      skyUp.setFromMatrixPosition(light.matrixWorld);
      if (skyUp.lengthSq() === 0) continue;
      skyUp.normalize();
      const sky = light.color;
      const ground = light.groundColor;
      const rgb: [number, number, number][] = [
        [sky.r, ground.r, 0],
        [sky.g, ground.g, 1],
        [sky.b, ground.b, 2],
      ];
      for (const [s, g, c] of rgb) {
        // mix(ground, sky, n.up / 2 + 1 / 2) = (sky + ground) / 2 + (sky - ground) / 2 n.up
        const even = ((s + g) / 2) * scale;
        const slope = ((s - g) / 2) * scale;
        out[c] += even / K0;
        out[3 + c] += (slope * skyUp.y) / K1;
        out[6 + c] += (slope * skyUp.z) / K1;
        out[9 + c] += (slope * skyUp.x) / K1;
      }
    } else if (light.isAmbientLight === true) {
      out[0] += (light.color.r * scale) / K0;
      out[1] += (light.color.g * scale) / K0;
      out[2] += (light.color.b * scale) / K0;
    } else if (light.isLightProbe === true && light.sh) {
      light.sh.coefficients.forEach((c, i) => {
        out[i * 3] += c.x * scale;
        out[i * 3 + 1] += c.y * scale;
        out[i * 3 + 2] += c.z * scale;
      });
    }
  }
  return out;
}

/**
 * Three's irradiance from nine coefficients, for a unit normal.
 *
 * @param c The nine coefficients.
 * @param n The normal.
 * @returns The irradiance.
 */
function irradianceOf(c: readonly Node<'vec3'>[], n: Node<'vec3'>): Node<'vec3'> {
  const x = n.x;
  const y = n.y;
  const z = n.z;
  return c[0]
    .mul(K0)
    .add(c[1].mul(K1).mul(y))
    .add(c[2].mul(K1).mul(z))
    .add(c[3].mul(K1).mul(x))
    .add(c[4].mul(K2).mul(x).mul(y))
    .add(c[5].mul(K2).mul(y).mul(z))
    .add(c[6].mul(z.mul(z).mul(0.743125).sub(0.247708)))
    .add(c[7].mul(K2).mul(x).mul(z))
    .add(c[8].mul(0.429043).mul(x.mul(x).sub(y.mul(y))));
}

/**
 * One grid's uniforms in the shader.
 *
 * @returns The uniforms: `toGrid` (world to the grid's frame), `toGridNormal` (a world normal to
 *   the grid's frame: the transpose of the grid-to-world 3x3, right under any scale), `box` (first probe x, z; last probe
 *   x, z), `layout` (bottom layer y, metres between layers, layers, spacing) and `place` (nx, nz,
 *   first z slice, 1 when in use).
 */
function slotUniforms() {
  return {
    toGrid: uniform(new Matrix4()),
    toGridNormal: uniform(new Matrix3()),
    box: uniform(new Vector4()),
    layout: uniform(new Vector4(0, 1, 1, 1)),
    place: uniform(new Vector4()),
  };
}

/** One grid's uniforms in the shader. */
type SlotUniforms = ReturnType<typeof slotUniforms>;

/** A place lighting meshes. */
interface MeshProbePlace {
  readonly object: Object3D;
  readonly grid: LightProbeGridData;
  readonly frame: Matrix4;
}

/**
 * What a {@link GridProbeLight} reads: the packed grids, each one's place, and the sky to take
 * away. Kept apart from the light so a test can build it without a renderer.
 */
export class MeshProbeState {
  readonly places: MeshProbePlace[] = [];
  readonly slots: SlotUniforms[];
  readonly sky = Array.from({ length: 9 }, () => uniform(new Vector3()));
  readonly size = uniform(new Vector3(1, 1, 1));
  texture: Data3DTexture;
  /** The node each lit material adds; built once, on the first material. */
  private irradiance: Node<'vec3'> | null = null;
  private readonly atlas;
  private lastFrame = -1;
  private readonly skyNow = new Float32Array(27);
  private readonly skyLights: (Object3D & SkyLike)[] = [];
  private readonly skyHere: SkyLike[] = [];
  /** The camera layers the sky uniforms were last written for (NaN: not this frame). */
  private skyMask = Number.NaN;
  private readonly toWorld = new Matrix4();

  constructor() {
    this.texture = MeshProbeState.makeTexture({
      width: 1,
      height: 1,
      depth: 1,
      data: new Float32Array(4),
      slots: [],
    });
    // The base every fetch follows (`sample`), so a new texture on it reaches them all.
    this.atlas = texture3D(this.texture);
    this.slots = Array.from({ length: MAX_MESH_PROBE_GRIDS }, slotUniforms);
  }

  /**
   * The packed grids as a texture the hardware blends.
   *
   * @param packed The grids.
   * @returns The texture.
   */
  private static makeTexture(packed: PackedGrids): Data3DTexture {
    const half = new Uint16Array(packed.data.length);
    for (let i = 0; i < half.length; i += 1) half[i] = DataUtils.toHalfFloat(packed.data[i]);
    const texture = new Data3DTexture(half, packed.width, packed.height, packed.depth);
    texture.format = RGBAFormat;
    texture.type = HalfFloatType;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.wrapS = ClampToEdgeWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    texture.wrapR = ClampToEdgeWrapping;
    texture.unpackAlignment = 1;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    return texture;
  }

  /**
   * Pack the places' grids again (a place came or went).
   *
   * @returns The places left out for want of room, for a warning.
   */
  repack(): readonly Object3D[] {
    const kept = this.places.slice(0, MAX_MESH_PROBE_GRIDS);
    const packed = packMeshProbeGrids(kept.map((p) => p.grid));
    const next = MeshProbeState.makeTexture(packed);
    this.texture.dispose();
    this.texture = next;
    this.atlas.value = next;
    this.size.value.set(packed.width, packed.height, packed.depth);
    const left: Object3D[] = this.places.slice(MAX_MESH_PROBE_GRIDS).map((p) => p.object);
    this.slots.forEach((slot, i) => {
      const s = i < kept.length ? packed.slots[i] : null;
      if (s === null) {
        if (i < kept.length) left.push(kept[i].object);
        slot.place.value.set(0, 0, 0, 0);
        return;
      }
      slot.box.value.set(s.minX, s.minZ, s.maxX, s.maxZ);
      slot.layout.value.set(s.y0, s.yStep, s.layers, s.spacing);
      slot.place.value.set(s.nx, s.nz, s.zOffset, 1);
    });
    this.lastFrame = -1;
    return left;
  }

  /**
   * Before each render: once a frame, each grid's place (a place out of the scene lights nothing
   * until put back) and the scene's sky and fill lights; then the sky this render lights meshes
   * with. Three lights a mesh only with lights on a layer the render's camera sees, and the engine
   * draws a frame in several renders with the camera on different layers, so the sky taken away
   * is the one that render has.
   *
   * @param frameId The renderer's frame.
   * @param scene The scene being drawn.
   * @param cameraLayers The render's camera's layers; null takes every sky light.
   */
  refresh(frameId: number, scene: Object3D | null, cameraLayers: Layers | null = null): void {
    if (frameId !== this.lastFrame) {
      this.lastFrame = frameId;
      this.refreshPlaces(scene);
      this.skyMask = Number.NaN;
    }
    const mask = cameraLayers === null ? -1 : cameraLayers.mask;
    if (mask === this.skyMask) return;
    this.skyMask = mask;
    this.skyHere.length = 0;
    for (const light of this.skyLights)
      if (cameraLayers === null || light.layers.test(cameraLayers)) this.skyHere.push(light);
    skyLightSH(this.skyHere, this.skyNow);
    this.sky.forEach((u, i) =>
      u.value.set(this.skyNow[i * 3], this.skyNow[i * 3 + 1], this.skyNow[i * 3 + 2]),
    );
  }

  /**
   * Once a frame: the places' frames and whether each is shown, and the scene's sky and fill.
   *
   * @param scene The scene being drawn.
   */
  private refreshPlaces(scene: Object3D | null): void {
    this.places.slice(0, MAX_MESH_PROBE_GRIDS).forEach((place, i) => {
      const slot = this.slots[i];
      if (slot.place.value.w === 0 && slot.place.value.x === 0) return;
      // Shown when it and every group holding it are visible, and the topmost is a scene.
      let root: Object3D = place.object;
      let visible = root.visible;
      while (root.parent !== null) {
        root = root.parent;
        visible &&= root.visible;
      }
      const shown = (root as Object3D & { isScene?: boolean }).isScene === true && visible;
      slot.place.value.w = shown ? 1 : 0;
      if (!shown) return;
      this.toWorld.multiplyMatrices(place.object.matrixWorld, place.frame);
      slot.toGrid.value.copy(this.toWorld).invert();
      slot.toGridNormal.value.setFromMatrix4(this.toWorld).transpose();
    });
    this.skyLights.length = 0;
    scene?.traverseVisible((object) => {
      const light = object as Object3D & SkyLike;
      if (
        light.isHemisphereLight === true ||
        light.isAmbientLight === true ||
        light.isLightProbe === true
      )
        this.skyLights.push(light);
    });
  }

  /**
   * The light a lit material adds: each grid's, where it covers, less the sky it stands in for.
   *
   * @returns The irradiance node.
   */
  irradianceNode(): Node<'vec3'> {
    if (this.irradiance !== null) return this.irradiance;
    const { atlas, size, sky } = this;
    this.irradiance = Fn(() => {
      const total = vec3(0).toVar('gridProbeLight');
      const cover = float(0).toVar('gridProbeCover');
      for (const slot of this.slots) {
        const { box, layout, place } = slot;
        const p = slot.toGrid.mul(vec4(positionWorld, 1)).xyz.toVar();
        const outside = max(
          max(box.x.sub(p.x), p.x.sub(box.z)),
          max(box.y.sub(p.z), p.z.sub(box.w)),
        );
        const top = layout.x.add(layout.y.mul(layout.z.sub(1)));
        const above = max(layout.x.sub(p.y), p.y.sub(top));
        const share = place.w
          .mul(float(1).sub(clamp(max(outside, 0).div(layout.w), 0, 1)))
          .mul(float(1).sub(clamp(above.sub(1), 0, 1)))
          .toVar();
        If(share.greaterThan(0), () => {
          const fx = clamp(p.x.sub(box.x).div(layout.w), 0, place.x.sub(1)).add(0.5).div(size.x);
          const fz = clamp(p.z.sub(box.y).div(layout.w), 0, place.y.sub(1))
            .add(place.z)
            .add(0.5)
            .div(size.z);
          const fy = clamp(p.y.sub(layout.x).div(layout.y), 0, layout.z.sub(1)).add(0.5);
          const texels = Array.from({ length: SLABS }, (_, k) =>
            // A level, not a sample with derivatives: this is inside a branch.
            atlas.sample(vec3(fx, fy.add(layout.z.mul(k)).div(size.y), fz)).level(float(0)),
          );
          const c = Array.from({ length: 9 }, (_, i) => {
            const at = (j: number): Node<'float'> => {
              const t = texels[Math.floor(j / 4)];
              return [t.x, t.y, t.z, t.w][j % 4];
            };
            return vec3(at(i * 3), at(i * 3 + 1), at(i * 3 + 2));
          });
          // The grid's light is in its own frame: the normal goes there to read it.
          const n = normalize(slot.toGridNormal.mul(normalWorld));
          total.addAssign(max(irradianceOf(c, n), vec3(0)).mul(share));
          cover.addAssign(share);
        });
      }
      // Grids that overlap share the point; the sky goes where any grid covers.
      const grid = total.div(max(cover, 1));
      return grid.sub(irradianceOf(sky, normalWorld).mul(min(cover, 1)));
    })();
    return this.irradiance;
  }

  /** Let the texture go. */
  dispose(): void {
    this.texture.dispose();
  }
}

/**
 * The engine's light for meshes in a light probe grid: one in the scene carries every grid
 * ({@link MeshProbeState}). Registered on the renderer by {@link createMeshLightProbes}.
 */
export class GridProbeLight extends Light {
  readonly isGridProbeLight = true;
  readonly state: MeshProbeState;

  /**
   * @param state The grids it reads.
   */
  constructor(state: MeshProbeState) {
    super(0xffffff, 1);
    (this as { type: string }).type = 'GridProbeLight';
    this.state = state;
  }
}

/** The node three builds for a {@link GridProbeLight} in each lit material. */
export class GridProbeLightNode extends AnalyticLightNode<GridProbeLight> {
  static get type(): string {
    return 'GridProbeLightNode';
  }

  /**
   * @param light The light.
   */
  constructor(light: GridProbeLight | null = null) {
    super(light);
    // Each render, not each frame: a render's camera decides which sky lights it has.
    this.updateType = NodeUpdateType.RENDER;
  }

  /**
   * Before each render: brings the places (once a frame) and the sky this render's camera sees,
   * which the grids stand in for, up to date.
   *
   * @param frame Three's frame.
   * @returns Nothing.
   */
  update(frame: NodeFrame): undefined {
    super.update(frame);
    const frameId = (frame as unknown as { frameId: number }).frameId;
    const scene = (frame as unknown as { scene: Object3D | null }).scene;
    const camera = (frame as unknown as { camera: Object3D | null }).camera;
    this.light?.state.refresh(frameId, scene, camera?.layers ?? null);
    return undefined;
  }

  /**
   * Adds the grid's light, less the sky's where a grid covers, to a lit material's irradiance.
   *
   * @param builder Three's node builder.
   * @returns Nothing.
   */
  setup(builder: NodeBuilder): null {
    const state = this.light?.state;
    if (!state) return null;
    const context = (builder as unknown as { context: { irradiance: Node<'vec3'> } }).context;
    // The light's colour times its intensity: 1 unless a game turns it down.
    const color = (this as unknown as { colorNode: Node<'vec3'> }).colorNode;
    context.irradiance.addAssign(state.irradianceNode().mul(color));
    return null;
  }
}

/** The renderer's node library, as far as a light type needs it. */
interface LightLibrary {
  readonly library: { addLight(nodeClass: unknown, lightClass: unknown): void };
}

/** Meshes lit from the grids of the places a game adds. */
export interface MeshLightProbes {
  /** The light in the scene (there once a place has come). */
  readonly light: GridProbeLight;
  /**
   * Light the meshes in a place from its grid.
   *
   * @param object The place's splat object.
   * @param grid Its grid.
   * @returns Nothing.
   */
  addPlace(object: Object3D, grid: LightProbeGridData): void;
  /**
   * Stop lighting meshes from a place's grid.
   *
   * @param object The place's splat object.
   * @returns Nothing.
   */
  removePlace(object: Object3D): void;
  /**
   * Let the texture go and take the light out of the scene.
   *
   * @returns Nothing.
   */
  dispose(): void;
}

/**
 * Light a scene's meshes from the grids of the places in it. The splat module does this itself
 * for every place whose `assets.json` entry names `lightProbes` (unless `meshLightProbes: false`).
 *
 * @param renderer The renderer: its node library learns the light.
 * @param scene The scene the light goes in.
 * @param warn Where a place left out is said.
 * @returns The meshes' grids.
 * @throws {TypeError} When the renderer has no node library (three's `WebGPURenderer` has one).
 *
 * @example
 * ```ts
 * import { createMeshLightProbes, lightProbesOf } from 'gameable/splat';
 *
 * const probes = createMeshLightProbes(renderer, scene);
 * const grid = lightProbesOf(place);
 * if (grid) probes.addPlace(place, grid);
 * ```
 */
export function createMeshLightProbes(
  renderer: LightLibrary,
  scene: Object3D,
  warn: (message: string) => void = console.warn,
): MeshLightProbes {
  if (typeof (renderer as Partial<LightLibrary>).library?.addLight !== 'function')
    throw new TypeError('Mesh light probes need a renderer with a node library (WebGPURenderer)');
  renderer.library.addLight(GridProbeLightNode, GridProbeLight);
  const state = new MeshProbeState();
  const light = new GridProbeLight(state);
  light.name = 'mesh light probes';
  const repack = (): void => {
    for (const object of state.repack())
      warn(
        `@gameable/splat: "${object.name || 'a place'}" lights no meshes: at most ${String(MAX_MESH_PROBE_GRIDS)} places' grids fit, each under ${String(MAX_SIDE)} probes across, deep and (in layers x 7) high.`,
      );
  };
  return {
    light,
    addPlace(object, grid) {
      if (state.places.some((p) => p.object === object)) return;
      const frame = new Matrix4();
      if (grid.frame) frame.fromArray([...grid.frame]);
      state.places.push({ object, grid, frame });
      repack();
      if (light.parent === null) scene.add(light);
    },
    removePlace(object) {
      const at = state.places.findIndex((p) => p.object === object);
      if (at < 0) return;
      state.places.splice(at, 1);
      // The light stays: taking it out would change every lit material's lights and rebuild it.
      repack();
    },
    dispose() {
      light.removeFromParent();
      state.dispose();
    },
  };
}
