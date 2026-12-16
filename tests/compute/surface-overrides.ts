/** Execute both production deformation shaders on synthetic rows, without LFS character assets. */
import { storage } from 'three/tsl';
import {
  Matrix4,
  Object3D,
  StorageInstancedBufferAttribute,
  Vector4,
  WebGPURenderer,
} from 'three/webgpu';
import { initWebGPUPatches } from '../../packages/core/src/webgpu/patches.js';
import { getGPUDevice } from '../../packages/splat/src/backendBuffers.js';
import {
  createBoundInputs,
  createBoundSplatNode,
} from '../../packages/character/src/aosrigSplat/boundSplatNode.js';
import { createWgslDeform } from '../../packages/character/src/aosrigSplat/wgslDeform.js';
import {
  SurfaceOverrides,
  type EyeShear,
} from '../../packages/character/src/aosrigSplat/surfaceOverrides.js';
import type { GnmRigBackend } from '../../packages/character/src/rig/gnm/GnmRigBackend.js';
import type { SplatSink } from '../../packages/character/src/splatSink.js';

export interface SurfaceCase {
  path: 'tsl' | 'wgsl';
  sh?: number[];
  centre?: [number, number, number];
  /** Blocks for Root and Head, in that order. */
  affines?: number[] | null;
  eyes?: EyeShear | null;
  /** A single rigid skin transform, shared by both joints. */
  skin?: number[];
  weights?: [number, number, number, number];
  /** Set both APIs, then clear them before dispatch. */
  clear?: boolean;
}
export interface SurfaceResult {
  centre: number[];
  covariance: number[];
  color: number[];
}
declare global {
  interface Window {
    surfaceCase: (input: SurfaceCase) => Promise<SurfaceResult>;
  }
}

initWebGPUPatches();
const renderer = new WebGPURenderer();
await renderer.init();
const device = getGPUDevice(renderer);

window.surfaceCase = async (input) => {
  const surface = new SurfaceOverrides(['Root', 'Head']);
  if (input.affines) surface.setJointAffines(['Root', 'Head'], new Float32Array(input.affines));
  if (input.eyes) surface.setEyeShear(input.eyes);
  if (input.clear) {
    surface.setJointAffines([], null);
    surface.setEyeShear(null);
  }
  const sh = new Float32Array(input.sh ?? []);
  const records = new Float32Array(44);
  records.set([...(input.centre ?? [0.5, 0, 0]), 1]);
  records.set([1, 0, 0, 1, 0, 1, 0, 0], 4); // identity covariance
  records.set([0.25, 0.5, 0.75, 1], 12);
  new Uint32Array(records.buffer).set([0, 1, 0, 0], 16);
  records.set(input.weights ?? [0.25, 0.75, 0, 0], 20);
  const skin = input.skin ?? new Matrix4().toArray();
  const bones = new Float32Array([...skin, ...skin]);
  let centre: Float32Array, a: Float32Array, b: Float32Array, color: Uint32Array;
  if (input.path === 'tsl') {
    const inputs = createBoundInputs(
      1,
      sh.length,
      new Float32Array(4),
      new Float32Array(sh.length).fill(1 / 127),
    );
    inputs.add(records, sh, sh.length, 1, 0);
    const headAttribute = new StorageInstancedBufferAttribute(new Float32Array(4), 4);
    const cAttribute = new StorageInstancedBufferAttribute(new Float32Array(4), 4);
    const aAttribute = new StorageInstancedBufferAttribute(new Float32Array(4), 4);
    const bAttribute = new StorageInstancedBufferAttribute(new Float32Array(4), 4);
    const colorAttribute = new StorageInstancedBufferAttribute(new Uint32Array(1), 1);
    const node = createBoundSplatNode({
      inputs,
      offset: 0,
      joints: 2,
      bandAt: 0,
      storageCapacity: 1,
      webgl: false,
      head: storage(headAttribute, 'vec4', 1).toReadOnly(),
      outputs: {
        center: storage(cAttribute, 'vec4', 1),
        covarianceA: storage(aAttribute, 'vec4', 1),
        covarianceB: storage(bAttribute, 'vec4', 1),
        color: storage(colorAttribute, 'uint', 1),
      },
    });
    node.camera.set(0, 0, 10, 0);
    node.setBones(bones);
    node.setSurface(surface.data);
    renderer.compute(node.compute);
    centre = new Float32Array(await renderer.getArrayBufferAsync(cAttribute));
    a = new Float32Array(await renderer.getArrayBufferAsync(aAttribute));
    b = new Float32Array(await renderer.getArrayBufferAsync(bAttribute));
    color = new Uint32Array(await renderer.getArrayBufferAsync(colorAttribute));
    for (const attr of [
      ...node.attributes,
      headAttribute,
      cAttribute,
      aAttribute,
      bAttribute,
      colorAttribute,
    ])
      attr.dispose();
  } else {
    const owned: GPUBuffer[] = [];
    const buffer = (size: number): GPUBuffer => {
      const value = device.createBuffer({
        size,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
      });
      owned.push(value);
      return value;
    };
    const outputs = {
      center: buffer(16),
      covarianceA: buffer(16),
      covarianceB: buffer(16),
      color: buffer(4),
    };
    const deform = await createWgslDeform({
      device,
      backend: { vertsBuffer: buffer(16), encode() {} } as unknown as GnmRigBackend,
      sink: { buffers: outputs, object3D: new Object3D() } as unknown as SplatSink,
      offset: 0,
      aux: new Float32Array(4),
      bandAt: 0,
      boneCount: 2,
    });
    deform.add(records, sh.length ? sh : new Float32Array(1), sh.length, 1, 0);
    deform.setFrame({
      camera: new Vector4(0, 0, 10),
      weights: new Float32Array(4),
      axes: new Float32Array(8),
      hidden: false,
      bandCap: false,
      bones,
      surface: surface.data,
    });
    deform.dispatch();
    const read = async (source: GPUBuffer): Promise<ArrayBuffer> => {
      const result = device.createBuffer({
        size: source.size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const encoder = device.createCommandEncoder();
      encoder.copyBufferToBuffer(source, 0, result, 0, source.size);
      device.queue.submit([encoder.finish()]);
      await result.mapAsync(GPUMapMode.READ);
      const data = result.getMappedRange().slice(0);
      result.unmap();
      result.destroy();
      return data;
    };
    centre = new Float32Array(await read(outputs.center));
    a = new Float32Array(await read(outputs.covarianceA));
    b = new Float32Array(await read(outputs.covarianceB));
    color = new Uint32Array(await read(outputs.color));
    deform.dispose();
    for (const value of owned) value.destroy();
  }
  return { centre: Array.from(centre), covariance: [...a, b[0]!, b[1]!], color: Array.from(color) };
};
