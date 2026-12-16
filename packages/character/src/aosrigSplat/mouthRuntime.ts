/**
 * The inside of an exported character's mouth, drawn: the head pack's teeth, gums, tongue
 * and mouth bag as a lit mesh, and the teeth's own points (`teeth.ply`) as a small splat of
 * their own, seen through the opening between the lips (`mouth.ts` says why, and holds every
 * number).
 *
 * THE MASK IS A SMALL OFFSCREEN TEXTURE, with a soft rim. Each frame the mouth is open:
 *
 *   1. The window: the studio's expressed head rim, with its neutral half-opening subtracted,
 *      narrowed across to 0.82 and inset 1.5 mm from both lips. It opens once its area / width
 *      reaches 1 mm. The old point-following windows remain available as 'drawn' and 'edges'.
 *   2. Two small renders over the mouth's rectangle of the screen (a view offset of the
 *      camera, 64 px buckets): the MASK (red: 0 on an outer ring to 1 on an inner ring about
 *      10 px in at a 1024 view — the soft rim; green: the lips' line's depth, pushed 10 mm
 *      back, less the window's centre depth) and the INSIDE (the mesh, opaque and lit, and
 *      the teeth's points depth-tested against it — so the bag's points behind the tongue
 *      stay hidden).
 *   3. In the frame: the inside is laid over the window's outline at the mask's opacity
 *      (draw order 997, before the character's splat at 1000), and the face's own points
 *      behind the lips' line fade by the same mask (the splat fork's edit 15), so outside the
 *      window nothing changes, inside it the lips' front points still draw over the teeth,
 *      and between the two there is no line.
 *
 * HOW IT MOVES. The mesh and the teeth's points are made by two GPU passes from the head's
 * expressed vertices, the buffer the face's bound splats read (the lower teeth ride the jaw),
 * then the body's head joint moves them like the face around them. The passes are TSL compute
 * nodes (`mouthNodes.ts`, reading the TSL head pass; the default, on WebGPU and the WebGL2
 * fallback) or, on the WGSL deformation path (`deform: 'wgsl'`), the WGSL shaders
 * `teeth_splat.wgsl` and `mouth_mesh.wgsl` reading the head pack's own vertex buffer.
 *
 * THE PACKAGE'S FROZEN MOUTH. A package that carries `mouth.glb` (and `mouth_texture.png`)
 * draws those meshes instead, through the same window, and never the teeth's points: the
 * glb's rest place, moved as the head's mouth vertices move, set back along the face's
 * forward so it sits behind the splat's lips (`mouthGlb.ts`), and coloured by `mode`: plain
 * colours, or the picture on the teeth, gums and tongue with the bag always plain dark red;
 * lit softly from the camera or unlit (`lit`). Drawn without its picture it shows the studio's
 * coloured parts (`look: 'studio'`, the default). Tala Me This draws Tala with it.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  HalfFloatType,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  NoBlending,
  NormalBlending,
  PerspectiveCamera,
  RenderTarget,
  RGBAFormat,
  SRGBColorSpace,
  Scene,
  StorageBufferAttribute,
  Texture,
  Vector2,
  Vector3,
  Vector4,
  type Camera,
  type Material,
  type Node,
  type Object3D,
  type ComputeNode,
  type StorageBufferNode,
  type WebGPURenderer,
} from 'three/webgpu';
import {
  Fn,
  If,
  attribute,
  dot,
  float,
  max,
  mix,
  modelViewMatrix,
  normalize,
  positionView,
  pow,
  screenUV,
  select,
  smoothstep,
  sRGBTransferOETF,
  storage,
  texture,
  uint,
  uniform,
  uv,
  varying,
  vec3,
  vec4,
  vertexIndex,
} from 'three/tsl';
import { mouthMeshWgsl, teethSplatWgsl } from '../generated/index.js';
import type { AosRigPack } from '../rig/gnm/gnmPack.js';
import type { SplatSink, SlotRange } from '../splatSink.js';
import { parseGaussianPly } from './format.js';
import {
  DRAWN_OPEN_FULL_M,
  DRAWN_OPEN_START_M,
  FEATHER_OF_VIEW,
  OPEN_FULL_M,
  OPEN_START_M,
  WINDOW_PUSH_M,
  WINDOW_SIDE,
  buildLipEdges,
  buildMouthMesh,
  createVertexExpression,
  holdLips,
  screenRings,
  featherTriangles,
  lipEdgePoints,
  lipOpeningPoints,
  mouthShade,
  moveBoundPoints,
  openStrength,
  parseTeethBinding,
  restVertices,
  teethOffsets,
  windowCorners,
  windowPoints,
  windowRest,
  windowAreaOpening,
  type AosrigTeethFiles,
  type FaceSplats,
} from './mouth.js';
import { mapMouthGlb, mouthRecess, parseMouthGlb, type AosrigMouthMeshFiles } from './mouthGlb.js';
import {
  createMouthMeshNode,
  createTeethNode,
  type MouthHeadInput,
  type MouthMeshNode,
  type MouthPassNode,
} from './mouthNodes.js';
import { packGaussianChunk } from './packFast.js';
import { mouthPartLight, MOUTH_KEY_LINEAR } from './mouthMaterial.js';

export type { AosrigTeethFiles } from './mouth.js';
export type { AosrigMouthMeshFiles } from './mouthGlb.js';

/**
 * What a mouth built from the package's frozen meshes draws: nothing, the meshes in plain
 * colours, or the picture on the teeth, gums and tongue (the bag always plain).
 */
export type AosrigMouthMode = 'off' | 'plain' | 'textured';

/** Draw order of the inside laid over the window; the character's own splat draws at 1000. */
export const MOUTH_RENDER_ORDER = { inside: 997 } as const;

/** What the host supplies for a character's mouth. */
export interface AosrigMouthOptions {
  /**
   * A second splat sink for the teeth's points, with room for `teeth.json`'s count (the
   * teeth's points only: a package's frozen mouth has none).
   */
  sink?: SplatSink;
  /** Told when the mouth cannot be built; the character then draws without it. */
  onError?(error: unknown): void;
  /**
   * The frozen mouth's first mode (`AosrigMouth.mode`), when the package carries it. The
   * picture is fetched and uploaded only for 'textured'. Default 'off'.
   */
  mode?: AosrigMouthMode;
  /** The picture's side on the GPU, pixels (a phone may ask for 1024). Default: the file's. */
  textureSize?: number;
  /**
   * How a frozen mouth drawn without its picture looks: 'studio' (the default) or its alias 'parts', the teeth, gums and tongue in their part colours lit as the studio lights them (a key from
   * the camera's side and a small fill, both darkened toward the back of the mouth); or 'engine', the lighter, evenly
   * lit colours of the earlier engine. The picture is not changed.
   */
  look?: 'studio' | 'parts' | 'engine';
  /** The window's first rule (`AosrigMouth.window`). Default 'studio': the head rim's opening past rest. */
  window?: 'studio' | 'drawn' | 'edges';
  /**
   * The renderer, when `createAosrigSplat` is not given one; it is the same renderer. Kept for
   * older hosts.
   */
  renderer?: WebGPURenderer;
  /** On the WGSL path: the `GPUBuffer` behind a storage attribute (`@gameable/splat`'s `acquireStorageGPUBuffer`). */
  acquireBuffer?: (attribute: object) => GPUBuffer;
  /** Gives a storage attribute's buffers back (`@gameable/splat`'s `releaseStorageAttribute`). */
  releaseBuffer?: (attribute: object) => void;
}

