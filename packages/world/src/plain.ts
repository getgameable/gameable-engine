/**
 * A world with no place (`kind: 'object'`): a thing standing by itself.
 *
 * Nothing was pictured, so there is nothing to draw but a plain world of one
 * colour (white unless the package says otherwise): the same colour all round,
 * a level floor that is solid and can be seen, and the soft light the package
 * gives. The floor is seen by what stands on it: near the eye it takes the
 * light a little less than the surround does, and the things' shadows fall on
 * it. It fades into the surround with distance from the eye, over so wide a
 * part of the view that no line shows where it ends: no horizon, no wall. A
 * fog of the same colour takes far things away the same way.
 *
 * {@link plainWorldOf} is the sums (pure, tested in node); {@link createPlainWorld}
 * makes the floor and the fog.
 */
import { float, positionView, smoothstep } from 'three/tsl';
import {
  CircleGeometry,
  Color,
  Fog,
  LinearSRGBColorSpace,
  Mesh,
  MeshStandardNodeMaterial,
  type DirectionalLight,
  type Object3D,
} from 'three/webgpu';

import type { WorldRecord } from './format.js';

/** The numbers of a plain world. */
export interface PlainWorldNumbers {
  /** Its colour, linear red, green, blue. */
  readonly colour: readonly [number, number, number];
  /** The floor's height, metres. */
  readonly height: number;
  /** Where the fog starts and where a thing has become the colour, metres from the eye. */
  readonly fogNear: number;
  readonly fogFar: number;
  /** Where the floor starts to fade into the surround and where it is gone, metres from the eye. */
  readonly floorFrom: number;
  readonly floorTo: number;
  /** How far the drawn floor reaches from the world's middle, metres: past where it is gone for a walker anywhere inside the walk limit. */
  readonly floorRadius: number;
  /** The middle of the floor (the walk limit's middle, else the origin). */
  readonly centre: readonly [number, number];
  /** What the sun's shadow must cover: the middle of the loose things' boxes and how far they reach from it, metres. */
  readonly shadowCentre: readonly [number, number, number];
  readonly shadowReach: number;
}

/** Where the floor starts to fade and where it is gone, metres from the eye. */
const FLOOR_FROM = 8;
const FLOOR_TO = 60;

export { plainSlab } from './place.js';

/**
 * The numbers of a plain world, from the record of a world with no place.
 *
 * The fog starts where the walk limit ends (never nearer than 12 m, so a thing
 * near the start is seen in its own colours from anywhere a walker stands by
 * it) and ends 60 m further. The floor is whole within 8 m of the eye (so a
 * thing's shadow is whole from anywhere a walker stands by it) and gone at
 * 60 m: for a standing person that is from 11 degrees under eye level to 1.5,
 * faded evenly over that angle, so no line shows where it ends.
 *
 * @param record The record, from `readWorld`.
 * @returns The numbers, or null when the world has a place.
 *
 * @example
 * ```ts
 * import { plainWorldOf, readWorld } from 'gameable/world';
 *
 * const plain = plainWorldOf(readWorld(json));
 * console.log(plain?.colour, plain?.fogNear, plain?.fogFar); // [1, 1, 1] 17 77
 * ```
 */
export function plainWorldOf(record: WorldRecord): PlainWorldNumbers | null {
  const { place } = record;
  if (place.use !== null || place.background === null) return null;
  const walk = place.walk;
  const radius = walk.shape === 'radius' ? walk.radius : 0;
  const centre: [number, number] =
    walk.shape === 'radius' ? [walk.centre[0], walk.centre[2]] : [0, 0];
  const fogNear = Math.max(12, radius);
  const fogFar = fogNear + 60;
  let n = 0;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const thing of record.things) {
    if (thing.state !== 'loose' || thing.use === null) continue;
    n += 1;
    for (let axis = 0; axis < 3; axis += 1) {
      lo[axis] = Math.min(lo[axis] ?? 0, thing.box.min[axis]);
      hi[axis] = Math.max(hi[axis] ?? 0, thing.box.max[axis]);
    }
  }
  const middle = (axis: number): number => (n > 0 ? ((lo[axis] ?? 0) + (hi[axis] ?? 0)) / 2 : 0);
  const reach =
    n > 0
      ? Math.hypot(
          (hi[0] ?? 0) - (lo[0] ?? 0),
          (hi[1] ?? 0) - (lo[1] ?? 0),
          (hi[2] ?? 0) - (lo[2] ?? 0),
        ) / 2
      : 2;
  return {
    colour: place.background,
    height: place.collision.shape === 'plane' ? place.collision.height : 0,
    fogNear,
    fogFar,
    floorFrom: FLOOR_FROM,
    floorTo: FLOOR_TO,
    floorRadius: radius + FLOOR_TO + 10,
    centre,
    shadowCentre: [middle(0), middle(1), middle(2)],
    // Room for a thing to be pushed a few metres and still cast its shadow.
    shadowReach: reach + 4,
  };
}

