/**
 * The point lights under a scaled rig. A table view puts the camera inside a rig scaled by 1 / size (20 at a
 * twentieth), and the renderer lights a surface by the light's distance in VIEW space, which that scale compresses:
 * every point and spot light reaches 1 / size as far and shines size squared times brighter than on the flat page
 * (the real game's rooms on a table: the floor a white blaze under the hero's light and the lamps). This module,
 * registered after a page's own modules (its order is high), sets each such light's intensity and reach for the
 * rig's scale just before the frame is drawn and puts them back after, so the page's own values stand and the table
 * looks like the room.
 */
import type { EngineContext, EngineModule } from '@gameable/core';
import type { Object3D } from 'three/webgpu';

import { renderContextOf, type XrModule } from './module.js';

/** What the module changes on a light, to put back after the frame. */
interface Touched {
  light: { intensity: number; distance: number };
  intensity: number;
  distance: number;
}

/**
 * The factors for a rig scale: the intensity's and the reach's.
 *
 * @param rigScale The rig's scale (the camera's parent): 1 life-size, 20 at a twentieth.
 * @returns `intensity` to multiply a point light's intensity by, `distance` its reach; 1 and 1 at life size.
 * @example
 * ```ts
 * import { lightFactorsFor } from 'gameable/xr';
 *
 * console.log(lightFactorsFor(20)); // { intensity: 0.0025, distance: 0.05 }
 * ```
 */
export function lightFactorsFor(rigScale: number): { intensity: number; distance: number } {
  if (!Number.isFinite(rigScale) || rigScale <= 0 || rigScale === 1)
    return { intensity: 1, distance: 1 };
  const size = 1 / rigScale;
  return { intensity: size * size, distance: size };
}

/**
 * Make the lights module.
 *
 * @param xrModule The `xr` module, whose rig scale it follows.
 * @param options The module's options.
 * @param options.order Where it runs among the modules: after the page's own (default 9000).
 * @returns The module; register it after the game's modules.
 * @example
 * ```ts
 * import { xr, xrLights } from 'gameable/xr';
 *
 * const xrModule = xr({ support });
 * const engine = await createEngine({ canvas, xr: true, modules: [input(), game, xrModule, xrLights(xrModule)] });
 * ```
 */
export function xrLights(xrModule: XrModule, options: { order?: number } = {}): EngineModule {
  let ctx: EngineContext | null = null;
  const touched: Touched[] = [];
  const lights: { intensity: number; distance: number }[] = [];
  let listedAt = -1;
  const collect = (o: Object3D): void => {
    const l = o as unknown as {
      isPointLight?: boolean;
      isSpotLight?: boolean;
      intensity: number;
      distance: number;
    };
    if (l.isPointLight === true || l.isSpotLight === true) lights.push(l);
  };
  return {
    id: 'xr-lights',
    order: options.order ?? 9000,
    init(context) {
      // The lights are the renderer's: a headless host has none to scale.
      ctx = renderContextOf(context, 'xr-lights');
    },
    update() {
      const service = xrModule.service;
      if (ctx === null || service === null || !service.presenting) return;
      const { intensity, distance } = lightFactorsFor(service.rig.scale.x);
      if (intensity === 1) return;
      // The lights in the scene, listed again every second (a room's lamps come and go).
      if (ctx.time.now - listedAt > 1000) {
        listedAt = ctx.time.now;
        lights.length = 0;
        ctx.scene.traverse(collect);
      }
      touched.length = 0;
      for (let i = 0; i < lights.length; i += 1) {
        const light = lights[i];
        touched.push({ light, intensity: light.intensity, distance: light.distance });
        light.intensity *= intensity;
        if (light.distance > 0) light.distance *= distance;
      }
    },
    endFrame() {
      for (let i = 0; i < touched.length; i += 1) {
        const t = touched[i];
        t.light.intensity = t.intensity;
        t.light.distance = t.distance;
      }
      touched.length = 0;
    },
    dispose() {
      touched.length = 0;
      lights.length = 0;
      ctx = null;
    },
  };
}
