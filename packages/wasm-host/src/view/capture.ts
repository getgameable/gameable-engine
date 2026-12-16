import type { Engine } from '@gameable/core';
import { SPLAT_LAYER } from '@gameable/core';
import {
  Color, MeshBasicMaterial, PerspectiveCamera, RenderTarget, Scene, SRGBColorSpace, Vector4, WebGLCoordinateSystem,
  type Object3D,
} from 'three/webgpu';
import { boundsOf } from './bounds';
import { filterVisibility, viewMaterials } from './captureState';
import { frameCamera } from './framing';
import { collisionScene } from './collision';
import type { CaptureOptions, CaptureResult, EntityRef, ViewRecord } from './types';

/** Read a tool render without yielding while shared scene or renderer state is changed. */
function photograph(
  engine: Engine,
  scene: Scene,
  camera: PerspectiveCamera,
  width: number,
  height: number,
  layered: boolean,
): Promise<Uint8Array> {
  const renderer = engine.renderer;
  // RenderTarget is three/webgpu's backend-neutral equivalent of WebGLRenderTarget.
  const target = new RenderTarget(width, height);
  target.texture.colorSpace = SRGBColorSpace;
  const previous = renderer.getRenderTarget();
  const viewport = renderer.getViewport(new Vector4());
  const scissor = renderer.getScissor(new Vector4());
  const scissorTest = renderer.getScissorTest();
  const color = renderer.getClearColor(new Color());
  const alpha = renderer.getClearAlpha();
  const autoClear = renderer.autoClear;
  const opaque = renderer.opaque;
  const transparent = renderer.transparent;
  const mrt = renderer.getMRT();
  let read: Promise<Uint8Array>;
  try {
    renderer.setRenderTarget(target);
    renderer.setViewport(0, 0, width, height);
    renderer.setScissorTest(false);
    renderer.autoClear = true;
    renderer.setClearColor(0x000000, 1);
    if (layered && engine.splatLayer != null) engine.splatLayer.render(scene, camera, target);
    else renderer.render(scene, camera);
    read = renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height)
      .then((pixels) => new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength));
  } catch (cause) {
    target.dispose();
    throw cause;
  } finally {
    renderer.setRenderTarget(previous);
    renderer.setViewport(viewport);
    renderer.setScissor(scissor);
    renderer.setScissorTest(scissorTest);
    renderer.setClearColor(color, alpha);
    renderer.autoClear = autoClear;
    renderer.opaque = opaque;
    renderer.transparent = transparent;
    renderer.setMRT(mrt);
  }
  return read.finally(() => { target.dispose(); });
}

/** Encode readback bytes, accounting for the renderer coordinate system. */
async function jpeg(pixels: Uint8Array, width: number, height: number, flipY: boolean): Promise<string> {
  // Each canvas kind is typed on its own branch: a union canvas only offers the shared RenderingContext.
  if (typeof OffscreenCanvas === 'function') {
    const canvas = new OffscreenCanvas(width, height);
    paint(canvas.getContext('2d'), pixels, width, height, flipY);
    return dataUrl(await canvas.convertToBlob({ type: 'image/jpeg' }));
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d'), pixels, width, height, flipY);
  return canvas.toDataURL('image/jpeg');
}

/** Copy readback rows into a 2D context, flipping when the renderer's origin is at the bottom. */
function paint(
  context: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null,
  pixels: Uint8Array,
  width: number,
  height: number,
  flipY: boolean,
): void {
  if (context === null) throw new Error('capture: no 2D canvas context');
  const image = context.createImageData(width, height);
  for (let y = 0; y < height; y += 1) {
    const sourceY = flipY ? height - y - 1 : y;
    const row = pixels.subarray(sourceY * width * 4, (sourceY + 1) * width * 4);
    image.data.set(row, y * width * 4);
  }
  context.putImageData(image, 0, 0);
}

/** Read an encoded picture as a data URL. */
function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => { resolve(typeof reader.result === 'string' ? reader.result : ''); };
    reader.onerror = () => { reject(reader.error ?? new Error('capture: the picture could not be read')); };
    reader.readAsDataURL(blob);
  });
}

