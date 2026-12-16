/**
 * The start's view: the countdown is used to show off the place and the riders on their machines, the view
 * coming down and turning round them, never sitting still behind them.
 *
 * From the moment the grid is ready the view starts high behind the field, looking out over it at the
 * course ahead; it comes down along the field's left side, crosses in front of the riders low and close
 * (their faces, their machines), goes on round the right side and settles behind the player's own
 * machine, where the race's view takes over without a jump. The match's clock is held at the top of the
 * countdown until `COUNTDOWN` seconds are left, so 3, 2, 1 run over the last swing and GO lands as the
 * view settles.
 *
 * The racing kit's (from Roadkill): it never names a rider or a machine; the game hands it
 * the field and the ground's height, and the race's view pose for the hand-over.
 */
import type { PerspectiveCamera } from 'three/webgpu';
import { Quaternion, Vector3 } from 'three/webgpu';

/** How long the whole show takes, seconds, and how much of its end the countdown's numbers cover. */
export const START_SHOW = { seconds: 8, countdown: 3.0, handOver: 1.3 };

/** One machine on the grid. */
export interface GridMachine {
  readonly pos: { x: number; y: number; z: number };
  /** Radians, the way it faces. */
  readonly heading: number;
}

/** Where the view is and where it looks, this frame. */
export interface ViewPose {
  readonly position: Vector3;
  readonly quaternion: Quaternion;
}

const _p = new Vector3();
const _l = new Vector3();
const _q = new Quaternion();
const _up = new Vector3(0, 1, 0);
const _m = new Vector3();

const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
/** Linear between two values by a share. */
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** A keyframe of the sweep, in the field's own frame (metres from its middle: along the way it faces, to its right, up). */
interface Key {
  /** Seconds into the show. */
  t: number;
  /** The eye: its angle round the field (degrees; 0 in front of the riders, 180 behind, negative on their left), its distance and its height. */
  angle: number;
  dist: number;
  up: number;
  /** Where it looks: along, right, up from the field's middle. */
  look: [number, number, number];
  fov: number;
}

/**
 * The sweep: high behind on the left looking out over the course, down the left side, across the front
 * low, round the right side, behind. The last key is where the hand-over to the race's view begins.
 */
const KEYS: Key[] = [
  { t: 0.0, angle: -150, dist: 40, up: 24, look: [18, 0, 0.5], fov: 58 },
  { t: 2.2, angle: -115, dist: 22, up: 9, look: [6, 0, 1.0], fov: 56 },
  // (the sides within 8 m of the field's middle: the road's hedges and urns stand further out)
  { t: 4.0, angle: -55, dist: 8, up: 2.0, look: [0, 0, 1.1], fov: 50 },
  { t: 5.2, angle: 0, dist: 8, up: 1.3, look: [0, 0, 1.0], fov: 46 },
  { t: 6.3, angle: 60, dist: 7.5, up: 2.2, look: [0, 0, 1.0], fov: 50 },
  { t: 7.2, angle: 125, dist: 7.5, up: 2.8, look: [1, 0, 0.9], fov: 56 },
  { t: 8.0, angle: 165, dist: 7, up: 2.4, look: [3, 0, 0.8], fov: 62 },
];
/** The move starts from rest over this many seconds; after that it runs through the keys without a stop at any. */
const EASE_IN = 1.4;

/** A Catmull-Rom step through four values (a smooth curve through the middle two). */
const catmull = (p0: number, p1: number, p2: number, p3: number, t: number): number => {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
};

export class StartCamera {
  /** Seconds into the show. */
  t = 0;
  readonly #camera: PerspectiveCamera;
  readonly #centre = new Vector3();
  readonly #fx: number;
  readonly #fz: number;
  /** The field's middle's ground, and the ground under the eye read each frame (never under it). */
  readonly #heightAt: (x: number, z: number) => number;
  #fovWas: number;
  #done = false;

  /**
   * @param camera The view.
   * @param field The machines on the grid.
   * @param heightAt The level's ground height.
   */
  constructor(
    camera: PerspectiveCamera,
    field: GridMachine[],
    heightAt: (x: number, z: number) => number,
  ) {
    this.#camera = camera;
    this.#heightAt = heightAt;
    this.#fovWas = camera.fov;
    let sx = 0;
    let sz = 0;
    for (const m of field) {
      this.#centre.x += m.pos.x / field.length;
      this.#centre.y += m.pos.y / field.length;
      this.#centre.z += m.pos.z / field.length;
      sx += Math.sin(m.heading);
      sz += Math.cos(m.heading);
    }
    const n = Math.hypot(sx, sz) || 1;
    this.#fx = sx / n;
    this.#fz = sz / n;
  }

