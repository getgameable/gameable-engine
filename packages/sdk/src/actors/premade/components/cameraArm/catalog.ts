import { describeComponent } from '../../../componentCatalog';

describeComponent({
  name: 'cameraArm',
  description: 'Collision-aware camera boom with exponential follow.',

  options: {
    attach: { description: 'Parent component name.', type: 'string' },
    offset: { description: 'Local origin.', type: 'vec3', unit: 'metres' },
    rotation: { description: 'Local quaternion.', type: 'object' },
    scale: { description: 'Local scale.', type: 'vec3' },
    length: { description: 'Arm length.', type: 'number', min: 0, unit: 'metres' },
    collide: { description: 'Retract on blocking geometry; defaults to true.', type: 'boolean' },
    doCollisionTest: { description: 'Collision toggle overriding collide.', type: 'boolean' },
    targetOffset: { description: 'World-space boom origin offset.', type: 'vec3', unit: 'metres' },
    socketOffset: {
      description: 'Boom-local endpoint offset, included in probing.',
      type: 'vec3',
      unit: 'metres',
    },
    probeSize: {
      description: 'Sphere radius; zero preserves ray probing.',
      type: 'number',
      min: 0,
      unit: 'metres',
    },
    probeMask: {
      description: 'Physics query layer mask; omitted means all layers.',
      type: 'object',
    },
    inheritPitch: { description: 'Inherit pitch; false retains local pitch.', type: 'boolean' },
    inheritYaw: { description: 'Inherit yaw; false retains local yaw.', type: 'boolean' },
    inheritRoll: { description: 'Inherit roll; false retains local roll.', type: 'boolean' },
    rotationLag: { description: 'Enable quaternion damping; defaults to false.', type: 'boolean' },
    rotationLagSpeed: {
      description: 'Rotation damping rate; zero snaps, default 10.',
      type: 'number',
      min: 0,
      unit: '1/seconds',
    },
    lagSubstepping: {
      description: 'Substep damping with interpolated moving targets.',
      type: 'boolean',
    },
    lagMaxTimeStep: {
      description: 'Maximum damping substep; default 1/60.',
      type: 'number',
      min: 0,
      unit: 'seconds',
    },
    lagMaxDistance: {
      description: 'Maximum origin lag; zero is unlimited.',
      type: 'number',
      min: 0,
      unit: 'metres',
    },
    clampToPhysicsStep: {
      description: 'Cap lag dt to the configured guest fixed physics step.',
      type: 'boolean',
    },
    probeMargin: {
      description: 'Clearance before a hit; defaults to 0.2.',
      type: 'number',
      min: 0,
      unit: 'metres',
    },
    usePawnControlRotation: {
      description: 'Use controlling player look; defaults to true.',
      type: 'boolean',
    },
    lagSpeed: {
      description: 'Exponential follow rate; zero snaps.',
      type: 'number',
      min: 0,
      unit: '1/seconds',
    },
  },
});
