import { defineActor, markPremadeActor } from '../../registry';
import { characterMovement } from '../components/characterMovement';
import { characterMovementStates } from '../components/characterMovementState';
import { Transform } from '../../../ecs';
import { DEFAULT_CHARACTER_MOVEMENT } from '../../../movement/settings';

/**
 * A possessable character bundle rooted in the guest movement capsule.
 * Controllers supply addMovementInput and jump; setDesiredRotation holds a facing.
 *
 * @example
 * const fighter = spawnActor(ctx, CharacterPawn, {
 *   position: { x: 0, y: 1, z: 0 },
 *   props: { character: 'fighter', orientRotationToMovement: false },
 * });
 * setDesiredRotation(fighter.entity, Math.PI / 2);
 */
export const CharacterPawn = defineActor('Character', {
  description: 'Possessable character bundle with walking, jumping and independent facing.',
  category: 'Framework',

  props: {
    character: '',
    maxWalkSpeed: DEFAULT_CHARACTER_MOVEMENT.maxWalkSpeed,
    jumpZVelocity: DEFAULT_CHARACTER_MOVEMENT.jumpZVelocity,
    orientRotationToMovement: true,
    rotationRate: 540,
  },
  propsMeta: {
    character: {
      description: 'Manifest character-bundle id; empty means no bundle.',
      type: 'string',
    },
    maxWalkSpeed: {
      description: 'Maximum walking speed.',
      type: 'number',
      min: 0,
      unit: 'metres/second',
    },
    jumpZVelocity: {
      description: 'Upward speed on jump (world Y; the option name uses a Z-up convention).',
      type: 'number',
      min: 0,
      unit: 'metres/second',
    },
    orientRotationToMovement: {
      description:
        'Turn toward movement; disable to hold a controller yaw with setDesiredRotation.',
      type: 'boolean',
    },
    rotationRate: {
      description: 'Maximum yaw speed.',
      type: 'number',
      min: 0,
      unit: 'degrees/second',
    },
  },
  components: { root: characterMovement() },
  configureComponents(props) {
    return { root: { character: props.character || undefined } };
  },
  construct(self) {
    const state = characterMovementStates.get(self);
    if (!state) throw new Error('Character requires characterMovement root');
    const props = self.props;
    if (
      !Number.isFinite(props.maxWalkSpeed) ||
      props.maxWalkSpeed < 0 ||
      !Number.isFinite(props.jumpZVelocity) ||
      props.jumpZVelocity < 0 ||
      !Number.isFinite(props.rotationRate) ||
      props.rotationRate < 0 ||
      typeof props.orientRotationToMovement !== 'boolean'
    )
      throw new Error('Invalid Character movement properties');
    state.cm.settings.maxWalkSpeed = state.speed = state.baseSpeed = props.maxWalkSpeed;
    state.cm.settings.jumpZVelocity = props.jumpZVelocity;
    state.orient = props.orientRotationToMovement;
    state.rotationRate = props.rotationRate;
  },
  tick(self, ctx) {
    if (!ctx.character.bundleOf(self.entity)) return;
    const state = characterMovementStates.get(self);
    if (!state) return;
    const e = self.entity,
      v = state.cm.velocity;
    const held = !state.orient && state.desiredYaw !== undefined;
    ctx.character.setState(
      e,
      state.cm.mode === 'falling' ? 'jump' : Math.hypot(v.x, v.z) > 0.01 ? 'walk' : 'idle',
      v.x,
      v.y,
      v.z,
      state.cm.mode === 'walking',
      held ? 2 * Math.atan2(Transform.qy[e], Transform.qw[e]) : undefined,
    );
  },
  beginPlay(self, ctx) {
    if (ctx.character.bundleOf(self.entity)) ctx.character.motion(self.entity, { carry: false });
  },
});
markPremadeActor(CharacterPawn);
