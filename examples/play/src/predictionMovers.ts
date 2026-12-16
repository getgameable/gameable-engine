/** Page collision and explicit carry driven by the drawn replicated movers. */
import type { EngineModule } from 'gameable/core';
import type { PhysicsWorld } from 'gameable/physics';
import { moverCarry } from 'gameable';
import type { Object3D } from 'three/webgpu';
import { COURSE_BODY_BASE, type PredictionCourse } from './predictionCourse';

/**
 * Own the configured kinematic bodies and carry its only predicted character.
 * The step wrapper runs before physics:stepped publishes and records the pose.
 * It also consumes a replicated delta only once when reconciliation replays steps.
 * @example const modules = [physics(options), predictionMovers(course, () => engine?.scene)];
 */
export function predictionMovers(
  course: PredictionCourse,
  readScene: () => Object3D | undefined,
): EngineModule {
  const MOVERS = course.movers;
  const MOVER_BODY_BASE = COURSE_BODY_BASE + course.floors.length;
  const names = MOVERS.map((mover) => mover.id);
  const positions = MOVERS.map(
    (p) => [p.position[0], p.position[1], p.position[2]] as [number, number, number],
  );
  const rotations = MOVERS.map((p) => [...p.collider.rotation] as [number, number, number, number]);
  const previousX = new Float64Array(MOVERS.length);
  const pose = new Float32Array(7);
  const position: [number, number, number] = [0, 0, 0];
  const rotation: [number, number, number, number] = [0, 0, 0, 1];
  let world: PhysicsWorld | undefined;
  let own = 0;
  let add: PhysicsWorld['addBody'];
  let remove: PhysicsWorld['removeBody'];
  let step: PhysicsWorld['step'];
  return {
    id: 'course-prediction-movers',
    order: 1, // Initialise after physics; dispose before its world is destroyed.
    init(ctx) {
      const live = ctx.get('physics');
      world = live;
      for (let i = 0; i < MOVERS.length; i += 1) {
        const body = MOVERS[i].collider;
        const shape = body.shape;
        if (shape !== 'box' && shape !== 'capsule')
          throw new Error('Course prediction requires a box or capsule mover');
        live.addBody({
          id: MOVER_BODY_BASE + i,
          shape,
          dims: body.dims,
          position: positions[i],
          rotation: rotations[i],
          kind: 'kinematic',
          mass: 1,
          layer: 1,
          mask: (1 << 2) | (1 << 3),
          friction: 0.5,
          restitution: 0,
        });
      }
      /* eslint-disable @typescript-eslint/unbound-method -- Wrappers call with live as this; disposal restores the originals. */
      add = live.addBody;
      remove = live.removeBody;
      step = live.step;
      /* eslint-enable @typescript-eslint/unbound-method */
      live.addBody = (args) => {
        add.call(live, args);
        if (args.kind === 'character' && own === 0) own = args.id;
      };
      live.removeBody = (id) => {
        remove.call(live, id);
        if (id === own) own = 0;
      };
      live.step = (dt, substeps) => {
        const scene = readScene();
        for (let i = 0; i < MOVERS.length; i += 1) {
          const p = positions[i];
          previousX[i] = p[0];
          const entity = scene?.getObjectByName(names[i]);
          if (!entity) continue;
          p[0] = entity.position.x;
          p[1] = entity.position.y;
          p[2] = entity.position.z;
          const q = rotations[i];
          q[0] = entity.quaternion.x;
          q[1] = entity.quaternion.y;
          q[2] = entity.quaternion.z;
          q[3] = entity.quaternion.w;
          live.setTransform(MOVER_BODY_BASE + i, p, q, false);
        }
        const contacts = step.call(live, dt, substeps);
        if (own !== 0 && live.readBodyPose(own, pose, 0)) {
          for (let i = 0; i < MOVERS.length; i += 1) {
            if (!MOVERS[i].carry) continue;
            const shift = moverCarry(
              MOVERS[i],
              course.contact,
              previousX[i],
              positions[i][0],
              pose[0],
              pose[1],
              pose[2],
              live.groundState(own) === 'on-ground',
            );
            if (shift === undefined || shift === 0) continue;
            // Match the authority's arithmetic, including its addition order.
            position[0] = pose[0] + positions[i][0] - previousX[i];
            position[1] = pose[1];
            position[2] = pose[2];
            for (let j = 0; j < 4; j += 1) rotation[j] = pose[3 + j];
            live.setTransform(own, position, rotation, false);
            pose[0] = position[0];
          }
        }
        return contacts;
      };
    },
    dispose() {
      if (!world) return;
      world.addBody = add;
      world.removeBody = remove;
      world.step = step;
      for (let i = 0; i < MOVERS.length; i += 1) world.removeBody(MOVER_BODY_BASE + i);
      own = 0;
      world = undefined;
    },
  };
}
