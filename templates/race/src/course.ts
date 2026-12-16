import type { BodySpec, MoverModuleOptions } from 'gameable';

/** The whole course, in metres: top surfaces at y = 2, travelling along -Z. */
export const MAX_PLAYERS = 12;
export const MAX_ENTITIES = 256;
export const TOP = 2;
export const BODY_Y = 3.15;
export const FALL_Y = -5;
export const FINISH_Z = -68;
export const SPAWNS = Array.from(
  { length: MAX_PLAYERS },
  (_, seat) => [((seat % 4) - 1.5) * 1.5, BODY_Y, 2 - Math.floor(seat / 4) * 1.5] as const,
);
/** x, y, z, half-width, half-height, half-length. */
export const FLOORS = [
  [0, 1.5, -2, 5, 0.5, 6],
  [0, 1.5, -12, 4, 0.5, 2.5],
  [0, 1.5, -18.5, 4, 0.5, 2.5],
  // Three overlapping boxes approximate a round sweeper platform.
  [0, 1.5, -27, 5, 0.5, 3],
  [0, 1.5, -27, 4, 0.5, 4],
  [0, 1.5, -27, 3, 0.5, 4.5],
  [0, 1.5, -45, 4, 0.5, 3],
  [0, 1.5, -55, 1.8, 0.5, 7],
  [0, 1.5, -67, 5, 0.5, 5],
  // Back and side rails keep the lobby start platform safe.
  [0, 3, 4, 5, 1, 0.15],
  [-5, 3, -2, 0.15, 1, 6],
  [5, 3, -2, 0.15, 1, 6],
  [0, 2.05, FINISH_Z, 5, 0.05, 0.3],
] as const;
/** Gaps are 1.5 m; moving-platform gaps are 1 m. */
export const GAP_EDGES = [-8, -14.5, -21, -31.5, -36.5, -41];
export const CHECKPOINTS = [
  SPAWNS[0],
  [0, BODY_Y, -23],
  [0, BODY_Y, -30],
  [0, BODY_Y, -44],
] as const;
export const CHECK_Z = [-22.5, -30, -42];
/** x, y, z, half-width, half-height, half-length, travel, frequency. */
export const MOVERS = [
  [0, 2.65, -27, 4.8, 0.25, 0.3, 0, 0.65],
  [0, 1.5, -34.5, 3, 0.5, 2, 1.3, 0.8],
  [0, 1.5, -39, 3, 0.5, 2, 1.3, 0.8],
  [-2.6, 2.8, -52, 1.5, 0.8, 0.7, 1.8, 1.2],
  [2.6, 2.8, -58, 1.5, 0.8, 0.7, 1.8, 1.2],
] as const;
export const RULES = {
  walkSpeed: 4,
  runSpeed: 4,
  jumpSpeed: 6,
  cameraDistance: 4.5,
  cameraHeight: 0.4,
  cameraPitch: -0.22,
  cameraMinPitch: -1.15,
  cameraMaxPitch: 0.6,
};
export const TIMES = {
  loading: 20,
  card: 1.5,
  countdown: 4.5,
  results: 8,
  limit: 180,
  afterFirst: 90,
};
export const KNOCK = { speed: 7, duration: 0.3, cooldown: 0.8, margin: 0.35 };
/** Candy colours for the race course. */
export const PALETTE = [
  [1, 0.31, 0.64],
  [0.49, 0.36, 1],
  [1, 0.82, 0.25],
  [0.18, 0.9, 0.78],
  [0.31, 0.76, 1],
] as const;
/** Capsule foot offset and bounds used by checkpoint, carry and finish checks. */
export const CONTACT = {
  foot: 1.15,
  carryTolerance: 0.12,
  checkpointWidth: 4,
  finishWidth: 5,
  finishMaxY: 6,
};
export const CAMERA = { distance: 4.5, height: 0.4, sensitivity: 0.0024 };
export const BOT_JUMP_LEAD = 0.8;

/** Shared authority and prediction character capsule. */
export const PLAYER_BODY: BodySpec = {
  shape: 'capsule',
  dims: [0.35, 0.8],
  kind: 'character',
  mass: 75,
  layer: { player: true },
  mask: { defaultLayer: true, staticGeometry: true, player: true, character: true },
  flags: { reportContacts: true, lockRotation: true, noSleep: true },
};

/** Motion and collision policy shared by the authority and prediction course. */
export const MOVER_OPTIONS: MoverModuleOptions['movers'] = MOVERS.map((p, i) => ({
  id: `obstacle-${i}`,
  position: [p[0], p[1], p[2]],
  bounds: [p[3], p[4], p[5]],
  collider: {
    shape: i >= 3 ? 'capsule' : 'box',
    dims: i >= 3 ? [0.7, 0.8] : [p[3], p[4], p[5]],
    rotation: i >= 3 ? [0, 0, Math.SQRT1_2, Math.SQRT1_2] : [0, 0, 0, 1],
  },
  motion:
    i === 0
      ? { kind: 'rotate-y', angularRate: p[7] }
      : { kind: 'sine-x', amplitude: p[6], angularRate: p[7], phase: i === 2 ? Math.PI : 0 },
  carry: i === 1 || i === 2,
  knock: i === 0 ? 'rotating-tangent' : i >= 3 ? 'toward-center' : 'none',
}));
