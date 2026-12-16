/**
 * The lessons page's course for the feet (`lessons.html?mode=run&path=route&ground=course`):
 * a 20 cm step up, a 15 degree slope and a 20 cm step down along the route, as a height the
 * feet's layer reads (`locomotion.footPlant.ground`), the height a walking capsule would
 * carry the character at, a shape to draw, and the marks a footstep leaves.
 *
 * | Along the route | The ground |
 * | --- | --- |
 * | 0 to 3 m | flat |
 * | 3 m | a step up, 20 cm |
 * | 9 to 13 m | a slope up, 15 degrees |
 * | 24 m | a step down, 20 cm |
 */
import {
  CircleGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Shape,
} from 'three/webgpu';

/** Where the step up is, metres along the route, and its height. */
const STEP_UP_AT = 3;
const STEP_M = 0.2;
/** The slope: from, to, and its angle. */
const SLOPE_FROM = 9;
const SLOPE_TO = 13;
const SLOPE_RISE = Math.tan((15 * Math.PI) / 180);
/** Where the step down is. */
const STEP_DOWN_AT = 24;
/** The course's far end, and its half width. */
const END = 120;
const HALF_WIDTH = 4;
/** A capsule takes a step's edge over this far, either side of it. */
const EDGE_M = 0.18;

/**
 * The ground's height on the course.
 *
 * @param z Metres along the route.
 * @returns The height, metres.
 */
export function courseHeight(z: number): number {
  let y = z >= STEP_UP_AT ? STEP_M : 0;
  y += Math.min(SLOPE_TO - SLOPE_FROM, Math.max(0, z - SLOPE_FROM)) * SLOPE_RISE;
  if (z >= STEP_DOWN_AT) y -= STEP_M;
  return y;
}

/**
 * The height a walking capsule carries the character at: the ground's, a step's edge taken
 * as a short ramp.
 *
 * @param z Metres along the route.
 * @returns The height of the floor under the character, metres.
 */
export function courseFloor(z: number): number {
  const ramp = (at: number): number => Math.min(1, Math.max(0, (z - at + EDGE_M) / (2 * EDGE_M)));
  let y = STEP_M * ramp(STEP_UP_AT);
  y += Math.min(SLOPE_TO - SLOPE_FROM, Math.max(0, z - SLOPE_FROM)) * SLOPE_RISE;
  y -= STEP_M * ramp(STEP_DOWN_AT);
  return y;
}

/**
 * The course as a shape to draw: its profile along the route, as wide as a path.
 *
 * @param light Colours for a light stage.
 * @returns The mesh; add it to the scene.
 */
export function createCourseMesh(light = false): Mesh {
  // The profile in (along, up), drawn as (x, y) and stood along +Z below.
  const top = courseHeight(SLOPE_TO);
  const shape = new Shape();
  shape.moveTo(STEP_UP_AT, 0);
  shape.lineTo(STEP_UP_AT, STEP_M);
  shape.lineTo(SLOPE_FROM, STEP_M);
  shape.lineTo(SLOPE_TO, top);
  shape.lineTo(STEP_DOWN_AT, top);
  shape.lineTo(STEP_DOWN_AT, top - STEP_M);
  shape.lineTo(END, top - STEP_M);
  shape.lineTo(END, 0);
  shape.closePath();
  const geometry = new ExtrudeGeometry(shape, { depth: HALF_WIDTH * 2, bevelEnabled: false });
  // The profile's x runs along the route: turn it onto +Z, and centre the path's width on x.
  geometry.rotateY(-Math.PI / 2);
  geometry.translate(HALF_WIDTH, 0, 0);
  const mesh = new Mesh(geometry, [
    new MeshBasicMaterial({ color: light ? 0xaab0bc : 0x30323b, side: DoubleSide }),
    new MeshBasicMaterial({ color: light ? 0xbfc4ce : 0x24252b, side: DoubleSide }),
  ]);
  mesh.name = 'course';
  return mesh;
}

/** The marks footsteps leave: a ring of discs on the ground, each fading. */
export interface StepMarks {
  /** The discs; add it to the scene. */
  readonly object: Group;
  /**
   * A foot came down here.
   *
   * @param x World x.
   * @param y The ground's height there.
   * @param z World z.
   */
  mark(x: number, y: number, z: number): void;
  /**
   * Fade the marks.
   *
   * @param dt Seconds since the last frame.
   */
  update(dt: number): void;
}

/**
 * Make the footsteps' marks.
 *
 * @param count How many marks stay at once.
 * @returns The marks.
 */
export function createStepMarks(count = 14): StepMarks {
  const object = new Group();
  const geometry = new CircleGeometry(0.09, 20);
  geometry.rotateX(-Math.PI / 2);
  const discs = Array.from({ length: count }, () => {
    const disc = new Mesh(
      geometry,
      new MeshBasicMaterial({ color: 0x74ecc6, transparent: true, opacity: 0, depthWrite: false }),
    );
    disc.visible = false;
    object.add(disc);
    return disc;
  });
  let next = 0;
  return {
    object,
    mark(x, y, z) {
      const disc = discs[next];
      next = (next + 1) % discs.length;
      disc.position.set(x, y + 0.004, z);
      disc.material.opacity = 0.9;
      disc.visible = true;
    },
    update(dt) {
      for (const disc of discs) {
        if (!disc.visible) continue;
        disc.material.opacity -= dt / 1.2;
        if (disc.material.opacity <= 0) disc.visible = false;
      }
    },
  };
}