/** A character's mouth interior, while it draws. */
export interface AosrigMouth {
  /** The inside laid over the window; already under the character's splat object. */
  readonly object3D: Object3D;
  /** The teeth's splat sink (drawn into the inside's own small render); null for a frozen mouth. */
  readonly teeth: SplatSink | null;
  /** Sizes: the teeth's points, the mesh, the rim, the lips' edge points and what moving them reads. */
  readonly stats: {
    points: number;
    vertices: number;
    triangles: number;
    rim: number;
    edgePoints: number;
    edgeVertices: number;
    coefficients: number;
  };
  /** Last parting in metres: polygon area / width for 'studio', the sampled lip points for the other windows. */
  readonly opening: number;
  /** How much of the inside showed on the last frame, 0..1. */
  readonly strength: number;
  /** Whether the inside was drawn on the last frame. */
  readonly open: boolean;
  /** The mouth's rectangle of the screen on the last open frame, drawing-buffer pixels. */
  readonly rect: { x: number; y: number; width: number; height: number };
  /** Draw the mouth interior at all. Off, the character draws exactly as one without it. */
  enabled: boolean;
  /** Turn the mesh or the teeth's points off (for comparisons); the mask stays. */
  layers: { mesh: boolean; teeth: boolean };
  /**
   * A frozen mouth's drawing (`AosrigMouthMode`); 'textured' without the picture draws
   * plain. Null for a mouth of the teeth's points.
   */
  mode: AosrigMouthMode | null;
  /** A frozen mouth lit softly from the camera (true, the default) or unlit. */
  lit: boolean;
  /** The frozen mouth's set-back along the face's forward, metres (0 for the teeth's points). */
  readonly setBack: number;
  /**
   * How far apart the lips' points must be for the inside to show, metres: nothing below
   * `start`, all from `full`. The drawn window's defaults are `DRAWN_OPEN_START_M` and
   * `DRAWN_OPEN_FULL_M` (1 and 2 mm, the studio's rule), the edge window's `OPEN_START_M` and
   * `OPEN_FULL_M`; a page may tune them.
   */
  thresholds: { start: number; full: number };
  /**
   * What the window's edges follow: 'studio' (the default), the expressed head rim minus its neutral opening,
   * inset 1.5 mm as pcMouth draws it; or 'drawn': the
   * lips a person sees, strip by strip across the whole mouth (their seen points' median move), and the inside shows
   * once they are `DRAWN_OPEN_START_M` apart on average across the mouth; or 'edges', the lips' edge points picked
   * at rest (the window before). Switching also switches `thresholds` to that window's own.
   */
  window: 'studio' | 'drawn' | 'edges';
  /**
   * The outline on the last open frame, in the world: the outer ring (mask 0) and the inner
   * ring (mask 1), x y z per rim point.
   *
   * @returns Copies of both.
   */
  outline(): { outer: Float32Array; inner: Float32Array };
  /**
   * Follow this frame's face, head joint and camera. Allocation-free.
   *
   * @param controls The head's control vector (expression first).
   * @param skin The head joint's skin matrix, column-major 4x4, into the splat's frame.
   * @param camera The camera the frame is drawn with.
   * @returns Whether the inside is drawn this frame.
   */
  update(controls: ArrayLike<number>, skin: ArrayLike<number>, camera: Camera): boolean;
  /** TSL: run the two passes (teeth, mesh) with `renderer.compute`, after the head pass. Nothing on the WGSL path. */
  dispatch(): void;
  /**
   * TSL: the passes to run this frame (teeth, mesh), each pointed at this character's buffers,
   * for a caller that runs them in its own `renderer.compute` call after the head pass (one
   * call a frame for the whole character). Empty while the mouth is shut and on the WGSL path.
   *
   * @returns The compute nodes, in order.
   */
  passes(): ComputeNode[];
  /** WGSL: record the two dispatches (teeth, mesh) into the skin pass, after the head's blend. Nothing on the TSL path. */
  encode(pass: GPUComputePassEncoder): void;
  /**
   * TSL: build the two passes' pipelines and the mask's and the inside's programs ahead of the
   * first open frame (three builds them synchronously inside that frame otherwise). Once; a
   * failure is warned and left to that frame. Nothing on the WGSL path (its pipelines were built
   * through the device's async call already).
   *
   * @returns Resolves once everything is built.
   */
  compile(): Promise<void>;
  /** The two small renders (mask, inside), after the dispatches were submitted. */
  drawOffscreen(): void;
  /** Free what the mouth owns and take its objects out of the scene. */
  dispose(): void;
}

/** The light: from the camera, a little above, warm white; plus a fill of each part's own colour. */
const LIGHT = { tiltDeg: 22 };
/** How much each part shines (the pack's look has only colour and gloss). */
const SPECULAR: Record<string, number> = { teeth: 0.28, gums: 0.18, tongue: 0.15 };
const SPECULAR_DEFAULT = 0.05;
/** A frozen mouth's plain colours (sRGB), and the bag's in every mode. */
const PLAIN: Record<string, string> = {
  teeth: '#EDE7DC',
  gums: '#B5525A',
  tongue: '#C4646E',
  bag: '#3A0A0C',
};
/** The studio's shine for each part (webapp viewer/mouthInside.ts MOUTH_LOOK): gloss 0..1 and how much. */
const STUDIO_LOOK: Record<string, { gloss: number; specular: number }> = {
  teeth: { gloss: 0.62, specular: 0.28 },
  gums: { gloss: 0.55, specular: 0.18 },
  tongue: { gloss: 0.5, specular: 0.15 },
  bag: { gloss: 0.35, specular: 0.05 },
};
/** A frozen mouth's soft light: this much everywhere, the rest from the camera's side. */
const SOFT_FILL = 0.55;
/** The mouth's rectangle is rounded up to this many pixels, so its targets rarely resize. */
const RECT_STEP = 64;
/** And kept this far clear of the outline. */
const RECT_MARGIN = 8;

/** The WGSL half's inputs: the device, the head pack's own vertex buffer, and how to reach a storage attribute's buffer. */
export interface AosrigMouthWgsl {
  readonly device: GPUDevice;
  readonly headVerts: GPUBuffer;
  readonly acquireBuffer: (attribute: object) => GPUBuffer;
}

/**
 * Build a character's mouth interior. Called by `createAosrigSplat` when the package
 * carries the teeth's files (or its frozen mouth) and the head pack its mouth.
 *
 * @param o The head pack, the teeth's files or the frozen mouth's, the face's own points, the
 *   character's splat sink, the host's options, the renderer, and the GPU half: the TSL head
 *   pass's output (`head`, the default) or the WGSL path's device and buffers (`wgsl`).
 * @returns The running mouth.
 */