  /** The show is over: the race's view has it. */
  get done(): boolean {
    return this.#done;
  }

  /** Seconds of the show left. */
  get left(): number {
    return Math.max(0, START_SHOW.seconds - this.t);
  }

  /** The eye and where it looks at a moment of the show (world), by the keys. */
  #poseAt(t: number, eye: Vector3, look: Vector3): number {
    const tr = Math.min(START_SHOW.seconds, Math.max(0, t));
    // (from rest at the start; then the keys are passed at a continuous pace, the curve through them)
    const tc = tr < EASE_IN ? tr * smooth(tr / EASE_IN) : tr;
    let k = 0;
    while (k < KEYS.length - 2 && tc > KEYS[k + 1].t) k += 1;
    const a = KEYS[k];
    const b = KEYS[k + 1];
    const u = Math.min(1, Math.max(0, (tc - a.t) / Math.max(1e-6, b.t - a.t)));
    const p0 = KEYS[Math.max(0, k - 1)];
    const p3 = KEYS[Math.min(KEYS.length - 1, k + 2)];
    const angle = (catmull(p0.angle, a.angle, b.angle, p3.angle, u) * Math.PI) / 180;
    const dist = catmull(p0.dist, a.dist, b.dist, p3.dist, u);
    const up = catmull(p0.up, a.up, b.up, p3.up, u);
    const fov = mix(a.fov, b.fov, u);
    const la = mix(a.look[0], b.look[0], u);
    const lr = mix(a.look[1], b.look[1], u);
    const lu = mix(a.look[2], b.look[2], u);
    // (the field's frame: along the way it faces, its right, up)
    const rx = -this.#fz;
    const rz = this.#fx;
    const along = Math.cos(angle) * dist;
    const right = Math.sin(angle) * dist;
    eye.set(
      this.#centre.x + this.#fx * along + rx * right,
      this.#centre.y + up,
      this.#centre.z + this.#fz * along + rz * right,
    );
    // (never within half a metre of the ground under it)
    const ground = this.#heightAt(eye.x, eye.z);
    if (eye.y < ground + 0.5) eye.y = ground + 0.5;
    look.set(
      this.#centre.x + this.#fx * la + rx * lr,
      this.#centre.y + lu,
      this.#centre.z + this.#fz * la + rz * lr,
    );
    return fov;
  }

  /**
   * One frame of the show. The race's view is handed the camera first for the last `handOver`
   * seconds (its own pose, computed by the page before this call) and the show blends into it.
   *
   * @param dt Seconds.
   * @param race The race's view's pose this frame, when the page computed it (the hand-over), else null.
   * @returns True while the show runs; false once it is over.
   */
  frame(dt: number, race: ViewPose | null): boolean {
    if (this.#done) return false;
    this.t += dt;
    const cam = this.#camera;
    const fov = this.#poseAt(this.t, _p, _l);
    _m.copy(_l).sub(_p);
    // (the show's own pose as a rotation, so it can blend with the race's)
    cam.position.copy(_p);
    cam.lookAt(_l);
    _q.copy(cam.quaternion);
    const over = START_SHOW.seconds - START_SHOW.handOver;
    if (race !== null && this.t > over) {
      const b = smooth((this.t - over) / START_SHOW.handOver);
      cam.position.lerpVectors(_p, race.position, b);
      cam.quaternion.slerpQuaternions(_q, race.quaternion, b);
      cam.fov = mix(fov, this.#fovWas, b);
    } else cam.fov = fov;
    cam.updateProjectionMatrix();
    if (this.t >= START_SHOW.seconds) {
      this.#done = true;
      cam.fov = this.#fovWas;
      cam.updateProjectionMatrix();
      return false;
    }
    return true;
  }

  /** Stop the show at once (the match ended, or a measurement asks): the race's view has the camera. */
  end(): void {
    this.#done = true;
    this.#camera.fov = this.#fovWas;
    this.#camera.updateProjectionMatrix();
  }
}

export { _up as START_UP };
