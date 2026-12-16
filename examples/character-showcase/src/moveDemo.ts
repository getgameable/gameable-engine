/**
 * The lessons page's moves from standing (`lessons.html?mode=move`): what the game asks of
 * the hero second by second, and a view of what the motion layer is doing with it.
 *
 * | `?script=` | What is asked |
 * | --- | --- |
 * | `starts` (default) | From standing, four times: run straight ahead, stop; run to the left, stop; run to the right, stop; turn around and run, stop. 26 s |
 * | `course` | Run ahead over the step and up the slope, stop; turn around and run back down, stop. 20 s |
 * | `walks` | Walking only, from standing: ahead and stop; to the left and stop; to the right and stop; turn around, walk and stop; a few steps and stop; a stroll; a brisk walk. 52 s, at the set's own paces |
 * | `change` | A change of pace while walking: ahead at the slow pace, on at the brisk one, back to the slow one, stop (`?paces=1.0,1.2,1.4`: the slow pace first, the brisk one last). 24 s |
 * | `stops` | The stop asked at ten places of the stride: ten times from standing, ahead and stop, each walk a tenth of a stride longer than the last (3.0 s, then 0.103 s more each time: a stride at 116 steps a minute is 1.03 s). 71 s |
 * | `ramp` | The speed asked taken smoothly from standing up through a walk to a run and back to standing. 28 s |
 * | `present` | A presenter's route on a stage, sent from mark to mark by the directed walk (no stick): walk to a mark, turn to face the room, pause, walk to another mark, face, pause, step back, a few steps to a third mark |
 */
import {
  MOTION_FEATURES,
  searchMotion,
  type MotionLayer,
  type MotionTable,
} from 'gameable/animation';
import {
  CircleGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  Quaternion,
  Vector3,
} from 'three/webgpu';

/** What the game asks of the hero. */
export interface MoveRequest {
  /** Metres a second; 0 to stand. */
  speed: number;
  /** Which way, radians about +Y in the world (0 is +Z, a quarter turn is +X: the hero's left when it faces +Z). */
  heading: number;
  /** The request in plain words, for the panel. */
  words: string;
}

const QUARTER = Math.PI / 2;
/** The walking paces a script may ask for, metres a second (the set's own, measured). */
export interface MovePaces {
  stroll: number;
  normal: number;
  brisk: number;
}

/** Seconds: from, to, the heading (in quarter turns), the words and, when not the speed asked on the address, the pace. */
const SCRIPTS: Record<
  string,
  readonly (readonly [number, number, number, string, (keyof MovePaces)?])[]
> = {
  starts: [
    [1, 4, 0, 'Running straight ahead'],
    [7, 10, 1, 'Running to the left'],
    [13, 16, 0, 'Running to the right'],
    [19, 22, 2, 'Turning around to run'],
  ],
  course: [
    [1, 5.2, 0, 'Running ahead'],
    [9, 13.2, 2, 'Turning around to run'],
  ],
  walks: [
    [1, 5, 0, 'Walking ahead', 'normal'],
    [8, 12, 1, 'Walking to the left', 'normal'],
    [15, 19, 0, 'Walking to the right', 'normal'],
    [22, 26, 2, 'Turning around to walk', 'normal'],
    [29, 30.5, 2, 'A few steps', 'normal'],
    [34, 39, 2, 'Strolling', 'stroll'],
    [42, 47, 2, 'Walking briskly', 'brisk'],
  ],
  stops: [
    [1, 4, 0, 'Walking ahead'],
    [8, 11.103, 0, 'Walking ahead'],
    [15, 18.206, 0, 'Walking ahead'],
    [22, 25.309, 0, 'Walking ahead'],
    [29, 32.412, 0, 'Walking ahead'],
    [36, 39.515, 0, 'Walking ahead'],
    [43, 46.618, 0, 'Walking ahead'],
    [50, 53.721, 0, 'Walking ahead'],
    [57, 60.824, 0, 'Walking ahead'],
    [64, 67.927, 0, 'Walking ahead'],
  ],
  change: [
    [1, 8, 0, 'Walking slowly', 'stroll'],
    [8, 15, 0, 'Walking briskly', 'brisk'],
    [15, 22, 0, 'Walking slowly again', 'stroll'],
  ],
};

/** How long each script lasts, seconds. */
export const MOVE_SCRIPT_SECONDS: Record<string, number> = {
  starts: 26,
  course: 18,
  hold: 30,
  walks: 51,
  change: 24,
  stops: 71,
  ramp: 28,
  present: 46,
};

