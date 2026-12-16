import { activeRuntime } from '../../../runtime';
import { defineActor, markPremadeActor } from '../../registry';
import { box, mesh } from '../../components';
import { launchCharacter, movementOf } from '../components/characterMovementInput';
import { Velocity, RigidBody, hasComponent } from '../../../ecs';

/**
 * Jump launch velocity and optional mesh appearance.
 *
 * @example const props: Partial<JumpPadProps> = { launch: [0,12,4] };
 */
export interface JumpPadProps {
  /** Manifest mesh id; empty means no mesh. */
  asset: string;
  /** Mesh scale only; collider remains in world metres. */
  scale: [number, number, number];
  /** Mesh RGB material colour. */
  tint: [number, number, number];
  /** Launch velocity in metres/second. */
  launch: [number, number, number];
}
/**
 * Launch an entering character body or entity carrying Velocity. Player movement systems must preserve external launches.
 *
 * @example spawnActor(ctx, JumpPad, {position: {x: 0,y: 0,z: 0}, props: {launch: [0,15,0]}});
 */
export const JumpPad = defineActor<JumpPadProps>('JumpPad', {
  description: 'Launch an entering character body or entity carrying Velocity.',
  category: 'Gameplay',

  propsMeta: {
    asset: { description: 'Manifest mesh id; empty means no mesh.' },
    scale: { type: 'vec3', description: 'Mesh scale only; collider remains in world metres.' },
    tint: { type: 'color', min: 0, max: 1, description: 'Mesh RGB material colour.' },
    launch: {
      type: 'vec3',
      description: 'Entering character/Velocity entity launch velocity [x,y,z], metres/second.',
      unit: 'metres/second',
    },
  },
  events: [],
  components: { root: box([1, 0.5, 1], { collision: 'overlap' }), mesh: mesh('') },
  props: { launch: [0, 10, 0], asset: '', scale: [2, 1, 2], tint: [1, 1, 1] },
  configureComponents(props) {
    return { mesh: { asset: props.asset || undefined, scale: props.scale } };
  },
  construct(self) {
    const [r, g, b] = self.props.tint;
    activeRuntime().commands.setMaterialParam(self.component('mesh'), 'color', {
      tag: 'color',
      val: { r, g, b, a: 1 },
    });
  },
  onBeginOverlap(self, other, ctx) {
    const e = typeof other === 'number' ? other : other.entity,
      v = self.props.launch;
    if (movementOf(e)) {
      launch.x = v[0];
      launch.y = v[1];
      launch.z = v[2];
      launchCharacter(e, launch, true, true);
      return;
    }
    if (hasComponent(ctx.world, e, Velocity)) {
      Velocity.x[e] = v[0];
      Velocity.y[e] = v[1];
      Velocity.z[e] = v[2];
    }
    if (RigidBody.kind[e] === 3) {
      // Jolt's controller consumes desired Y only when grounded. Setting linear velocity also
      // launches an airborne character; moveCharacter supplies its horizontal steering.
      ctx.physics.setVelocity(e, v[0], v[1], v[2]);
      ctx.physics.moveCharacter(e, v[0], v[1], v[2]);
    } else if (hasComponent(ctx.world, e, Velocity)) ctx.physics.setVelocity(e, v[0], v[1], v[2]);
  },
});

markPremadeActor(JumpPad);

const launch = { x: 0, y: 0, z: 0 };
