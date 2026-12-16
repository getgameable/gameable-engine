import { PerspectiveCamera, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  ChaseCamera,
  type ChaseProbe,
  type ChaseSubject,
  VIEW_ORDER,
  VIEWS,
} from './chaseCamera.js';
import { START_SHOW, StartCamera } from './startCamera.js';

/** A machine riding straight along +z at 20 m/s, on flat ground. */
function machine(): ChaseSubject & {
  pos: Vector3;
  vel: Vector3;
  forward: Vector3;
  angVel: Vector3;
} {
  return {
    pos: new Vector3(0, 0.5, 0),
    vel: new Vector3(0, 0, 20),
    forward: new Vector3(0, 0, 1),
    angVel: new Vector3(),
    speed: 20,
    groundY: 0,
    body: 7,
  };
}

/** Open ground: nothing stands, nothing is in the way. */
const OPEN: ChaseProbe = { ray: () => null, blocked: () => false };

/** A wall across the machine's line this far behind it (x any, y any): a ray going back meets it there. */
function wallBehind(z: number): ChaseProbe {
  return {
    ray(from, direction, length) {
      if (direction.z >= -1e-6) return null;
      const t = (z - from.z) / direction.z;
      if (t < 0 || t > length) return null;
      return { x: from.x + direction.x * t, y: from.y + direction.y * t, z };
    },
    blocked: (point) => point.z < z,
  };
}

/** Ride `seconds` on at 60 frames a second, the machine moved along its way each frame. */
function ride(
  view: ChaseCamera,
  m: ReturnType<typeof machine>,
  probe: ChaseProbe,
  seconds: number,
): void {
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) {
    m.pos.addScaledVector(m.vel, dt);
    view.follow(m, null, probe, dt);
  }
}

describe('ChaseCamera', () => {
  it('goes through the three views in order and round again', () => {
    const view = new ChaseCamera(new PerspectiveCamera());
    expect(view.view).toBe('chase');
    expect(VIEW_ORDER.map(() => view.cycle())).toEqual(['close', 'wide', 'chase']);
  });

  it('settles behind a machine riding straight on, at the rear corner, the eye over the head', () => {
    const view = new ChaseCamera(new PerspectiveCamera());
    view.options.calm = true;
    const m = machine();
    ride(view, m, OPEN, 4);
    const s = VIEWS.chase;
    // The view's heading is the machine's turned by the corner (it starts on the +1 corner).
    expect(((view.reading.yaw - view.reading.heading) * 180) / Math.PI).toBeCloseTo(-s.corner, 1);
    // Back by the view's distance at this speed, within the corner's angle.
    const back = s.back + s.speedBack * Math.min(1, 20 / 34);
    expect(view.reading.back).toBeCloseTo(back, 1);
    expect(view.camera.position.z).toBeLessThan(m.pos.z);
    expect(view.camera.position.y).toBeGreaterThan(m.pos.y + 1.15);
  });

  it('is pulled in by a wall behind the machine and never sits inside it', () => {
    const view = new ChaseCamera(new PerspectiveCamera());
    view.options.calm = true;
    const m = machine();
    // The wall stays 2 m behind the machine as it rides (a door frame followed).
    const probe: ChaseProbe = {
      ray: (from, direction, length) => wallBehind(m.pos.z - 2).ray(from, direction, length),
      blocked: (point, radius, own) => wallBehind(m.pos.z - 2).blocked(point, radius, own),
    };
    ride(view, m, probe, 4);
    expect(view.camera.position.z).toBeGreaterThan(m.pos.z - 2);
    expect(view.reading.back).toBeLessThan(2);
  });

  it('turns toward a thrown rider and widens to hold both', () => {
    const view = new ChaseCamera(new PerspectiveCamera());
    view.options.calm = true;
    const m = machine();
    ride(view, m, OPEN, 2);
    const rider = new Vector3(m.pos.x + 4, 0.3, m.pos.z + 3);
    for (let i = 0; i < 120; i += 1) view.follow(m, rider, OPEN, 1 / 60);
    const toRider = new Vector3().copy(rider).sub(view.camera.position).normalize();
    const toMachine = new Vector3().copy(m.pos).sub(view.camera.position).normalize();
    const looking = new Vector3(0, 0, -1).applyQuaternion(view.camera.quaternion);
    // Both within the picture's half-width (the field of view is 62 degrees or more).
    expect(Math.acos(looking.dot(toRider))).toBeLessThan(Math.PI / 4);
    expect(Math.acos(looking.dot(toMachine))).toBeLessThan(Math.PI / 4);
  });
});

describe('StartCamera', () => {
  it('sweeps for the show, hands over to the race view and restores the field of view', () => {
    const camera = new PerspectiveCamera(55);
    const field = [
      { pos: { x: -2, y: 0, z: 0 }, heading: 0 },
      { pos: { x: 2, y: 0, z: 0 }, heading: 0 },
    ];
    const show = new StartCamera(camera, field, () => 0);
    expect(show.frame(0.5, null)).toBe(true);
    // Early: high and behind the field (negative z, since it faces +z), looking out over it.
    expect(camera.position.y).toBeGreaterThan(10);
    expect(camera.position.z).toBeLessThan(0);
    expect(camera.fov).not.toBe(55);
    const race = { position: new Vector3(0, 2, -5), quaternion: camera.quaternion.clone() };
    let running = true;
    let frames = 0;
    while (running && frames < 1000) {
      running = show.frame(0.1, race);
      frames += 1;
    }
    expect(show.done).toBe(true);
    expect(show.left).toBe(0);
    // (the show's 8 s at a tenth a frame, give or take the float's rounding)
    expect(Math.abs(frames - (START_SHOW.seconds - 0.5) / 0.1)).toBeLessThanOrEqual(1);
    expect(show.t).toBeGreaterThanOrEqual(START_SHOW.seconds);
    expect(camera.fov).toBe(55);
    // Handed over: at the race view's place.
    expect(camera.position.distanceTo(race.position)).toBeLessThan(0.5);
  });

  it('can be ended at once', () => {
    const camera = new PerspectiveCamera(55);
    const show = new StartCamera(camera, [{ pos: { x: 0, y: 0, z: 0 }, heading: 0 }], () => 0);
    show.frame(1, null);
    show.end();
    expect(show.done).toBe(true);
    expect(camera.fov).toBe(55);
    expect(show.frame(1, null)).toBe(false);
  });
});