/** One leg of the presenter's route: a mark on the stage, the facing there, the pace, the pause after. */
export interface PresentLeg {
  words: string;
  x: number;
  z: number;
  facing: number;
  pace: keyof MovePaces;
  pause: number;
}

/** The presenter's route (`?script=present`): the room is toward +X. */
export const PRESENT_ROUTE: readonly PresentLeg[] = [
  {
    words: 'Walking to the first mark',
    x: 0,
    z: 3.2,
    facing: QUARTER_TURN(),
    pace: 'normal',
    pause: 2.5,
  },
  {
    words: 'Walking across to the second mark',
    x: 0,
    z: -1.6,
    facing: QUARTER_TURN(),
    pace: 'stroll',
    pause: 2.5,
  },
  {
    words: 'Stepping back from the room',
    x: -0.4,
    z: -1.6,
    facing: QUARTER_TURN(),
    pace: 'normal',
    pause: 2,
  },
  {
    words: 'A few steps to the third mark',
    x: 0.6,
    z: 0.4,
    facing: QUARTER_TURN(),
    pace: 'normal',
    pause: 3,
  },
];

/**
 * A quarter turn, radians (the facing toward +X).
 *
 * @returns Half of pi.
 */
function QUARTER_TURN(): number {
  return Math.PI / 2;
}

/**
 * Rings on the floor at the route's marks.
 *
 * @param light Whether the stage is the light one.
 * @returns The rings; add them to the scene.
 */
export function createRouteMarks(light: boolean): Group {
  const group = new Group();
  const geometry = new CircleGeometry(0.16, 32);
  geometry.rotateX(-Math.PI / 2);
  for (const leg of PRESENT_ROUTE) {
    const ring = new Mesh(
      geometry,
      new MeshBasicMaterial({ color: light ? 0x1fae84 : 0x74ecc6, depthWrite: false }),
    );
    ring.position.set(leg.x, 0.004, leg.z);
    group.add(ring);
  }
  return group;
}

/**
 * What the game asks at a moment of a script.
 *
 * @param script The script's name.
 * @param t Seconds since the page started.
 * @param speed The speed a run is asked at, metres a second (the top speed of `ramp`).
 * @param out Filled in place.
 * @param paces The walking paces, for a script that asks by pace.
 * @returns `out`.
 */
export function moveRequestAt(
  script: string,
  t: number,
  speed: number,
  out: MoveRequest,
  paces?: Readonly<MovePaces>,
): MoveRequest {
  if (script === 'ramp') {
    // standing, up to the top speed over 12 s, held 2 s, down over 10 s, standing
    const share = Math.min(1, Math.max(0, (t - 1) / 12)) - Math.min(1, Math.max(0, (t - 15) / 10));
    out.speed = share * speed < 0.16 ? 0 : share * speed;
    out.heading = 0;
    out.words =
      out.speed === 0 ? 'Standing' : `Asked to go at ${out.speed.toFixed(1)} metres a second`;
    return out;
  }
  if (script === 'hold') {
    // (walking ahead from one second on, for a measurement)
    out.speed = t >= 1 ? speed : 0;
    out.heading = 0;
    out.words = out.speed > 0 ? 'Walking ahead' : 'Standing';
    return out;
  }
  const steps = SCRIPTS[script] ?? SCRIPTS.starts;
  out.speed = 0;
  out.words = 'Standing';
  for (const [from, to, quarters, words, pace] of steps) {
    if (t >= from) out.heading = quarters * QUARTER;
    if (t >= from && t < to) {
      out.speed = pace !== undefined && paces !== undefined ? paces[pace] : speed;
      out.words = words;
    }
  }
  return out;
}

/**
 * Time the search on a table: many searches, each for a frame of the set a little off (what
 * a body in motion asks for), on the page's own clock.
 *
 * @param table The table.
 * @param rounds How many searches.
 * @returns Milliseconds a search.
 */
export function timeSearch(table: MotionTable, rounds = 4000): number {
  const N = MOTION_FEATURES;
  const query = new Float32Array(N);
  const scaled = new Float32Array(N);
  const out = { frame: -1, cost: 0 };
  const started = performance.now();
  for (let i = 0; i < rounds; i++) {
    const f = (i * 37) % table.data.frames;
    for (let k = 0; k < N; k++)
      query[k] =
        (table.scale[k] > 0 ? table.features[f * N + k] / table.scale[k] : 0) +
        table.mean[k] +
        (((i + k) % 5) - 2) * 0.08;
    searchMotion(table, query, scaled, out);
  }
  return (performance.now() - started) / rounds;
}