export async function createAosrigMouth(o: {
  pack: AosRigPack;
  /** The teeth's own points (the earlier mouth), or: */
  teeth?: AosrigTeethFiles;
  /** the package's frozen mouth (`mouth.glb`, the picture). */
  frozen?: AosrigMouthMeshFiles;
  plyShift: [number, number, number];
  face: FaceSplats;
  character: SplatSink;
  options: AosrigMouthOptions;
  /** The renderer: runs the passes and the mask's and the inside's two small renders. */
  renderer?: WebGPURenderer;
  /** True on the WebGL2 fallback (TSL only). */
  webgl?: boolean;
  /** Gives a storage attribute's buffers back (`@gameable/splat`'s `releaseStorageAttribute`). */
  releaseBuffer?: (attribute: object) => void;
  /** The TSL passes (the default): the head pass's output (its expressed vertices), which both passes read. */
  head?: MouthHeadInput;
  /** The WGSL passes instead: the device, the head pack's vertex buffer, the storage attribute's buffer. */
  wgsl?: AosrigMouthWgsl;
}): Promise<AosrigMouth> {
  const { pack, teeth, frozen, character, options } = o;
  const renderer = o.renderer ?? options.renderer;
  const releaseBuffer = o.releaseBuffer ?? options.releaseBuffer;
  const webgl = o.webgl === true;
  if (!renderer) throw new Error('aosrig-splat: the mouth needs the renderer');
  if (!pack.mouth) throw new Error('aosrig-splat: the head pack has no mouth');
  if (!teeth && !frozen) throw new Error('aosrig-splat: neither the teeth nor a frozen mouth');
  if (!character.setFragmentAlpha)
    throw new Error("aosrig-splat: the character's splat cannot fade its points");
  // The GPU half: the TSL head pass's output, or the WGSL path's device and buffers.
  const wgsl: AosrigMouthWgsl | null = o.wgsl
    ? {
        device: o.wgsl.device,
        headVerts: o.wgsl.headVerts,
        acquireBuffer: o.wgsl.acquireBuffer,
      }
    : null;
  const headInput = o.head ?? null;
  if (!wgsl && !headInput)
    throw new Error(
      "aosrig-splat: the mouth needs the head pass's output or the WGSL path's buffers",
    );
  if (wgsl && webgl) throw new Error('aosrig-splat: the WGSL mouth runs on WebGPU only');
  const owned: GPUBuffer[] = [];
  const makeBuffer = (label: string, data: ArrayBufferView, usage: number): GPUBuffer => {
    const device = (wgsl as AosrigMouthWgsl).device;
    const buffer = device.createBuffer({
      label,
      size: Math.max(16, Math.ceil(data.byteLength / 4) * 4),
      usage: usage | GPUBufferUsage.COPY_DST,
    });
    owned.push(buffer);
    device.queue.writeBuffer(buffer, 0, data.buffer, data.byteOffset, data.byteLength);
    return buffer;
  };
  let range: SlotRange | undefined;
  const attributes: object[] = [];
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const targets: RenderTarget[] = [];
  let composite: Mesh | undefined;
  let faceFaded = false;
  let picture: Texture | undefined;
  let bitmap: ImageBitmap | undefined;
  try {
    // ---- the data
    const mesh = buildMouthMesh(pack.mouth);
    const rest = restVertices(pack);
    const edges = buildLipEdges({ pack, mesh, rest, splats: o.face });
    const edgeExpression = createVertexExpression(pack, edges.verts);
    // the drawn lips' own points (the default window)
    const drawnExpression = edges.drawn
      ? createVertexExpression(pack, edges.drawn.points.verts)
      : null;
    // The mesh sits where the points were fitted (the teeth's), or where the package froze it
    // set back along the face's forward (a frozen mouth): `shift`, and the set-back alone
    // (the lips' line is found by taking it off again).
    let shift: [number, number, number];
    let setBack: [number, number, number];
    let setBackM = 0;
    let offsets: Float32Array | null = null;
    let laid: ReturnType<typeof mapMouthGlb> | null = null;
    let n = 0;
    let teethSink: SplatSink | null = null;
    let teethNode: MouthPassNode | null = null;
    let teethGpu: {
      params: ArrayBuffer;
      paramsF: Float32Array;
      uniform: GPUBuffer;
      pipeline: GPUComputePipeline;
      inputs: GPUBindGroup;
      outputs: GPUBindGroup;
    } | null = null;
    let teethSrgbOutput: { value: number } | null = null;
    if (teeth) {
      const binding = parseTeethBinding(teeth.binding, pack.vertexCount);
      if (binding.count !== teeth.info.points)
        throw new Error('aosrig-splat: teeth.json and teeth.bin disagree on the count');
      const ply = parseGaussianPly(teeth.ply, binding.count);
      n = binding.count;
      const { records } = packGaussianChunk(
        ply,
        new Float32Array(n * 28),
        [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
        0,
        n,
      );
      const centres = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) centres.set(records.subarray(i * 44, i * 44 + 3), i * 3);
      const fitted = teethOffsets(centres, binding, rest, o.plyShift);
      // The mesh sits where the points were fitted: the studio's set-back plus the
      // millimetre between its registration of the head and the pack's. The set-back alone is
      // taken off again to find the lips' line.
      shift = fitted.mean;
      setBack = [binding.setBack[0], binding.setBack[1], binding.setBack[2]];

      // ---- the teeth's points: 24 lanes each (tri, bary + height, offset, covariance, colour)
      const points = new Float32Array(n * 24);
      const pointsU = new Uint32Array(points.buffer);
      for (let i = 0; i < n; i++) {
        const o24 = i * 24,
          o44 = i * 44;
        pointsU.set(binding.tri.subarray(i * 3, i * 3 + 3), o24);
        points.set(binding.bary.subarray(i * 3, i * 3 + 3), o24 + 4);
        points[o24 + 7] = binding.height[i];
        points.set(fitted.offsets.subarray(i * 3, i * 3 + 3), o24 + 8);
        points.set(records.subarray(o44 + 4, o44 + 12), o24 + 12);
        points.set(records.subarray(o44 + 12, o44 + 16), o24 + 20);
      }
      const sink = options.sink;
      if (!sink) throw new Error('aosrig-splat: the teeth have no sink');
      teethSink = sink;
      if (sink.capacity < n) throw new Error('aosrig-splat: the teeth sink is too small');
      range = sink.allocate(n);
      let cx = 0,
        cy = 0,
        cz = 0;
      for (let i = 0; i < n; i++) {
        cx += centres[i * 3];
        cy += centres[i * 3 + 1];
        cz += centres[i * 3 + 2];
      }
      // The head moves within the character's frame as it animates; half a metre covers it
      // and still gives the sort a quarter-millimetre per depth bin.
      sink.setBoundingSphere([cx / n, cy / n, cz / n], 0.5);
      if (wgsl) {
        const params = new ArrayBuffer(80);
        const paramsU = new Uint32Array(params),
          paramsF = new Float32Array(params);
        paramsU.set([n, range.offset, 0, 0]);
        const uniformBuffer = makeBuffer(
          'aosrig-mouth teeth params',
          paramsF,
          GPUBufferUsage.UNIFORM,
        );
        const pipeline = await wgsl.device.createComputePipelineAsync({
          layout: 'auto',
          compute: {
            module: wgsl.device.createShaderModule({
              code: teethSplatWgsl,
              label: 'aosrig-mouth teeth',
            }),
            entryPoint: 'main',
          },
        });
        const inputs = wgsl.device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            makeBuffer('aosrig-mouth teeth points', points, GPUBufferUsage.STORAGE),
            wgsl.headVerts,
            uniformBuffer,
          ].map((buffer, i) => ({ binding: i, resource: { buffer } })),
        });
        const outputs = wgsl.device.createBindGroup({
          layout: pipeline.getBindGroupLayout(1),
          entries: [
            sink.buffers.center,
            sink.buffers.covarianceA,
            sink.buffers.covarianceB,
            sink.buffers.color,
          ].map((buffer, i) => ({ binding: i, resource: { buffer } })),
        });
        teethGpu = { params, paramsF, uniform: uniformBuffer, pipeline, inputs, outputs };
      } else {
        if (!sink.nodes || sink.storageCapacity === undefined)
          throw new Error('aosrig-splat: the teeth sink has no storage nodes');
        teethNode = createTeethNode({
          points,
          count: n,
          offset: range.offset,
          head: headInput as MouthHeadInput,
          outputs: sink.nodes,
          storageCapacity: sink.storageCapacity,
          webgl,
          // on WebGPU every character's teeth ride one node
          ...(webgl ? {} : { renderer }),
        });
        attributes.push(...teethNode.attributes);
      }
      // The teeth splat is depth-tested against the mesh in the inside's render.
      const teethMaterial = (sink.object3D as Partial<Mesh>).material as Material | undefined;
      if (teethMaterial) {
        teethMaterial.depthTest = true;
        teethMaterial.depthWrite = false;
      }
      // An sRGB teeth splat (fork edit 20) draws only while its `srgbOutput` is 1, and leaves the
      // vertex stage encoded to sRGB. The inside's render is not the sRGB pass, so it turns the teeth
      // on itself, and the mesh is encoded too: the inside's target then holds sRGB values
      // throughout, the teeth blended over the mesh on them as the studio does.
      teethSrgbOutput =
        (sink.object3D as { srgbOutput?: { value: number } | null }).srgbOutput ?? null;
    } else {
      // The package's frozen mouth: its rest place per vertex, and the set-back the package
      // states or the lips' own (the studio's rule at the lips' inner rim).
      const files = frozen as AosrigMouthMeshFiles;
      laid = mapMouthGlb(parseMouthGlb(files.glb), mesh, rest);
      offsets = laid.offsets;
      setBackM = files.info.setBackM ?? mouthRecess(o.face, rest, mesh.rim, edges.forward);
      const f = edges.forward;
      setBack = [-f[0] * setBackM, -f[1] * setBackM, -f[2] * setBackM];
      shift = setBack;
      if (files.texture && options.mode === 'textured') {
        const size = options.textureSize;
        bitmap = await createImageBitmap(
          new Blob([files.texture as Uint8Array<ArrayBuffer>], { type: 'image/png' }),
          size ? { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' } : {},
        );
        picture = new Texture(bitmap);
        picture.name = 'aosrig-mouth picture';
        picture.colorSpace = SRGBColorSpace;
        // glTF's texture coordinates: v runs down the picture, so no flip on upload.
        picture.flipY = false;
        picture.needsUpdate = true;
      }
    }

    // ---- the mesh: its vertices on the GPU, two vec4 each
    const nv = mesh.ids.length;
    const shade = mouthShade(mesh, rest);
    // pcMouth sends normalized byte vertex colours, with no vertex-colour gamma conversion.
    for (let i = 0; i < shade.length; i++) shade[i] = Math.round(shade[i] * 255) / 255;
    let meshNode: MouthMeshNode | null = null;
    let meshWgsl: {
      attribute: StorageBufferAttribute;
      params: Float32Array;
      uniform: GPUBuffer;
      pipeline: GPUComputePipeline;
      group: GPUBindGroup;
    } | null = null;
    let read: StorageBufferNode<'vec4'>;
    if (wgsl) {
      const meshVerts = new ArrayBuffer(nv * 32);
      const meshVertsF = new Float32Array(meshVerts);
      const meshVertsU = new Uint32Array(meshVerts);
      for (let i = 0; i < nv; i++) {
        meshVertsU[i * 8] = mesh.ids[i];
        meshVertsF[i * 8 + 1] = shade[i];
        if (offsets) meshVertsF.set(offsets.subarray(i * 3, i * 3 + 3), i * 8 + 4);
      }
      const meshAttribute = new StorageBufferAttribute(new Float32Array(nv * 8), 4);
      attributes.push(meshAttribute);
      const meshOut = wgsl.acquireBuffer(meshAttribute);
      const meshParams = new Float32Array(24);
      new Uint32Array(meshParams.buffer).set([nv, 0, 0, 0]);
      meshParams.set([shift[0], shift[1], shift[2], 0], 4);
      const meshUniform = makeBuffer(
        'aosrig-mouth mesh params',
        meshParams,
        GPUBufferUsage.UNIFORM,
      );
      const meshPipeline = await wgsl.device.createComputePipelineAsync({
        layout: 'auto',
        compute: {
          module: wgsl.device.createShaderModule({
            code: mouthMeshWgsl,
            label: 'aosrig-mouth mesh',
          }),
          entryPoint: 'main',
        },
      });
      const meshGroup = wgsl.device.createBindGroup({
        layout: meshPipeline.getBindGroupLayout(0),
        entries: [
          makeBuffer(
            'aosrig-mouth mesh vertices',
            new Uint8Array(meshVerts),
            GPUBufferUsage.STORAGE,
          ),
          makeBuffer('aosrig-mouth mesh adjacency', mesh.adjStart, GPUBufferUsage.STORAGE),
          makeBuffer('aosrig-mouth mesh triangles', mesh.adjTris, GPUBufferUsage.STORAGE),
          wgsl.headVerts,
          meshUniform,
          meshOut,
        ].map((buffer, i) => ({ binding: i, resource: { buffer } })),
      });
      meshWgsl = {
        attribute: meshAttribute,
        params: meshParams,
        uniform: meshUniform,
        pipeline: meshPipeline,
        group: meshGroup,
      };
      read = storage(meshAttribute, 'vec4', nv * 2).toReadOnly();
    } else {
      meshNode = createMouthMeshNode({
        ids: mesh.ids,
        shade,
        adjStart: mesh.adjStart,
        adjTris: mesh.adjTris,
        shift,
        ...(offsets ? { offsets } : {}),
        head: headInput as MouthHeadInput,
        webgl,
        // on WebGPU every mouth of the same vertex count rides one node
        ...(webgl ? {} : { renderer }),
      });
      attributes.push(...meshNode.attributes);
      read = storage(meshNode.output, 'vec4', meshNode.capacity).toReadOnly();
      if (webgl) read.setPBO(true);
    }
    // Named: an unnamed buffer is named by its node's id, and every character's mouth would
    // compile its own drawing program (14 on Millennial's seven).
    read.setName('mouthMeshRead');

    // ---- the inside's render: the mesh (opaque, lit from the camera) and the teeth's points
    // A frozen mouth draws corner by corner (each its own texture coordinate), each reading
    // its mesh vertex; the teeth's mouth draws the mesh's vertices themselves.
    const source = laid ? uint(attribute('meshVertex', 'float')) : vertexIndex;
    const atVertex = read.element(source.mul(2));
    const normalView = varying(
      modelViewMatrix.mul(vec4(read.element(source.mul(2).add(1)).xyz, 0)).xyz,
    );
    const shadeV = varying(atVertex.w);
    const texturedU = uniform(0);
    const litU = uniform(1);
    const tilt = (LIGHT.tiltDeg * Math.PI) / 180;
    const lightDir = vec3(0, Math.sin(tilt), Math.cos(tilt));
    const lightRgb = vec3(MOUTH_KEY_LINEAR[0], MOUTH_KEY_LINEAR[1], MOUTH_KEY_LINEAR[2]);
    const encoded = (rgb: Node<'vec3'>): Node<'vec3'> =>
      teethSrgbOutput ? (sRGBTransferOETF(max(rgb, 0)) as unknown as Node<'vec3'>) : rgb;
    const partMaterials = mesh.groups.map((g, k) => {
      if (laid) {
        // plain colours, or the picture on the teeth, gums and tongue; the bag always plain
        const part = k === mesh.bag ? 'bag' : g.name;
        const look = options.look ?? 'studio';
        const studioLook = look !== 'engine';
        const plain = studioLook
          ? new Color().setRGB(g.color[0], g.color[1], g.color[2], SRGBColorSpace)
          : new Color(PLAIN[part] ?? '#808080');
        const flat = vec3(plain.r, plain.g, plain.b);
        const n0 = normalize(normalView);
        const view = normalize(positionView.negate());
        const nf = select(dot(n0, view).lessThan(0), n0.negate(), n0);
        // soft: a fill everywhere and a key from the camera's side, no shine; shaded deeper in
        const soft = float(SOFT_FILL)
          .add(max(dot(nf, lightDir), 0).mul(1 - SOFT_FILL))
          .mul(shadeV);
        const pictured = picture && part !== 'bag' ? texture(picture, uv()).rgb : null;
        let colour;
        if (studioLook) {
          // The studio's own light on a plain part (webapp viewer/pcMouth.ts partMaterial): a key from the camera's
          // side and a fill of the part's own colour, both taken toward black by the depth shade, and a little
          // shine; the darker colours. The picture, when drawn, as before.
          const shiny = STUDIO_LOOK[part] ?? STUDIO_LOOK.bag;
          const studio = mouthPartLight(g.color, shiny.specular);
          const diffuse = vec3(...(studio.diffuse as [number, number, number]));
          const emission = vec3(...(studio.emission as [number, number, number]));
          const shine = pow(
            max(dot(nf, normalize(lightDir.add(view))), 0),
            float(2 ** (11 * shiny.gloss)),
          ).mul(studio.specular);
          const lit = diffuse
            .mul(lightRgb.mul(max(dot(nf, lightDir), 0)))
            .add(emission)
            .mul(shadeV)
            .add(lightRgb.mul(shine));
          const plainColour = mix(flat, lit, litU);
          colour = pictured
            ? mix(plainColour, pictured.mul(mix(float(1), soft, litU)), texturedU)
            : plainColour;
        } else {
          const albedo = pictured ? mix(flat, pictured, texturedU) : flat;
          colour = albedo.mul(mix(float(1), soft, litU));
        }
        const m = new MeshBasicNodeMaterial();
        m.name = `aosrig-mouth ${part}`;
        m.positionNode = atVertex.xyz;
        m.colorNode = vec4(encoded(colour), 1);
        m.side = DoubleSide;
        m.fog = false;
        m.depthTest = true;
        m.depthWrite = true;
        materials.push(m);
        return m;
      }
      const studio = mouthPartLight(g.color, SPECULAR[g.name] ?? SPECULAR_DEFAULT);
      // The studio's gloss 0..1 as a Blinn exponent (2^(11 g)).
      const shininess = Math.pow(2, 11 * g.gloss);
      const m = new MeshBasicNodeMaterial();
      m.name = `aosrig-mouth ${g.name}`;
      m.positionNode = atVertex.xyz;
      const n0 = normalize(normalView);
      const view = normalize(positionView.negate());
      // Lit from whichever side is seen: the bag and tongue are seen from inside and behind.
      const nf = select(dot(n0, view).lessThan(0), n0.negate(), n0);
      const diffuse = max(dot(nf, lightDir), 0);
      const spec = pow(max(dot(nf, normalize(lightDir.add(view))), 0), float(shininess)).mul(
        studio.specular,
      );
      const rgb = vec3(...(studio.diffuse as [number, number, number]))
        .mul(lightRgb.mul(diffuse))
        .add(vec3(...(studio.emission as [number, number, number])))
        .mul(shadeV)
        .add(lightRgb.mul(spec));
      m.colorNode = vec4(encoded(rgb), 1);
      m.side = DoubleSide;
      m.fog = false;
      m.depthTest = true;
      m.depthWrite = true;
      materials.push(m);
      return m;
    });
    const meshGeometry = new BufferGeometry();
    geometries.push(meshGeometry);
    const restPos = new Float32Array(nv * 3);
    for (let i = 0; i < nv; i++)
      for (let c = 0; c < 3; c++)
        restPos[i * 3 + c] =
          rest[mesh.ids[i] * 3 + c] + (offsets ? offsets[i * 3 + c] : 0) + shift[c];
    if (laid) {
      const nc = laid.vertex.length;
      const cornerPos = new Float32Array(nc * 3);
      const cornerVertex = new Float32Array(nc);
      for (let j = 0; j < nc; j++) {
        cornerVertex[j] = laid.vertex[j];
        cornerPos.set(restPos.subarray(laid.vertex[j] * 3, laid.vertex[j] * 3 + 3), j * 3);
      }
      meshGeometry.setAttribute('position', new BufferAttribute(cornerPos, 3));
      meshGeometry.setAttribute('uv', new BufferAttribute(laid.uv, 2));
      meshGeometry.setAttribute('meshVertex', new BufferAttribute(cornerVertex, 1));
    } else {
      meshGeometry.setAttribute('position', new BufferAttribute(restPos, 3));
      meshGeometry.setIndex(new BufferAttribute(mesh.tris, 1));
    }
    for (let k = 0; k < mesh.groups.length; k++)
      meshGeometry.addGroup(
        mesh.partStart[k] * 3,
        (mesh.partStart[k + 1] - mesh.partStart[k]) * 3,
        k,
      );
    const meshObject = new Mesh(meshGeometry, partMaterials);
    meshObject.name = 'aosrig-mouth mesh';
    meshObject.frustumCulled = false;
    const insideScene = new Scene();
    insideScene.name = 'aosrig-mouth inside';
    const insideRoot = new Group();
    insideRoot.matrixAutoUpdate = false;
    insideRoot.add(meshObject);
    if (teethSink) insideRoot.add(teethSink.object3D);
    insideScene.add(insideRoot);

    // ---- the window's geometry: outer ring (mask 0), inner ring (mask 1), centre
    const nr = mesh.rim.length;
    const ringVerts = 2 * nr + 1;
    const ringPositions = new BufferAttribute(new Float32Array(ringVerts * 3), 3);
    ringPositions.setUsage(DynamicDrawUsage);
    const ringDepth = new BufferAttribute(new Float32Array(ringVerts), 1);
    ringDepth.setUsage(DynamicDrawUsage);
    const ringAlpha = new BufferAttribute(new Float32Array(ringVerts), 1);
    ringAlpha.setUsage(DynamicDrawUsage);
    const innerValue = (ringAlpha.array as Float32Array).subarray(nr, 2 * nr);
    const ringGeometry = new BufferGeometry();
    geometries.push(ringGeometry);
    ringGeometry.setAttribute('position', ringPositions);
    ringGeometry.setAttribute('maskAlpha', ringAlpha);
    ringGeometry.setAttribute('wallDepth', ringDepth);
    const restT = new Float64Array(nr);
    for (let k = 0; k < nr; k++)
      restT[k] =
        edges.base[k * 3] * edges.across[0] +
        edges.base[k * 3 + 1] * edges.across[1] +
        edges.base[k * 3 + 2] * edges.across[2];
    ringGeometry.setIndex(new BufferAttribute(featherTriangles(edges.lip, restT), 1));

    // the mask: red the soft rim (times how open the lips are), green the lips' line's depth
    const strengthU = uniform(0);
    const maskMaterial = new MeshBasicNodeMaterial();
    materials.push(maskMaterial);
    maskMaterial.name = 'aosrig-mouth mask';
    maskMaterial.colorNode = vec4(
      attribute('maskAlpha', 'float').mul(strengthU),
      attribute('wallDepth', 'float'),
      0,
      1,
    );
    maskMaterial.blending = NoBlending;
    maskMaterial.depthTest = false;
    maskMaterial.depthWrite = false;
    maskMaterial.side = DoubleSide;
    maskMaterial.fog = false;
    const maskObject = new Mesh(ringGeometry, maskMaterial);
    maskObject.name = 'aosrig-mouth mask';
    maskObject.frustumCulled = false;
    const maskScene = new Scene();
    maskScene.name = 'aosrig-mouth mask';
    const maskRoot = new Group();
    maskRoot.matrixAutoUpdate = false;
    maskRoot.add(maskObject);
    maskScene.add(maskRoot);

    const makeTarget = (depth: boolean): RenderTarget => {
      const t = new RenderTarget(RECT_STEP, RECT_STEP, {
        type: HalfFloatType,
        format: RGBAFormat,
        depthBuffer: depth,
        generateMipmaps: false,
      });
      targets.push(t);
      return t;
    };
    const maskTarget = makeTarget(false);
    const insideTarget = makeTarget(true);
    // the mouth's rectangle in screen uv (x, y from the top, width, height)
    const rectU = uniform(new Vector4(0, 0, 1, 1));
    const refU = uniform(0);
    const activeU = uniform(0);
    const rectUv = screenUV.sub(rectU.xy).div(rectU.zw);

    // laid over the window in the frame: the inside at the mask's opacity
    const compositeMaterial = new MeshBasicNodeMaterial();
    materials.push(compositeMaterial);
    compositeMaterial.name = 'aosrig-mouth inside';
    const insideTexel = texture(insideTarget.texture, rectUv);
    const maskTexel = texture(maskTarget.texture, rectUv);
    // Beside an sRGB character, whose splat only the sRGB pass (gameable/core's attachSrgbPass)
    // draws, the inside is drawn there too, as sRGB values as the splats are: `srgbOutput` is 1
    // while the pass draws it and 0 (nothing drawn) otherwise. Beside a linear one it stays in the
    // app's pass, as it is.
    const srgbSplats: object[] = [];
    character.object3D.traverse((node) => {
      if ((node as { srgbOutput?: unknown }).srgbOutput != null) srgbSplats.push(node);
    });
    const srgbOutput = srgbSplats.length > 0 ? uniform(0) : null;
    const insideAlpha = smoothstep(0, 1, maskTexel.r).mul(insideTexel.a);
    // The inside's target is already sRGB when the teeth are (see teethSrgbOutput); a linear
    // inside beside an sRGB character is encoded here.
    const insideRgb = (srgbOutput && !teethSrgbOutput
      ? sRGBTransferOETF(max(insideTexel.rgb, 0))
      : insideTexel.rgb) as unknown as Node<'vec3'>;
    compositeMaterial.colorNode = srgbOutput
      ? vec4(insideRgb, insideAlpha.mul(srgbOutput))
      : vec4(insideTexel.rgb, insideAlpha);
    compositeMaterial.transparent = true;
    compositeMaterial.blending = NormalBlending;
    compositeMaterial.depthTest = true;
    compositeMaterial.depthWrite = false;
    compositeMaterial.side = DoubleSide;
    compositeMaterial.fog = false;
    const compositeMesh = new Mesh(ringGeometry, compositeMaterial);
    if (srgbOutput) Object.assign(compositeMesh, { srgbOutput });
    composite = compositeMesh;
    compositeMesh.name = 'aosrig-mouth inside';
    compositeMesh.renderOrder = MOUTH_RENDER_ORDER.inside;
    compositeMesh.frustumCulled = false;
    compositeMesh.visible = false;
    character.object3D.add(compositeMesh);

    // the face's points behind the lips' line fade by the mask where the inside shows
    const faceMask = texture(maskTarget.texture);
    character.setFragmentAlpha((view: Node) =>
      Fn(() => {
        const factor = float(1).toVar();
        const uvr = rectUv.toVar();
        If(
          activeU
            .greaterThan(0.5)
            .and(uvr.x.greaterThan(0))
            .and(uvr.x.lessThan(1))
            .and(uvr.y.greaterThan(0))
            .and(uvr.y.lessThan(1)),
          () => {
            const s = faceMask.sample(uvr).level(float(0)).toVar();
            const depth = (view as unknown as ReturnType<typeof vec3>).z.negate();
            // pcMouth's wall stands 10 mm behind the lip fan; only points behind it fade by the rim mask.
            const behind = select(depth.greaterThan(refU.add(s.g)), float(1), float(0));
            factor.assign(float(1).sub(smoothstep(0, 1, s.r).mul(behind)));
          },
        );
        return factor;
      })(),
    );
    faceFaded = true;

    // ---- per frame, on the CPU: the window from the lips' points
    const cornerIds = [...edges.lip.keys()].filter((k) => edges.lip[k] === 2);
    const corners: [number, number] =
      cornerIds.length === 2 ? [cornerIds[0], cornerIds[1]] : windowCorners(edges.base);
    const windowLip = edges.lip;
    const rimRest = new Float32Array(nr * 3);
    for (let i = 0; i < nr; i++)
      for (let c = 0; c < 3; c++) rimRest[i * 3 + c] = rest[mesh.rim[i] * 3 + c];
    const rimOffsets = windowRest(rimRest, corners);
    const rimExpression = createVertexExpression(pack, mesh.rim);
    const rimMoved = new Float32Array(nr * 3);
    const vpos = new Float32Array(edges.verts.length * 3);
    const movedPts = new Float64Array(edges.blend.length * 3);
    const drawnVpos = new Float32Array((edges.drawn?.points.verts.length ?? 0) * 3);
    const drawnMoved = new Float64Array((edges.drawn?.points.blend.length ?? 0) * 3);
    const requestedWindow = options.window ?? (options.look === 'engine' ? 'drawn' : 'studio');
    let windowRule: 'studio' | 'drawn' | 'edges' =
      requestedWindow === 'drawn' && !edges.drawn ? 'edges' : requestedWindow;
    const thresholdsOf = (rule: 'studio' | 'drawn' | 'edges'): { start: number; full: number } =>
      rule !== 'edges'
        ? { start: DRAWN_OPEN_START_M, full: DRAWN_OPEN_FULL_M }
        : { start: OPEN_START_M, full: OPEN_FULL_M };
    const stationPts = new Float64Array(nr * 3);
    const scratch = new Float64Array(nr * 7);
    const win = new Float32Array((nr + 1) * 3);
    const bound = new Float32Array(nr * 3),
      middle = new Float32Array(nr * 3);
    const boundPx = new Float32Array(nr * 2),
      middlePx = new Float32Array(nr * 2);
    const boundClip = new Float32Array(nr * 4);
    const outerPx = new Float32Array(nr * 2),
      innerPx = new Float32Array(nr * 2);
    const local = new Float32Array(ringVerts * 3);
    const clip = new Vector4(),
      toLocal = new Matrix4(),
      fromClip = new Matrix4();
    const worldOuter = new Float32Array(nr * 3),
      worldInner = new Float32Array(nr * 3);
    const lastControls = new Float32Array(pack.coeffCount).fill(Number.NaN);
    const toWorld = new Matrix4(),
      toView = new Matrix4(),
      viewProj = new Matrix4();
    const v3 = new Vector3(),
      size = new Vector2(),
      savedColor = new Color();
    const subCamera = new PerspectiveCamera();
    const rect = { x: 0, y: 0, width: 0, height: 0 };
    let opening = 0;
    let strength = 0;
    let open = false;
    let disposed = false;
    let compiled: Promise<void> | null = null;

    const mouth: AosrigMouth = {
      object3D: compositeMesh,
      teeth: teethSink,
      stats: {
        points: teeth ? n : 0,
        vertices: nv,
        triangles: mesh.tris.length / 3,
        rim: nr,
        edgePoints: edges.blend.length,
        edgeVertices: edges.verts.length,
        coefficients: edgeExpression.coefficients,
      },
      get opening() {
        return opening;
      },
      get strength() {
        return strength;
      },
      get open() {
        return open;
      },
      rect,
      enabled: true,
      layers: { mesh: true, teeth: true },
      mode: laid ? (options.mode ?? 'off') : null,
      lit: true,
      setBack: setBackM,
      thresholds: thresholdsOf(windowRule),
      get window() {
        return windowRule;
      },
      set window(rule: 'studio' | 'drawn' | 'edges') {
        const next = rule === 'drawn' && !edges.drawn ? 'edges' : rule;
        if (next === windowRule) return;
        windowRule = next;
        mouth.thresholds = thresholdsOf(next);
        lastControls.fill(Number.NaN);
      },
      outline() {
        return { outer: worldOuter.slice(), inner: worldInner.slice() };
      },
      update(controls, skin, camera) {
        if (disposed) return false;
        let moved = false;
        for (let e = 0; e < lastControls.length; e++) {
          const c = e < controls.length ? controls[e] : 0;
          if (c !== lastControls[e]) {
            lastControls[e] = c;
            moved = true;
          }
        }
        if (moved) {
          if (windowRule === 'studio') {
            rimExpression.evaluate(controls, rimMoved);
            for (let i = 0; i < stationPts.length; i++) stationPts[i] = rimMoved[i] - rimOffsets[i];
            opening = windowAreaOpening(stationPts, corners);
          } else if (windowRule === 'drawn' && edges.drawn && drawnExpression) {
            drawnExpression.evaluate(controls, drawnVpos);
            moveBoundPoints(edges.drawn.points, drawnVpos, drawnMoved);
            opening = lipOpeningPoints(edges, drawnMoved, stationPts, scratch);
          } else {
            edgeExpression.evaluate(controls, vpos);
            moveBoundPoints(edges, vpos, movedPts);
            opening = lipEdgePoints(edges, movedPts, stationPts, scratch);
          }
        }
        strength = openStrength(opening, mouth.thresholds.start, mouth.thresholds.full);
        activeU.value = 0;
        compositeMesh.visible = false;
        const cam = camera as PerspectiveCamera;
        open =
          mouth.enabled &&
          (!laid || (mouth.mode !== null && mouth.mode !== 'off')) &&
          strength > 0 &&
          cam.isPerspectiveCamera;
        if (!open) return false;
        // the window where the splat lips are (the mesh's shift: set back to meet them),
        // each lip held on its side of the middle line
        windowPoints(
          stationPts,
          win,
          null,
          corners,
          WINDOW_SIDE,
          windowRule === 'studio' ? 0.0015 : 0,
        );
        for (let j = 0; j < win.length; j += 3) {
          win[j] += shift[0];
          win[j + 1] += shift[1];
          win[j + 2] += shift[2];
        }
        holdLips(win, windowLip, edges.across, edges.up, bound, middle);
        const splatObject = character.object3D;
        splatObject.updateWorldMatrix(true, false);
        toWorld.copy(splatObject.matrixWorld);
        toLocal.copy(toWorld).invert();
        const scale = Math.cbrt(Math.abs(toWorld.determinant())) || 1;
        cam.updateMatrixWorld();
        renderer.getDrawingBufferSize(size);
        toView.multiplyMatrices(cam.matrixWorldInverse, toWorld);
        viewProj.multiplyMatrices(cam.projectionMatrix, toView);
        fromClip.copy(viewProj).invert();
        // on the screen: the held points and their middle-line points, in pixels
        const project = (
          src: Float32Array,
          k: number,
          px: Float32Array,
          keepClip: boolean,
        ): boolean => {
          const x = src[k * 3],
            y = src[k * 3 + 1],
            z = src[k * 3 + 2];
          clip
            .set(
              skin[0] * x + skin[4] * y + skin[8] * z + skin[12],
              skin[1] * x + skin[5] * y + skin[9] * z + skin[13],
              skin[2] * x + skin[6] * y + skin[10] * z + skin[14],
              1,
            )
            .applyMatrix4(viewProj);
          if (!(clip.w > 1e-6)) return false;
          px[k * 2] = ((clip.x / clip.w + 1) / 2) * size.x;
          px[k * 2 + 1] = ((1 - clip.y / clip.w) / 2) * size.y;
          if (keepClip) boundClip.set([clip.x, clip.y, clip.z, clip.w], k * 4);
          return true;
        };
        let visible = true;
        for (let k = 0; k < nr; k++) {
          visible =
            project(bound, k, boundPx, true) && project(middle, k, middlePx, false) && visible;
        }
        if (!visible) {
          open = false;
          return false;
        }
        // the soft rim: a fraction of the view's height, in pixels, from every side
        screenRings(
          boundPx,
          middlePx,
          windowLip,
          FEATHER_OF_VIEW * size.y,
          outerPx,
          innerPx,
          innerValue,
        );
        ringAlpha.needsUpdate = true;
        // back into the splat's frame, each ring point at its window point's depth
        const unproject = (px: Float32Array, k: number, at: number): void => {
          const w = boundClip[k * 4 + 3];
          clip
            .set(
              ((px[k * 2] / size.x) * 2 - 1) * w,
              (1 - (px[k * 2 + 1] / size.y) * 2) * w,
              boundClip[k * 4 + 2],
              w,
            )
            .applyMatrix4(fromClip);
          v3.set(clip.x / clip.w, clip.y / clip.w, clip.z / clip.w);
          local[at] = v3.x;
          local[at + 1] = v3.y;
          local[at + 2] = v3.z;
        };
        let x0 = Infinity,
          y0 = Infinity,
          x1 = -Infinity,
          y1 = -Infinity;
        for (let k = 0; k < nr; k++) {
          unproject(outerPx, k, k * 3);
          unproject(innerPx, k, (nr + k) * 3);
          x0 = Math.min(x0, outerPx[k * 2]);
          x1 = Math.max(x1, outerPx[k * 2]);
          y0 = Math.min(y0, outerPx[k * 2 + 1]);
          y1 = Math.max(y1, outerPx[k * 2 + 1]);
        }
        (ringPositions.array as Float32Array).set(local);
        ringPositions.needsUpdate = true;
        // the depths: the lips' line (the set-back undone) pushed back, less the window
        // centre's, in the view
        const [sbx, sby, sbz] = setBack;
        const viewDepthOf = (x: number, y: number, z: number): number =>
          -v3
            .set(
              skin[0] * x + skin[4] * y + skin[8] * z + skin[12],
              skin[1] * x + skin[5] * y + skin[9] * z + skin[13],
              skin[2] * x + skin[6] * y + skin[10] * z + skin[14],
            )
            .applyMatrix4(toView).z;
        const ref = viewDepthOf(win[nr * 3], win[nr * 3 + 1], win[nr * 3 + 2]);
        const depths = ringDepth.array as Float32Array;
        for (let k = 0; k < nr; k++) {
          const d =
            viewDepthOf(bound[k * 3] - sbx, bound[k * 3 + 1] - sby, bound[k * 3 + 2] - sbz) +
            WINDOW_PUSH_M * scale -
            ref;
          depths[k] = d;
          depths[nr + k] = d;
        }
        depths[2 * nr] =
          viewDepthOf(win[nr * 3] - sbx, win[nr * 3 + 1] - sby, win[nr * 3 + 2] - sbz) +
          WINDOW_PUSH_M * scale -
          ref;
        ringDepth.needsUpdate = true;
        refU.value = ref;
        for (let k = 0; k < nr; k++) {
          const i = k * 3,
            j = (nr + k) * 3;
          v3.set(local[i], local[i + 1], local[i + 2]).applyMatrix4(toWorld);
          worldOuter[i] = v3.x;
          worldOuter[i + 1] = v3.y;
          worldOuter[i + 2] = v3.z;
          v3.set(local[j], local[j + 1], local[j + 2]).applyMatrix4(toWorld);
          worldInner[i] = v3.x;
          worldInner[i + 1] = v3.y;
          worldInner[i + 2] = v3.z;
        }
        if (!(x1 > 0 && y1 > 0 && x0 < size.x && y0 < size.y)) {
          open = false;
          return false;
        }
        const w = Math.min(size.x, Math.ceil((x1 - x0 + 2 * RECT_MARGIN) / RECT_STEP) * RECT_STEP);
        const h = Math.min(size.y, Math.ceil((y1 - y0 + 2 * RECT_MARGIN) / RECT_STEP) * RECT_STEP);
        const x = Math.max(0, Math.min(size.x - w, Math.round((x0 + x1) / 2 - w / 2)));
        const y = Math.max(0, Math.min(size.y - h, Math.round((y0 + y1) / 2 - h / 2)));
        rect.x = x;
        rect.y = y;
        rect.width = w;
        rect.height = h;
        rectU.value.set(x / size.x, y / size.y, w / size.x, h / size.y);
        if (maskTarget.width !== w || maskTarget.height !== h) {
          maskTarget.setSize(w, h);
          insideTarget.setSize(w, h);
        }
        subCamera.copy(cam, false);
        cam.matrixWorld.decompose(subCamera.position, subCamera.quaternion, subCamera.scale);
        subCamera.setViewOffset(size.x, size.y, x, y, w, h);
        subCamera.updateMatrixWorld(true);
        strengthU.value = strength;
        maskRoot.matrix.copy(toWorld);
        maskRoot.matrixWorldNeedsUpdate = true;
        insideRoot.matrix.copy(toWorld);
        insideRoot.matrixWorldNeedsUpdate = true;
        meshObject.visible = mouth.layers.mesh;
        if (teethSink) teethSink.object3D.visible = mouth.layers.teeth;
        texturedU.value = mouth.mode === 'textured' ? 1 : 0;
        litU.value = mouth.lit ? 1 : 0;
        // the head joint, to whichever passes move the mesh and the teeth
        teethNode?.setSkin(skin);
        meshNode?.setSkin(skin);
        if (wgsl) {
          for (let k = 0; k < 16; k++) {
            if (teethGpu) teethGpu.paramsF[4 + k] = skin[k];
            if (meshWgsl) meshWgsl.params[8 + k] = skin[k];
          }
          if (teethGpu) wgsl.device.queue.writeBuffer(teethGpu.uniform, 0, teethGpu.params);
          if (meshWgsl) wgsl.device.queue.writeBuffer(meshWgsl.uniform, 0, meshWgsl.params);
        }
        return true;
      },
      compile() {
        compiled ??= (async () => {
          if (disposed || wgsl) return;
          const passes = [teethNode, meshNode].filter((pass) => pass !== null);
          // a pass of its own compiles here; a shared one once for every character
          const nodes = passes.filter((pass) => !pass.compileOnce).map((pass) => pass.compute);
          try {
            await Promise.all([
              nodes.length > 0 ? renderer.compileComputeAsync(nodes) : undefined,
              ...passes.map((pass) =>
                pass.compileOnce?.(async (shared) => {
                  await renderer.compileComputeAsync(shared);
                }),
              ),
            ]);
            // The mask's and the inside's renders, into their own targets (a program is built
            // for the target it draws into).
            const previous = renderer.getRenderTarget();
            try {
              renderer.setRenderTarget(maskTarget);
              await renderer.compileAsync(maskScene, subCamera);
              renderer.setRenderTarget(insideTarget);
              await renderer.compileAsync(insideScene, subCamera);
            } finally {
              renderer.setRenderTarget(previous);
            }
          } catch (error) {
            console.warn(
              "aosrig-splat: the mouth's passes did not compile ahead; they compile on the first open frame:",
              error,
            );
          }
        })();
        return compiled;
      },
      passes() {
        const nodes: ComputeNode[] = [];
        if (disposed || !open || wgsl) return nodes;
        if (teethNode && mouth.layers.teeth) {
          teethNode.bind?.();
          nodes.push(teethNode.compute);
        }
        if (meshNode && mouth.layers.mesh) {
          meshNode.bind?.();
          nodes.push(meshNode.compute);
        }
        return nodes;
      },
      dispatch() {
        const nodes = mouth.passes();
        if (nodes.length > 0) void renderer.compute(nodes);
      },
      encode(pass) {
        if (disposed || !open || !wgsl) return;
        if (teethGpu && mouth.layers.teeth) {
          pass.setPipeline(teethGpu.pipeline);
          pass.setBindGroup(0, teethGpu.inputs);
          pass.setBindGroup(1, teethGpu.outputs);
          pass.dispatchWorkgroups(Math.ceil(n / 64));
        }
        if (meshWgsl && mouth.layers.mesh) {
          pass.setPipeline(meshWgsl.pipeline);
          pass.setBindGroup(0, meshWgsl.group);
          pass.dispatchWorkgroups(Math.ceil(nv / 64));
        }
      },
      drawOffscreen() {
        if (disposed || !open) return;
        const previous = renderer.getRenderTarget();
        renderer.getClearColor(savedColor);
        const savedAlpha = renderer.getClearAlpha();
        renderer.setClearColor(0x000000, 0);
        renderer.setRenderTarget(maskTarget);
        renderer.render(maskScene, subCamera);
        renderer.setRenderTarget(insideTarget);
        if (teethSrgbOutput) teethSrgbOutput.value = 1;
        try {
          renderer.render(insideScene, subCamera);
        } finally {
          if (teethSrgbOutput) teethSrgbOutput.value = 0;
        }
        renderer.setRenderTarget(previous);
        renderer.setClearColor(savedColor, savedAlpha);
        activeU.value = 1;
        compositeMesh.visible = true;
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        teethNode?.release?.();
        meshNode?.release?.();
        release();
      },
    };
    return mouth;
  } catch (error) {
    release();
    throw error;
  }

  function release(): void {
    if (faceFaded) character.setFragmentAlpha?.(null);
    composite?.removeFromParent();
    options.sink?.object3D.removeFromParent();
    picture?.dispose();
    picture = undefined;
    bitmap?.close();
    bitmap = undefined;
    for (const g of geometries) g.dispose();
    geometries.length = 0;
    for (const m of materials) m.dispose();
    materials.length = 0;
    for (const t of targets) t.dispose();
    targets.length = 0;
    for (const buffer of owned) buffer.destroy();
    owned.length = 0;
    for (const attribute of attributes) releaseBuffer?.(attribute);
    attributes.length = 0;
    if (range) options.sink?.free(range);
    range = undefined;
  }
}
