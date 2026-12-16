/**
 * A place's light as engine lights, so a mesh standing in the place is lit like the place.
 *
 * The maker reads the light from the place's panorama: the strongest light
 * (`sun`) and the surrounding light (`ambient`, a second-order light probe).
 * Points are not lit by these (a place made of points carries its light in
 * its own colours); meshes are: the loose things, a mesh place, and any
 * character drawn as a mesh.
 */
import { Color, DirectionalLight, LightProbe, type Light } from 'three/webgpu';

import type { WorldLight } from './format.js';

/**
 * The lights for a place's record.
 *
 * @param light The record's `place.light`.
 * @returns The lights to add to the scene: a directional light for the sun (standing 20 m up
 *   its direction, aimed at the origin) and a light probe for the surrounding light.
 *
 * @example
 * ```ts
 * import { createWorldLights } from 'gameable/world';
 *
 * const lights = createWorldLights({
 *   sun: { direction: [0.1, -0.5, -0.86], colour: [1, 0.82, 0.62], strength: 2.4 },
 *   ambient: null,
 * });
 * console.log(lights.length); // 1
 * ```
 */
export function createWorldLights(light: WorldLight): Light[] {
  const lights: Light[] = [];
  if (light.sun !== null) {
    const { direction, colour, strength } = light.sun;
    const sun = new DirectionalLight(new Color().setRGB(colour[0], colour[1], colour[2]), strength);
    const length = Math.hypot(direction[0], direction[1], direction[2]) || 1;
    // The light travels along `direction`, so it stands the other way from the origin.
    sun.position.set(
      (-direction[0] / length) * 20,
      (-direction[1] / length) * 20,
      (-direction[2] / length) * 20,
    );
    sun.name = 'world-sun';
    lights.push(sun);
  }
  if (light.ambient !== null) {
    const probe = new LightProbe();
    for (let term = 0; term < 9; term += 1) {
      probe.sh.coefficients[term]?.set(
        light.ambient[term * 3] ?? 0,
        light.ambient[term * 3 + 1] ?? 0,
        light.ambient[term * 3 + 2] ?? 0,
      );
    }
    probe.name = 'world-ambient';
    lights.push(probe);
  }
  return lights;
}