/** A plain world in the engine. */
export interface PlainWorld {
  /** The floor: a disc of the world's colour that takes shadows. Add it to the scene. */
  readonly floor: Mesh;
  /** The fog of the world's colour. Set it as the scene's. */
  readonly fog: Fog;
  /** The world's colour, for the scene's background. */
  readonly colour: Color;
  /**
   * Have a sun cast the things' shadows on the floor: its shadow covers the things and a few
   * metres round them.
   *
   * @param sun The package's sun.
   * @param mapSize The shadow map's side in pixels (2048 on a desk, 1024 on a phone).
   */
  castFrom(sun: DirectionalLight, mapSize: number): void;
  /** Free the floor's geometry and material. */
  dispose(): void;
}

/**
 * Make a plain world's floor, fog and colour.
 *
 * @param numbers The numbers, from {@link plainWorldOf}.
 * @returns The floor to add to the scene, the fog and the background colour to set on it.
 *
 * @example
 * ```ts
 * import { createPlainWorld, plainWorldOf, readWorld } from 'gameable/world';
 *
 * const numbers = plainWorldOf(readWorld(json));
 * if (numbers !== null) {
 *   const plain = createPlainWorld(numbers);
 *   scene.add(plain.floor);
 *   scene.fog = plain.fog;
 *   scene.background = plain.colour;
 * }
 * ```
 */
export function createPlainWorld(numbers: PlainWorldNumbers): PlainWorld {
  const colour = new Color().setRGB(
    numbers.colour[0],
    numbers.colour[1],
    numbers.colour[2],
    LinearSRGBColorSpace,
  );
  const geometry = new CircleGeometry(numbers.floorRadius, 96);
  // Matt: the floor shows the light and the shadows on it and nothing else. It is see-through
  // by its distance from the eye, and what is behind it is the same colour: it fades into the
  // surround, and takes no fog of its own.
  const material = new MeshStandardNodeMaterial({
    color: colour,
    roughness: 1,
    metalness: 0,
    transparent: true,
    fog: false,
  });
  // Even over the angle under eye level, which goes as one over the distance: an even fade over
  // the distance itself would crowd into a narrow band near eye level and read as a horizon.
  material.opacityNode = smoothstep(
    1 / numbers.floorTo,
    1 / numbers.floorFrom,
    float(1).div(positionView.length()),
  );
  const floor = new Mesh(geometry, material);
  floor.name = 'world-floor';
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(numbers.centre[0], numbers.height, numbers.centre[1]);
  floor.receiveShadow = true;
  floor.updateMatrixWorld(true);
  const fog = new Fog(colour, numbers.fogNear, numbers.fogFar);
  return {
    floor,
    fog,
    colour,
    castFrom(sun, mapSize) {
      const [cx, cy, cz] = numbers.shadowCentre;
      const reach = numbers.shadowReach;
      // The sun keeps its direction and looks at the things from far enough to see all of them.
      const length = Math.hypot(sun.position.x, sun.position.y, sun.position.z) || 1;
      const back = reach + 10;
      sun.position.set(
        cx + (sun.position.x / length) * back,
        cy + (sun.position.y / length) * back,
        cz + (sun.position.z / length) * back,
      );
      sun.target.position.set(cx, cy, cz);
      sun.target.updateMatrixWorld(true);
      sun.castShadow = true;
      const shadow = sun.shadow;
      shadow.mapSize.set(mapSize, mapSize);
      shadow.camera.left = -reach;
      shadow.camera.right = reach;
      shadow.camera.top = reach;
      shadow.camera.bottom = -reach;
      shadow.camera.near = 0.5;
      shadow.camera.far = back + reach + 10;
      shadow.camera.updateProjectionMatrix();
      // A soft edge, and no stripes on the floor or on a thing's own sides.
      shadow.radius = 4;
      shadow.bias = -0.0004;
      shadow.normalBias = 0.02;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

/**
 * Have every mesh under an object cast its shadow (and take none: a made model's own nooks are
 * already in its textures).
 *
 * @param root The object.
 */
export function castShadows(root: Object3D): void {
  root.traverse((node) => {
    const mesh = node as Mesh;
    if (!(mesh as { isMesh?: boolean }).isMesh) return;
    mesh.castShadow = true;
  });
}
