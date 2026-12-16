/**
 * Metre-based movement settings. Gravity and terminal speed are port/world inputs.
 *
 * @example const settings: Partial<CharacterMovementSettings> = { maxWalkSpeed: 4 };
 */
export interface CharacterMovementSettings {
  capsuleRadius: number;
  capsuleHalfHeight: number;
  maxWalkSpeed: number;
  maxWalkSpeedCrouched: number;
  maxAcceleration: number;
  brakingDecelerationWalking: number;
  brakingDecelerationFalling: number;
  groundFriction: number;
  fallingLateralFriction: number;
  brakingFrictionFactor: number;
  useSeparateBrakingFriction: boolean;
  brakingFriction: number;
  brakingSubStepTime: number;
  maxStepHeight: number;
  walkableFloorAngle: number;
  walkableFloorZ: number;
  perchRadiusThreshold: number;
  perchAdditionalHeight: number;
  minFloorDist: number;
  maxFloorDist: number;
  sweepEdgeRejectDistance: number;
  penetrationPullbackDistance: number;
  penetrationOverlapCheckInflation: number;
  maxDepenetrationWithGeometry: number;
  maxDepenetrationWithPawn: number;
  maxDepenetrationWithGeometryAsProxy: number;
  maxDepenetrationWithPawnAsProxy: number;
  maxSimulationTimeStep: number;
  maxSimulationIterations: number;
  minTickTime: number;
  brakeToStopVelocity: number;
  maxStepSideZ: number;
  verticalSlopeNormalZ: number;
  airControl: number;
  airControlBoostMultiplier: number;
  airControlBoostVelocityThreshold: number;
  jumpZVelocity: number;
  gravityScale: number;
  gravity: number;
  terminalVelocity: number;
  maintainHorizontalGroundVelocity: boolean;
  alwaysCheckFloor: boolean;
  forceNextFloorCheck: boolean;
  canWalkOffLedges: boolean;
  canWalkOffLedgesWhenCrouching: boolean;
  ledgeCheckThreshold: number;
  useFlatBaseForFloorChecks: boolean;
  useRVOAvoidance: boolean;
  enablePhysicsInteraction: boolean;
  mass: number;
  initialPushForceFactor: number;
  pushForceFactor: number;
  standingDownwardForceScale: number;
  repulsionForce: number;
  minAnalogWalkSpeed: number;
}
/**
 * Movement defaults in metres; gravity=-9.81 and terminal=55 set acceleration and fall-speed limits.
 * Capsule halfHeight measures half the cylinder, excluding its hemispherical caps (total half-height is 0.88).
 *
 * @example const speed = DEFAULT_CHARACTER_MOVEMENT.maxWalkSpeed; // 6 m/s
 */
export const DEFAULT_CHARACTER_MOVEMENT: Readonly<CharacterMovementSettings> = Object.freeze({
  capsuleRadius: 0.34,
  capsuleHalfHeight: 0.54,
  maxWalkSpeed: 6,
  maxWalkSpeedCrouched: 3,
  maxAcceleration: 20.48,
  brakingDecelerationWalking: 20.48,
  brakingDecelerationFalling: 0,
  groundFriction: 8,
  fallingLateralFriction: 0,
  brakingFrictionFactor: 2,
  useSeparateBrakingFriction: false,
  brakingFriction: 0,
  brakingSubStepTime: 1 / 33,
  maxStepHeight: 0.45,
  walkableFloorAngle: (Math.acos(0.71) * 180) / Math.PI,
  walkableFloorZ: 0.71,
  perchRadiusThreshold: 0,
  perchAdditionalHeight: 0.4,
  minFloorDist: 0.019,
  maxFloorDist: 0.024,
  sweepEdgeRejectDistance: 0.0015,
  penetrationPullbackDistance: 0.00125,
  penetrationOverlapCheckInflation: 0.001,
  maxDepenetrationWithGeometry: 5,
  maxDepenetrationWithPawn: 1,
  maxDepenetrationWithGeometryAsProxy: 1,
  maxDepenetrationWithPawnAsProxy: 0.02,
  maxSimulationTimeStep: 0.05,
  maxSimulationIterations: 8,
  minTickTime: 1e-6,
  brakeToStopVelocity: 0.1,
  maxStepSideZ: 0.08,
  verticalSlopeNormalZ: 0.001,
  airControl: 0.05,
  airControlBoostMultiplier: 2,
  airControlBoostVelocityThreshold: 0.25,
  jumpZVelocity: 4.2,
  gravityScale: 1,
  gravity: -9.81,
  terminalVelocity: 55,
  maintainHorizontalGroundVelocity: true,
  alwaysCheckFloor: true,
  forceNextFloorCheck: true,
  canWalkOffLedges: true,
  canWalkOffLedgesWhenCrouching: false,
  ledgeCheckThreshold: 0.04,
  useFlatBaseForFloorChecks: false,
  useRVOAvoidance: false,
  enablePhysicsInteraction: true,
  mass: 100,
  initialPushForceFactor: 500,
  pushForceFactor: 750000,
  standingDownwardForceScale: 1,
  repulsionForce: 2.5,
  minAnalogWalkSpeed: 0,
});
