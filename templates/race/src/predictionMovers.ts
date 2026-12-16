/** Page collision and explicit carry driven by the drawn replicated movers. */
import type { EngineModule } from 'gameable/core';
import type { PhysicsWorld } from 'gameable/physics';
import type { Object3D } from 'three/webgpu';
import { FLOORS, MOVERS } from './course';
import { moverCarry } from './moverCarry';
import { bits, FLOOR_BODY_BASE } from './predictionColliders';
import { Movers } from './prefabs';

const MOVER_BODY_BASE = FLOOR_BODY_BASE + FLOORS.length;

/**
 * Own the page's five kinematic bodies and carry its only predicted character.
 * The step wrapper runs before physics:stepped publishes and records the pose.
 * It also consumes a replicated delta only once when reconciliation replays steps.
 * @example const modules = [physics(options), predictionMovers(() => engine?.scene)];
 */
export function predictionMovers(readScene: () => Object3D | undefined): EngineModule {
  const names = MOVERS.map((_, i) => `obstacle-${i}`);
  const positions = MOVERS.map((p) => [p[0], p[1], p[2]] as [number, number, number]);
  const rotations = MOVERS.map(
    (_, i) =>
      [0, 0, i >= 3 ? Math.SQRT1_2 : 0, i >= 3 ? Math.SQRT1_2 : 1] as [
        number,
        number,
        number,
        number,
      ],
  );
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
    id: 'race-prediction-movers',
    order: 1, // Initialise after physics; dispose before its world is destroyed.
    init(ctx) {
      const live = ctx.get('physics');
      world = live;
      for (let i = 0; i < MOVERS.length; i += 1) {
        const body = Movers[i].body!;
        const shape = body.shape;
        if (shape !== 'box' && shape !== 'capsule')
          throw new Error('Race prediction requires a box or capsule mover');
        live.addBody({
          id: MOVER_BODY_BASE + i,
          shape,
          dims: body.dims!,
          position: positions[i],
          rotation: rotations[i],
          kind: 'kinematic',
          mass: body.mass ?? 1,
          layer: bits(body.layer ?? { defaultLayer: true }),
          mask: body.mask === undefined ? 0xffff : bits(body.mask),
          friction: body.friction ?? 0.5,
          restitution: body.restitution ?? 0,
          flags: body.flags,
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
          for (let i = 1; i <= 2; i += 1) {
            const shift = moverCarry(
              previousX[i],
              positions[i][0],
              MOVERS[i],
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
