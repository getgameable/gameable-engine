/** What the test hook exposes, when `?test=1` is on the URL. */
export interface TestHooks {
  /**
   * Hold a key down, by DOM `code`.
   *
   * @param code A DOM key code such as `KeyW`.
   */
  press(code: string): void;
  /**
   * Let a key up.
   *
   * @param code A DOM key code.
   */
  release(code: string): void;
  /**
   * Tap a key: down and up across one simulation step.
   *
   * The interact and dialogue systems act on the *press edge*, so a test that
   * only calls `press` and waits gets one action and then a held key.
   *
   * @param code A DOM key code.
   * @returns Resolves once the press and release have both been simulated.
   */
  tap(code: string): Promise<void>;
  /**
   * Wait for `n` fixed simulation steps.
   *
   * Steps, not rendered frames: a headless browser with vsync disabled runs
   * `requestAnimationFrame` at several hundred hertz, so counting frames would
   * measure the machine rather than the game.
   *
   * @param n How many simulation steps to wait for.
   * @returns Resolves once the simulation has advanced that far.
   */
  tick(n: number): Promise<void>;
  /**
   * The HUD model currently on screen.
   *
   * @returns Whatever the guest last sent.
   */
  hud(): unknown;
  /**
   * The engine camera's world position.
   *
   * @returns The position.
   */
  camera(): { x: number; y: number; z: number };
  /**
   * The hero's world position, as the host has it.
   *
   * @returns The position.
   */
  hero(): { x: number; y: number; z: number };
  /**
   * What the guest last asked an entity's animation to do.
   *
   * @param entity Entity id; the hero is 1.
   * @returns The recorded intent, or null.
   */
  animation(entity?: number): unknown;
  /**
   * What the character bridge is drawing, for every entity that has a
   * character: the hero and both NPCs.
   *
   * @returns One plain record per live character, safe to send over the
   *   Playwright boundary.
   */
  characters(): CharacterReport[];
  /**
   * What the movement system is drawing for one character: the drawn body's
   * own place and facing (they trail the entity's while a take turns, starts
   * or stops), the take playing, and the entity's own facing beside it.
   *
   * @param entity Entity id; the hero by default.
   * @returns The report, or null before the character has a movement layer.
   */
  motion(entity?: number): MotionReport | null;
  /**
   * The motion set a character moves by: its takes and the turns on the spot it marks.
   *
   * @param entity Entity id; the hero by default.
   * @returns The summary, or null before the character has a movement layer.
   */
  motionSet(entity?: number): unknown;
}

/** One character's movement, flattened for a test. */
export interface MotionReport {
  /** The drawn body's world place, metres. */
  x: number;
  z: number;
  /** The drawn body's facing, radians about +Y (0 faces +Z). */
  yaw: number;
  /** The entity's own facing, the controller's, the same way. */
  facing: number;
  /** The drawn body's speed over the floor this frame, m/s. */
  speed: number;
  /** The take playing (`''` while the body is the character's own idle), and the frame of it. */
  take: string;
  frame: number;
  /** What the body is doing at that frame: `stand`, `walk`, `run`, `sprint`. */
  gait: string;
  /** How much faster or slower than performed the take is played. */
  rate: number;
}

/** One live character, flattened for the end-to-end suite. */
export interface CharacterReport {
  /** Entity id. */
  entity: number;
  /** Manifest id of the bundle. */
  bundleId: string;
  /** Which renderer the character ended up on. */
  kind: string;
  /** True once the rig is drawing. */
  ready: boolean;
  /** Every clip the rig registered, by name. Empty until it is ready. */
  clips: string[];
  /** The guest's own locomotion state name. */
  state: string;
  /** Largest absolute value in the expression half of the control vector. */
  expressionPeak: number;
  /** Largest absolute eye-gaze angle, in radians. */
  gazePeak: number;
  /** Largest head/neck aim angle the animator asked the rig for, in radians. */
  aimPeak: number;
}

declare global {
  interface Window {
    /** Set once the first frames have been drawn. The e2e suite waits on it. */
    __AOS_READY__?: { mode: string; backend: string; characters: string };
    /** Anything that went wrong, so a failure is a message and not a black canvas. */
    __AOS_ERROR__?: string;
    /** Synthetic input, exposed only with `?test=1`. */
    __AOS_TEST__?: TestHooks;
  }
}