/** Capture with a private camera; all shared mutations end before the first await. */
export async function capture(
  engine: Engine,
  resolve: (entity: EntityRef) => ViewRecord | undefined,
  options: CaptureOptions = {},
): Promise<CaptureResult> {
  const width = options.width ?? 768;
  const height = options.height ?? 512;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1)
    throw new Error('capture: width and height must be positive integers');
  if (options.distanceScale !== undefined && (!Number.isFinite(options.distanceScale) || options.distanceScale <= 0))
    throw new Error('capture: distanceScale must be positive');
  const record = options.target !== undefined && !Array.isArray(options.target) ? resolve(options.target) : undefined;
  if (options.target !== undefined && !Array.isArray(options.target) && record === undefined)
    throw new Error('capture: target entity was not found');
  const pose = frameCamera(record === undefined ? null : boundsOf(record.root), options);
  const camera = new PerspectiveCamera(pose.fovYDeg, width / height, 0.01, 100000);
  camera.position.fromArray(pose.position);
  camera.up.fromArray(pose.up);
  camera.lookAt(...pose.target);
  camera.layers.enable(SPLAT_LAYER);
  camera.updateMatrixWorld(true);
  const roots = (entities: EntityRef[]): Object3D[] => entities.flatMap((entity) => {
    const found = resolve(entity);
    return found === undefined ? [] : [found.root];
  });
  const scene = engine.scene;
  const background = scene.background;
  const restoreVisibility = filterVisibility(scene, options.showOnly === undefined ? undefined : roots(options.showOnly), roots(options.hidden ?? []));
  const restoreMaterials = viewMaterials(scene, options.viewMode);
  let picture: Promise<Uint8Array> | undefined;
  let mask: Promise<Uint8Array> | undefined;
  const maskWidth = 128;
  const maskHeight = Math.max(1, Math.round(maskWidth * height / width));
  try {
    if (options.background !== undefined) scene.background = new Color(options.background);
    if (options.viewMode === 'collision') {
      const debug = collisionScene(engine);
      try {
        if (options.background !== undefined) debug.scene.background = new Color(options.background);
        picture = photograph(engine, debug.scene, camera, width, height, false);
      } finally { debug.restore(); }
    } else {
      picture = photograph(engine, scene, camera, width, height, options.viewMode === undefined || options.viewMode === 'lit');
    }
    if (record !== undefined) {
      const restoreMask = filterVisibility(scene, [record.root], []);
      const override = scene.overrideMaterial;
      const white = new MeshBasicMaterial({ color: 0xffffff });
      try {
        scene.background = new Color(0x000000);
        scene.overrideMaterial = white;
        mask = photograph(engine, scene, camera, maskWidth, maskHeight, false);
      } finally {
        scene.overrideMaterial = override;
        white.dispose();
        restoreMask();
      }
    }
  } catch (cause) {
    // A second render can fail after the first readback has already started.
    void picture?.catch(() => {});
    throw cause;
  } finally {
    scene.background = background;
    restoreMaterials();
    restoreVisibility();
  }
  const [pixels, maskPixels] = await Promise.all([picture, mask]);
  const result: CaptureResult = { dataUrl: await jpeg(pixels, width, height, engine.renderer.coordinateSystem === WebGLCoordinateSystem), width, height, camera: pose };
  if (maskPixels !== undefined) {
    let covered = 0;
    for (let i = 0; i < maskPixels.length; i += 4) if (maskPixels[i] > 127) covered += 1;
    const coverage = covered / (maskWidth * maskHeight);
    result.target = { onScreen: covered > 0, pixels: Math.round(coverage * width * height), coverage };
  }
  return result;
}
