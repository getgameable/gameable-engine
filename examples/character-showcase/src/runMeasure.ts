/**
 * The run's measures, read off the rig's bones as the page draws it: how far each foot
 * slides while it is planted (the foot's world travel over the middle of each stance, cm a
 * step, and m/s), the cadence, the step length, and the hips' height against their rest.
 *
 * A stance is a run of frames the foot (the middle of the ankle and the ball) stays within
 * 3 cm of its lowest height over the window; the slide is read over the middle 60 % of it,
 * so heel strike and toe off are left out. The same reading as the offline measure
 * (`sim_blend.mjs`), on the page.
 */
import { type Object3D, Vector3 } from 'three/webgpu';

/** What the page reports for a run. */
export interface RunMeasure {
  /** Seconds the window covers. */
  seconds: number;
  /** The feet's travel while planted, cm a step (the median step of both feet). */
  slideCmPerStep: number;
  /** The worst step, cm. */
  slideMaxCm: number;
  /** The feet's speed while planted, m/s (the median). */
  slideMps: number;
  /** Steps counted in the window, both feet. */
  steps: number;
  /** Steps a minute. */
  stepsPerMin: number;
  /** The step's length, cm (the travel speed over the cadence). */
  stepCm: number;
  /** The hips' mean height, metres, and how far under their rest, cm. */
  hipsY: number;
  hipsDropCm: number;
  /** The hips' bob over the window, cm. */
  hipsBobCm: number;
  /** The last second of samples (time, speed, hips y, left foot y, right foot y), for a check. */
  trace: number[][];
}

interface Sample {
  t: number;
  speed: number;
  left: [number, number, number];
  right: [number, number, number];
  hipsY: number;
}

/** How many seconds of the latest motion the measure reads. */
const WINDOW_S = 6;

/**
 * A measure over one character's bones.
 *
 * @param root The actor's group (the rig's bones are under it).
 * @param hipsRestY The hips' rest height, metres (the character's measures).
 * @returns `sample` every frame, `read` for the numbers.
 */
export function createRunMeasure(
  root: Object3D,
  hipsRestY: number,
): { sample(t: number, speed: number): void; read(): RunMeasure } {
  const find = (name: string): Object3D | null => root.getObjectByName(name) ?? null;
  const bones = {
    leftFoot: find('LeftFoot'),
    leftToe: find('LeftToeBase'),
    rightFoot: find('RightFoot'),
    rightToe: find('RightToeBase'),
    hips: find('Hips'),
  };
  const a = new Vector3();
  const b = new Vector3();
  const samples: Sample[] = [];
  let last: RunMeasure = empty();

  // The ball of the foot is what plants; its height read as the middle of ankle and ball
  // (the core's own reading of a clip's feet, `somaClipFeet`).
  const mid = (foot: Object3D | null, toe: Object3D | null): [number, number, number] => {
    if (!foot) return [0, 0, 0];
    foot.getWorldPosition(a);
    if (toe) toe.getWorldPosition(b);
    else b.copy(a);
    return [b.x, (a.y + b.y) / 2, b.z];
  };

  return {
    sample(t, speed) {
      if (!bones.hips) return;
      const hipsY = bones.hips.getWorldPosition(a).y;
      samples.push({
        t,
        speed,
        left: mid(bones.leftFoot, bones.leftToe),
        right: mid(bones.rightFoot, bones.rightToe),
        hipsY,
      });
      while (samples.length > 0 && samples[0].t < t - WINDOW_S) samples.shift();
    },
    read() {
      // Only the frames the character is at its full speed count (a stand has no steps; the
      // ramps are the blend's business, measured apart).
      const top = Math.max(...samples.map((x) => x.speed));
      const s = samples.filter((x) => x.speed >= top - 0.01 && top > 0.1);
      if (s.length < 30) return last;
      const t0 = s[0].t;
      const t1 = s[s.length - 1].t;
      const seconds = t1 - t0;
      const slides: number[] = [];
      const vels: number[] = [];
      let steps = 0;
      for (const side of ['left', 'right'] as const) {
        let minY = Infinity;
        let maxY = -Infinity;
        for (const x of s) {
          minY = Math.min(minY, x[side][1]);
          maxY = Math.max(maxY, x[side][1]);
        }
        const band = maxY - minY < 0.02 ? Infinity : minY + 0.03;
        const groups: number[][] = [];
        let cur: number[] = [];
        for (let i = 0; i < s.length; i++) {
          if (s[i][side][1] <= band) {
            if (cur.length > 0 && i !== cur[cur.length - 1] + 1) {
              groups.push(cur);
              cur = [];
            }
            cur.push(i);
          }
        }
        if (cur.length > 0) groups.push(cur);
        for (const g of groups) {
          if (g.length < 4) continue;
          // A stance cut by the window's edge is not a step.
          if (g[0] === 0 || g[g.length - 1] === s.length - 1) continue;
          steps += 1;
          const i0 = g[Math.floor(g.length * 0.2)];
          const i1 = g[Math.min(g.length - 1, Math.floor(g.length * 0.8))];
          const p = s[i0][side];
          const q = s[i1][side];
          const d = Math.hypot(q[0] - p[0], q[2] - p[2]);
          slides.push(d);
          const dt = s[i1].t - s[i0].t;
          if (dt > 0) vels.push(d / dt);
        }
      }
      const med = (arr: number[]): number =>
        arr.length === 0 ? 0 : [...arr].sort((p, q) => p - q)[Math.floor(arr.length / 2)];
      const speed = s.reduce((acc, x) => acc + x.speed, 0) / s.length;
      const hipsY = s.reduce((acc, x) => acc + x.hipsY, 0) / s.length;
      let hipsMin = Infinity;
      let hipsMax = -Infinity;
      for (const x of s) {
        hipsMin = Math.min(hipsMin, x.hipsY);
        hipsMax = Math.max(hipsMax, x.hipsY);
      }
      const stepsPerMin = seconds > 0 ? (steps / seconds) * 60 : 0;
      last = {
        seconds: +seconds.toFixed(2),
        slideCmPerStep: +(med(slides) * 100).toFixed(1),
        slideMaxCm: +(Math.max(0, ...slides) * 100).toFixed(1),
        slideMps: +med(vels).toFixed(2),
        steps,
        stepsPerMin: Math.round(stepsPerMin),
        stepCm: stepsPerMin > 0 ? Math.round((speed / (stepsPerMin / 60)) * 100) : 0,
        hipsY: +hipsY.toFixed(3),
        hipsDropCm: +((hipsRestY - hipsY) * 100).toFixed(1),
        hipsBobCm: +((hipsMax - hipsMin) * 100).toFixed(1),
        trace: s
          .slice(0, 80)
          .map((x) => [
            +x.t.toFixed(2),
            +x.speed.toFixed(2),
            +x.hipsY.toFixed(3),
            +x.left[1].toFixed(3),
            +x.right[1].toFixed(3),
          ]),
      };
      return last;
    },
  };
}

/**
 * No measure yet.
 *
 * @returns Zeros.
 */
function empty(): RunMeasure {
  return {
    seconds: 0,
    slideCmPerStep: 0,
    slideMaxCm: 0,
    slideMps: 0,
    steps: 0,
    stepsPerMin: 0,
    stepCm: 0,
    hipsY: 0,
    hipsDropCm: 0,
    hipsBobCm: 0,
    trace: [],
  };
}
