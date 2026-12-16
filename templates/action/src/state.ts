/**
 * The game's state, in one place, reset in `init` (the wasm build freezes module state
 * into the binary, so nothing here may count on its initial value).
 */

/** Where the game is. */
export type Phase = 'select' | 'play' | 'won' | 'dead';

/** A camera the page computed for a hero (the body framing, relative to the hero's feet). */
export interface Frame {
  eye: [number, number, number];
  target: [number, number, number];
  fov: number;
}

/** The play camera rule's numbers for the chosen hero (the page computes them from its measures). */
export interface PlayCam {
  up: number;
  back: number;
  pitchDeg: number;
  fov: number;
}

export const MAX_HEROES = 8;

export const state = {
  phase: 'select' as Phase,
  /** How many heroes the page named, and the entity of each. */
  heroCount: 0,
  heroes: new Int32Array(MAX_HEROES),
  /** Which hero the camera is on in the selector, and where it was. */
  focus: 0,
  focusFrom: 0,
  focusBlend: 1,
  /** Each hero's turntable angle (radians), the page's framing for it, and whether it drew yet. */
  turn: new Float64Array(MAX_HEROES),
  frames: new Array<Frame | null>(MAX_HEROES).fill(null),
  drawn: new Uint8Array(MAX_HEROES),
  /** The chosen hero's entity, 0 before the choice; the play camera for it. */
  hero: 0,
  heroIndex: -1,
  play: null as PlayCam | null,
  /** The hero's walk: facing (radians) and the smoothed velocity. */
  facing: Math.PI,
  vx: 0,
  vz: 0,
  /** The hero's attack: seconds left in the swing, and whether its blow landed yet. */
  attacking: 0,
  struck: false,
  /** The encounter: started, done; the fight's enemies. */
  fightStarted: false,
  fightDone: false,
  /** A moment (a cutscene slot) the page should play, cleared once sent. */
  moment: '',
  /** Seconds the hero has been dead or the level won, for the retry hint. */
  since: 0,
  /** The screen's shape (width / height), from the page. */
  aspect: 1,
  touch: false,
};

/** Back to the start, before anything spawned. */
export function resetState(): void {
  state.phase = 'select';
  state.heroCount = 0;
  state.heroes.fill(0);
  state.focus = 0;
  state.focusFrom = 0;
  state.focusBlend = 1;
  state.turn.fill(0);
  state.frames.fill(null);
  state.drawn.fill(0);
  state.hero = 0;
  state.heroIndex = -1;
  state.play = null;
  state.facing = Math.PI;
  state.vx = state.vz = 0;
  state.attacking = 0;
  state.struck = false;
  state.fightStarted = false;
  state.fightDone = false;
  state.moment = '';
  state.since = 0;
  state.aspect = 1;
  state.touch = false;
}
