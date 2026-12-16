import type { MoverModuleOptions } from 'gameable';
import type { PhysicsWorld } from 'gameable/physics';

// Guest handles, level assets and world things all use lower, separate ranges.
export const COURSE_BODY_BASE = 1 << 29;
export type PredictionCourse = Pick<MoverModuleOptions, 'floors' | 'movers' | 'contact'>;

/** Install mirrored static bodies before the room welcome can create OwnBody. */
export function installPredictionCourse(world: PhysicsWorld, course: PredictionCourse): void {
  for (let i = 0; i < course.floors.length; i += 1) {
    const p = course.floors[i];
    world.addBody({
      id: COURSE_BODY_BASE + i,
      shape: 'box',
      dims: [p[3], p[4], p[5]],
      position: [p[0], p[1], p[2]],
      rotation: [0, 0, 0, 1],
      kind: 'static',
      mass: 1,
      layer: 1,
      mask: (1 << 2) | (1 << 3),
      friction: 0.5,
      restitution: 0,
    });
  }
}
