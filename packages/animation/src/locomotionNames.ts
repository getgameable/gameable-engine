/**
 * locomotionNames — what the core calls the clips of a locomotion set.
 *
 * The core's walk blend reads a locomotion GROUP: the forward gaits by speed (`walk`,
 * `jog`, `run`, `sprint`, each clip naming its gait) with the character's standing clip,
 * on one shared phase. The clips themselves come from the supplied animation packs (named
 * when they arrive): a set is a `soma-clips` file the character bridge loads for every
 * exported character (`locomotion: { set: <url> }`), its clips called by these names; a
 * game never picks clips from a shared library itself. Until a set is named, every
 * character plays its package's own `idle`, `walk` and `run` in the blend, as today.
 *
 * The kit's line: "walking and running come from the core's locomotion group; the clips
 * come from the supplied packs; a game adds its own clips in the same style".
 */

/** The names of a locomotion set's clips, by what a game asks for. */
export const LOCOMOTION_CLIP_NAMES = Object.freeze({
  /** Standing still (a package's own idle takes its place). */
  idle: 'idle',
  /** The forward gaits the walk blend orders by speed. */
  walk: 'walk',
  jog: 'jog',
  run: 'run',
  sprint: 'sprint',
  /** Side steps and the step back, at a jog. */
  strafeLeft: 'strafe_left',
  strafeRight: 'strafe_right',
  jogBack: 'jog_back',
  /** Turning on the spot, a quarter turn each. */
  turnLeft: 'turn_left',
  turnRight: 'turn_right',
  /** Setting off into a run, and pulling up from one. */
  runStart: 'run_start',
  runStop: 'run_stop',
  /** A jump: the push off, the air, the landing. */
  jumpStart: 'jump_start',
  jumpLoop: 'jump_loop',
  jumpLand: 'jump_land',
} as const);