/** A view of the motion layer for us: the path asked for, the path of the take playing. */
export interface MotionView {
  /** The dots; add it to the scene. */
  readonly object: Group;
  /**
   * Place the dots.
   *
   * @param motion The layer.
   * @param heightAt The ground's height at a world point.
   */
  update(motion: MotionLayer, heightAt: (x: number, z: number) => number): void;
}

/**
 * Make the motion layer's view: three pink dots where the game wants the hero in a third,
 * two thirds and one second, three mint dots where the take playing goes.
 *
 * @returns The view.
 */
export function createMotionView(): MotionView {
  const object = new Group();
  const geometry = new CircleGeometry(0.07, 16);
  geometry.rotateX(-Math.PI / 2);
  const dots = (color: number): Mesh[] =>
    [0, 1, 2].map(() => {
      const dot = new Mesh(geometry, new MeshBasicMaterial({ color, depthWrite: false }));
      object.add(dot);
      return dot;
    });
  const wanted = dots(0xff7ab8);
  const matched = dots(0x1fae84);
  return {
    object,
    update(motion, heightAt) {
      const [x, z, yaw] = motion.debug.root;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const place = (dot: Mesh, lx: number, lz: number, lift: number): void => {
        const wx = x + lx * cos + lz * sin;
        const wz = z - lx * sin + lz * cos;
        dot.position.set(wx, heightAt(wx, wz) + lift, wz);
      };
      for (let h = 0; h < 3; h++) {
        place(wanted[h], motion.debug.wanted[h * 2], motion.debug.wanted[h * 2 + 1], 0.012);
        place(matched[h], motion.debug.matched[h * 2], motion.debug.matched[h * 2 + 1], 0.008);
        matched[h].visible = motion.engaged;
      }
    },
  };
}

/** Numbers in one row of a pose probe. */
export const POSE_ROW = 15;
/** Numbers in one row of its second table. */
export const POSE_MORE_ROW = 7;

/**
 * A probe on a character's bones, for checking a recording by numbers: every frame it adds
 * a row to `rows`: the time; the left ankle (x, y, z) and ball (y); the right ankle and
 * ball; the hips (x, y, z); the sharpest turn of any joint since the last frame, degrees;
 * the two feet's contacts as given. A second table, `more`, has a row per frame too: the
 * balls of the feet over the ground (left x, z; right x, z), the search's jumps so far, and
 * how far the feet's layer holds each foot from the pose's place (left, right; metres).
 *
 * @param root The character's object (its bones under it).
 * @returns `sample` every frame; `rows` and `more` hold what it read.
 */
export function createPoseProbe(root: Object3D): {
  rows: number[];
  more: number[];
  /** Per row, the joint that turned the sharpest. */
  sharpest: string[];
  sample(
    t: number,
    left: number,
    right: number,
    jumps?: number,
    pullLeft?: number,
    pullRight?: number,
  ): void;
} {
  const bones: Object3D[] = [];
  root.traverse((node) => {
    if ((node as { isBone?: boolean }).isBone === true) bones.push(node);
  });
  const last = bones.map((b) => b.quaternion.clone());
  const find = (name: string): Object3D | null => root.getObjectByName(name) ?? null;
  const joints = ['LeftFoot', 'LeftToeBase', 'RightFoot', 'RightToeBase', 'Hips'].map(find);
  const v = new Vector3();
  const q = new Quaternion();
  const rows: number[] = [];
  const more: number[] = [];
  const sharpestNames: string[] = [];
  let first = true;
  return {
    rows,
    more,
    sharpest: sharpestNames,
    sample(t, left, right, jumps = 0, pullLeft = 0, pullRight = 0) {
      let sharpest = 0;
      let which = '';
      for (let i = 0; i < bones.length; i++) {
        // (normalised: a clip can leave a joint's rotation a little off unit length)
        q.copy(bones[i].quaternion).normalize();
        const turn = first ? 0 : last[i].angleTo(q);
        if (turn > sharpest) {
          sharpest = turn;
          which = bones[i].name;
        }
        last[i].copy(q);
      }
      sharpestNames.push(which);
      first = false;
      const at = (joint: Object3D | null): Vector3 =>
        joint ? joint.getWorldPosition(v) : v.set(0, 0, 0);
      rows.push(t);
      at(joints[0]);
      rows.push(v.x, v.y, v.z);
      rows.push(at(joints[1]).y);
      at(joints[2]);
      rows.push(v.x, v.y, v.z);
      rows.push(at(joints[3]).y);
      at(joints[4]);
      rows.push(v.x, v.y, v.z);
      rows.push((sharpest * 180) / Math.PI, left, right);
      at(joints[1]);
      more.push(v.x, v.z);
      at(joints[3]);
      more.push(v.x, v.z, jumps, pullLeft, pullRight);
    },
  };
}
