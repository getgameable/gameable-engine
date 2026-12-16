/**
 * The visit's camera, run headless (src/camera.ts): every start view framed from the figure's own top (not the head
 * in the middle of the screen and the character framed low), zooming out ending on the whole figure centred, zooming
 * in ending on the face whatever the start view (a page opened on the whole figure zooms into the head, not the hips),
 * the owner's saved view (rows within 1.2% of the screen: the views look down a little), and the owner's two choices (`camera:`): movable at all, and free all the way round.
 */
import { createGuest, type GameEvent, type Guest } from 'gameable';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  createMockHost,
  endFrame,
} from 'gameable/test';
import { describe, expect, it } from 'vitest';

import {
  aimHeight,
  BOTTOM_MARGIN,
  faceHeight,
  PITCH,
  TOP_MARGIN,
  WHOLE_IN_HEADS,
  ZOOM,
  panMove,
  readFigure,
  readLens,
  readPose,
} from '../src/camera';
import { POSE_RADIUS_RANGE } from '../src/cameraPose';
import { panOf } from '../src/controls';
import game, { rules } from '../src/game';
import {
  LOOK_KIND,
  PLAIN_LOOK,
  lookAsked,
  poseLine,
  readLensWords,
  readPose as readPoseWords,
  type Orbit,
} from '../src/look';

const CHARACTER = 1;
const HEAD = 1.5;

interface Cam {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
  fovYDeg: number;
}

const say = (text: string): GameEvent => ({
  tag: 'conversation-event',
  val: { entity: CHARACTER, kind: 'status', text },
});

function boot(view: string, lines: string[], aspect = '1.600') {
  const host = createMockHost({
    seed: 1,
    nowMs: () => 0,
    assets: ['char.visit'],
    raycast: () => null,
  });
  const guest: Guest = createGuest(host, game);
  guest.init(createGameConfig({ seed: 1n, fixedHz: 60 }));
  const input = createInputState();
  let frame = 0;
  let cam: Cam | undefined;
  let hud: string | undefined;
  const step = (events: GameEvent[] = [], mouse: Partial<typeof input.mouse> = {}): Cam => {
    Object.assign(input.mouse, mouse);
    const out = guest.tick(
      createFrameInput({
        frame,
        dt: 1 / 60,
        elapsed: frame / 60,
        input,
        bodies: new Float32Array(0),
        events,
      }),
    ) as unknown as { camera?: Cam; hud?: string };
    if (out.camera) cam = structuredClone(out.camera);
    hud = out.hud;
    endFrame(input);
    Object.assign(input.mouse, { dx: 0, dy: 0, wheel: 0 });
    frame += 1;
    return cam!;
  };
  step();
  step([
    say(`setup:chat,${view},0`),
    ...lines.map((l) => say(l)),
    say(`aspect:${aspect},0.000,0.040`),
  ]);
  step([say(`ready:${String(HEAD)}`)]);
  return {
    step,
    orbit: (): Orbit | undefined => {
      step([say('orbit?')]);
      return hud ? (JSON.parse(hud) as { orbit?: Orbit }).orbit : undefined;
    },
    zoom: (n: number) => step([], { wheel: n }),
    drag: (dx: number, dy: number) => step([], { dx, dy, buttons: 1 }),
    release: () => step([], { buttons: 0 }),
    /** a move of the view, as the page sends it: shares of the screen's height */
    pan: (sx: number, sy: number) => step([say(`pan:${String(sx)},${String(sy)}`)]),
  };
}

/** Where a point on the figure's axis at height y lands, as a share of the screen's height from its top. */
function row(cam: Cam, y: number): number {
  const d = {
    x: cam.target.x - cam.position.x,
    y: cam.target.y - cam.position.y,
    z: cam.target.z - cam.position.z,
  };
  const look = Math.asin(-d.y / Math.hypot(d.x, d.y, d.z));
  const toPoint = Math.atan2(cam.position.y - y, Math.hypot(cam.position.x, cam.position.z));
  const tan = Math.tan((cam.fovYDeg * Math.PI) / 360);
  return 0.5 + Math.tan(toPoint - look) / (2 * tan);
}

const angle = (cam: Cam): { yaw: number; up: number } => {
  const dx = cam.position.x - cam.target.x;
  const dy = cam.position.y - cam.target.y;
  const dz = cam.position.z - cam.target.z;
  return { yaw: Math.atan2(dx, dz), up: Math.asin(dy / Math.hypot(dx, dy, dz)) };
};

const FIG = { bottom: 0, top: 1.82 };
const FIGURE = `figure:${String(FIG.bottom)},${String(FIG.top)}`;

describe('the visit camera', () => {
  it('reads the figure and the saved view from the lookup, refusing what is not whole', () => {
    expect(readFigure({ figure: { bottom: 0, top: 1.8 } })).toEqual({ bottom: 0, top: 1.8 });
    expect(readFigure({})).toBeNull();
    const pose = { yaw: 0.4, elev: 0.1, radius: 2.5, fov: 28, target: [0, 1.2, 0] };
    expect(readPose({ pose })).toEqual(pose);
    expect(readPose({ pose: null })).toBeNull();
    expect(readPose({ pose: { ...pose, target: undefined } })).toBeNull();
  });

  it("reads the owner's lens from the lookup, a phone's angle falling back to the computer's", () => {
    const lookup = (lens: unknown) => ({ inputs: { camera: { move: true, free: false }, lens } });
    expect(readLens(lookup({ fov: 16.07, phone: 16.07 }))).toEqual({ fov: 16.07, phone: 16.07 });
    expect(readLens(lookup({ fov: 37.85, phone: 19.13 }))).toEqual({ fov: 37.85, phone: 19.13 });
    expect(readLens(lookup({ fov: 37.85 }))).toEqual({ fov: 37.85, phone: 37.85 });
    expect(readLens(lookup({ fov: 0, phone: 20 }))).toBeNull();
    expect(readLens(lookup({ fov: 'wide' }))).toBeNull();
    expect(readLens({ inputs: {} })).toBeNull();
    // the lens beside the lookup's inputs, not at its top: an older lookup has none there either
    expect(readLens({ lens: { fov: 16.07, phone: 16.07 } })).toBeNull();
    expect(readLens({})).toBeNull();
  });

  it("frames every start view with the owner's lens, the top of the hair still under the top margin", () => {
    // the owner's focal length is respected: an 85 mm portrait lens on full frame is 16.07 degrees; the view's own
    // fixed 30 is what the page drew before
    for (const view of ['portrait', 'half', 'body']) {
      const own = boot(view, [FIGURE, 'lens:16.07']).step();
      expect(own.fovYDeg, view).toBeCloseTo(16.07, 2);
      expect(Math.abs(row(own, FIG.top) - TOP_MARGIN), view).toBeLessThan(0.012);
      const stock = boot(view, [FIGURE]).step();
      expect(stock.fovYDeg, `${view} without a lens`).toBe(
        rules.views[view as keyof typeof rules.views].fov,
      );
    }
    // a saved view carries its own lens
    const saved = boot('half', [FIGURE, 'lens:16.07', 'pose:0,0.1,2.5,28,0,1.2,0']).step();
    expect(saved.fovYDeg).toBeCloseTo(28, 5);
  });

  it('round-trips poses at the widest and longest named lenses', () => {
    expect(readLensWords('6.87,110')).toEqual({ fov: 6.87, phone: 110 });
    expect(readLensWords('120')).toBeNull();
    for (const fov of [6.87, 110]) {
      const orbit = [0, 0, 2.5, fov, 0, 1.2, 0];
      const expected = { yaw: 0, elev: 0, radius: 2.5, fov, target: [0, 1.2, 0] };
      const asked = lookAsked({ kind: LOOK_KIND, pose: orbit }, PLAIN_LOOK);
      expect(asked?.pose).toEqual(expected);
      expect(readPoseWords(poseLine(asked?.pose ?? null).slice('pose:'.length))).toEqual(expected);
    }
  });

  it('reports reopenable poses when named views reach either radius limit', () => {
    const cases = [
      { view: 'portrait', height: 0.25, fov: 110, radius: POSE_RADIUS_RANGE.min },
      { view: 'room', height: 12, fov: 6.87, radius: POSE_RADIUS_RANGE.max },
    ];
    for (const { view, height, fov, radius } of cases) {
      const camera = boot(view, [`figure:0,${String(height)}`, `lens:${String(fov)}`]);
      const reported = camera.orbit();
      expect(reported?.[2]).toBe(radius);
      expect(reported?.[3]).toBe(fov);
      const pose = readPoseWords(reported);
      expect(pose).toMatchObject({ radius, fov });
      expect(readPose({ pose })).toEqual(pose);
      const reopened = boot('half', [poseLine(pose)]);
      expect(reopened.orbit()).toEqual(reported);
    }
  });

  it('a move of the view carries the aim as the stage does, and the zoom then goes toward it: the face', () => {
    // before: the aim stood at the start view's height however the visitor zoomed in; with the whole figure in view
    // that is its middle (the hip), and a zoom never reached the face.
    const v = boot('body', [FIGURE]);
    const before = v.step();
    const dist0 = Math.hypot(
      before.position.x - before.target.x,
      before.position.y - before.target.y,
      before.position.z - before.target.z,
    );
    // a drag of a quarter of the screen's height downward: the picture follows the finger, the aim rises by what a
    // quarter of the screen shows at the aim's distance
    const moved = v.pan(0, 0.25);
    const seen = 2 * dist0 * Math.tan((before.fovYDeg * Math.PI) / 360);
    expect(moved.target.y - before.target.y).toBeCloseTo(
      0.25 * seen * Math.cos(angle(before).up),
      2,
    );
    expect(moved.target.x).toBeCloseTo(before.target.x, 5);
    // zooming in now keeps that aim: the camera closes on it, never sliding back to the figure's middle
    let cam = moved;
    for (let i = 0; i < 12; i++) cam = v.zoom(-1);
    expect(cam.target.y).toBeCloseTo(moved.target.y, 5);
    const dist1 = Math.hypot(
      cam.position.x - cam.target.x,
      cam.position.y - cam.target.y,
      cam.position.z - cam.target.z,
    );
    expect(dist1).toBeLessThan(dist0 * 0.5);
    // and the face (just under the top of the hair) can be brought to the middle of the screen
    let face = cam;
    for (let i = 0; i < 40 && Math.abs(row(face, FIG.top - 0.12) - 0.5) > 0.02; i++)
      face = v.pan(0, (0.5 - row(face, FIG.top - 0.12)) * 0.5);
    expect(Math.abs(row(face, FIG.top - 0.12) - 0.5)).toBeLessThan(0.02);
    // a move across follows the camera's own right
    const side = v.pan(0.1, 0);
    expect(side.target.x).toBeLessThan(face.target.x);
  });

  it("the move is the stage's own rule: right and up are the camera's, a drag of the whole height moves what it shows", () => {
    const seen = 2 * 3 * Math.tan((30 * Math.PI) / 360);
    const down = panMove(0, 0, 3, 30, 0, 1);
    expect(down.y).toBeCloseTo(seen, 9);
    expect(down.x).toBeCloseTo(0, 9);
    expect(down.z).toBeCloseTo(0, 9);
    const across = panMove(0, 0, 3, 30, 1, 0);
    expect(across.x).toBeCloseTo(-seen, 9);
    expect(across.y).toBeCloseTo(0, 9);
    // turned a quarter round, "right" is along z
    const turned = panMove(Math.PI / 2, 0, 3, 30, 1, 0);
    expect(turned.x).toBeCloseTo(0, 9);
    expect(turned.z).toBeCloseTo(seen, 9);
  });

  it('a camera the owner kept still is not moved either, and a move interrupts no later framing', () => {
    const still = boot('half', [FIGURE, 'camera:0,0']);
    const before = still.step();
    const after = still.pan(0, 0.25);
    expect(after.target).toEqual(before.target);
    // a view framed again (the owner's figure arriving late) starts from its own aim: the move is forgotten
    const v = boot('body', []);
    const moved = v.pan(0, 0.25);
    const framed = v.step([say(FIGURE)]);
    expect(framed.target.y).not.toBeCloseTo(moved.target.y, 2);
  });

  it("the page's move comes from two fingers dragged together, else the right button, as shares of the height", () => {
    const service = (state: {
      fingers?: number;
      centreX?: number;
      centreY?: number;
      buttons?: number;
      dx?: number;
      dy?: number;
    }) =>
      ({
        state: {
          touch: {
            fingers: state.fingers ?? 0,
            centreX: state.centreX ?? 0,
            centreY: state.centreY ?? 0,
          },
          mouse: { buttons: state.buttons ?? 0, dx: state.dx ?? 0, dy: state.dy ?? 0 },
        },
      }) as unknown as Parameters<typeof panOf>[0];
    // two fingers: the first step only remembers the centre; the next moves by the centre's travel
    const first = panOf(service({ fingers: 2, centreX: 100, centreY: 200 }), null, 400);
    expect(first).toEqual({ sx: 0, sy: 0, two: { x: 100, y: 200 } });
    const next = panOf(service({ fingers: 2, centreX: 140, centreY: 300 }), first.two, 400);
    expect(next.sx).toBeCloseTo(0.1, 9);
    expect(next.sy).toBeCloseTo(0.25, 9);
    // the right button: the mouse's travel; the left button alone moves nothing (it turns)
    expect(panOf(service({ buttons: 4, dx: 40, dy: -20 }), null, 400)).toEqual({
      sx: 0.1,
      sy: -0.05,
      two: null,
    });
    expect(panOf(service({ buttons: 1, dx: 40, dy: -20 }), null, 400)).toEqual({
      sx: 0,
      sy: 0,
      two: null,
    });
  });

  it('every start view puts the top of the hair under the top margin, on a computer and a phone', () => {
    for (const aspect of ['1.600', '0.461']) {
      for (const view of ['portrait', 'half', 'body']) {
        const cam = boot(view, [FIGURE], aspect).step();
        expect(Math.abs(row(cam, FIG.top) - TOP_MARGIN), `${view} at ${aspect}`).toBeLessThan(
          0.012,
        );
      }
    }
  });

  it('the whole-figure view keeps the soles on screen, the bottom margin under them', () => {
    for (const aspect of ['1.600', '0.461']) {
      const cam = boot('body', [FIGURE], aspect).step();
      expect(Math.abs(row(cam, FIG.bottom) - (1 - BOTTOM_MARGIN))).toBeLessThan(0.012);
    }
  });

  it('without a measured figure, the top is taken from the head joint', () => {
    const cam = boot('half', []).step();
    expect(row(cam, HEAD * WHOLE_IN_HEADS)).toBeCloseTo(TOP_MARGIN, 2);
  });

  it('zoomed all the way out, the whole figure is centred, on a computer and a phone', () => {
    for (const [view, aspect] of [
      ['half', '1.600'],
      ['portrait', '1.600'],
      ['half', '0.461'],
      ['body', '0.461'],
    ]) {
      const p = boot(view, [FIGURE, 'camera:1,1'], aspect);
      let cam = p.step();
      for (let i = 0; i < 60; i += 1) cam = p.zoom(3);
      expect(row(cam, (FIG.bottom + FIG.top) / 2), `${view} at ${aspect}`).toBeCloseTo(0.5, 2);
    }
  });

  it('zoomed all the way in, the face is in the middle of the frame, whatever the start view, on a computer and a phone', () => {
    for (const [view, aspect] of [
      ['body', '1.600'],
      ['half', '1.600'],
      ['portrait', '1.600'],
      ['body', '0.461'],
      ['half', '0.461'],
    ]) {
      const p = boot(view, [FIGURE, 'camera:1,1'], aspect);
      let cam = p.step();
      for (let i = 0; i < 60; i += 1) cam = p.zoom(-3);
      expect(row(cam, faceHeight(FIG, HEAD)), `${view} at ${aspect}`).toBeCloseTo(0.5, 2);
      const reach = Math.hypot(
        cam.position.x - cam.target.x,
        cam.position.y - cam.target.y,
        cam.position.z - cam.target.z,
      );
      expect(reach, `${view} at ${aspect}`).toBeCloseTo(ZOOM.near, 3);
    }
  });

  it('zooming in raises the aim a little at a time, never down; zooming back out returns to the start view exactly', () => {
    const p = boot('body', [FIGURE, 'camera:1,1']);
    const open = p.step();
    const rise = faceHeight(FIG, HEAD) - open.target.y;
    expect(rise).toBeGreaterThan(0.5);
    let last = open.target.y;
    const lines = 12;
    for (let i = 0; i < lines; i += 1) {
      const cam = p.zoom(-1);
      expect(cam.target.y).toBeGreaterThanOrEqual(last);
      expect(cam.target.y - last).toBeLessThan(rise * 0.15);
      last = cam.target.y;
    }
    expect(last).toBeGreaterThan(open.target.y + rise * 0.5);
    let cam = open;
    for (let i = 0; i < lines; i += 1) cam = p.zoom(1);
    expect(cam.target.y).toBeCloseTo(open.target.y, 6);
    expect(cam.position.y).toBeCloseTo(open.position.y, 6);
    expect(cam.position.z).toBeCloseTo(open.position.z, 6);
  });

  it('a turn at the nearest zoom goes round the face', () => {
    const p = boot('body', [FIGURE, 'camera:1,1']);
    p.step();
    let cam = p.zoom(-3);
    for (let i = 1; i < 60; i += 1) cam = p.zoom(-3);
    const before = angle(cam).yaw;
    for (let i = 0; i < 10; i += 1) p.drag(-40, 0);
    cam = p.release();
    expect(angle(cam).yaw).toBeGreaterThan(before + 0.5);
    expect(cam.target.y).toBeCloseTo(faceHeight(FIG, HEAD), 6);
    expect(cam.target.x).toBeCloseTo(0, 6);
    expect(cam.target.z).toBeCloseTo(0, 6);
  });

  it('without a measured figure, the nearest zoom finds the face from the head joint', () => {
    const p = boot('half', ['camera:1,1']);
    let cam = p.step();
    for (let i = 0; i < 60; i += 1) cam = p.zoom(-3);
    const fig = { bottom: 0, top: HEAD * WHOLE_IN_HEADS };
    expect(row(cam, faceHeight(fig, HEAD))).toBeCloseTo(0.5, 2);
  });

  it("zooming in from the owner's saved view ends on the face too", () => {
    const p = boot('half', [FIGURE, 'pose:0.5,0.2,2.4,28,0.1,1.3,0', 'camera:1,1']);
    let cam = p.step();
    for (let i = 0; i < 60; i += 1) cam = p.zoom(-3);
    expect(cam.target.y).toBeCloseTo(faceHeight(FIG, HEAD), 6);
    expect(cam.target.x).toBeCloseTo(0.1, 6);
  });

  it("the aim: the start view at its distance, the face at the nearest zoom, the figure's middle far out", () => {
    const start = { dist: 3, y: 0.9 };
    const at = (d: number): number => aimHeight(35, 0.5, 1.6, FIG, HEAD, d, start);
    expect(at(3)).toBe(0.9);
    expect(at(2.999)).toBeCloseTo(0.9, 3);
    expect(at(3.001)).toBeCloseTo(0.9, 3);
    expect(at(ZOOM.near)).toBeCloseTo(faceHeight(FIG, HEAD), 9);
    expect(at(0.3)).toBeCloseTo(faceHeight(FIG, HEAD), 9);
    expect(at(ZOOM.far)).toBeCloseTo((FIG.bottom + FIG.top) / 2, 9);
  });

  it("the owner's saved view is the first view, the same on a phone", () => {
    for (const aspect of ['1.600', '0.461']) {
      const cam = boot('half', [FIGURE, 'pose:0.5,0.2,2.4,28,0.1,1.3,0'], aspect).step();
      expect(cam.fovYDeg).toBeCloseTo(28, 4);
      expect(cam.target.x).toBeCloseTo(0.1, 4);
      expect(cam.target.y).toBeCloseTo(1.3, 4);
      const a = angle(cam);
      expect(a.yaw).toBeCloseTo(0.5, 3);
      expect(a.up).toBeCloseTo(0.2, 3);
      const r = Math.hypot(cam.position.x - 0.1, cam.position.y - 1.3, cam.position.z);
      expect(r).toBeCloseTo(2.4, 3);
    }
  });

  it('limited (a page that sends no choice, or camera:1,0): a little way either side, as before', () => {
    for (const choice of [[], ['camera:1,0']]) {
      const p = boot('half', [FIGURE, ...choice]);
      let cam = p.step();
      for (let i = 0; i < 60; i += 1) cam = p.drag(-80, 0);
      expect(angle(cam).yaw).toBeCloseTo(rules.chatYawLimit, 3);
      for (let i = 0; i < 60; i += 1) cam = p.drag(0, 80);
      expect(angle(cam).up).toBeCloseTo(PITCH.limited.high, 3);
    }
  });

  it('free (camera:1,1): all the way round to her back, and from almost straight above', () => {
    const p = boot('half', [FIGURE, 'camera:1,1']);
    let cam = p.step();
    const steps = Math.round(Math.PI / rules.dragTurn / 100);
    for (let i = 0; i < steps; i += 1) cam = p.drag(-100, 0);
    expect(cam.position.z).toBeLessThan(-1);
    for (let i = 0; i < 60; i += 1) cam = p.drag(0, 100);
    expect(angle(cam).up).toBeCloseTo(PITCH.free.high, 3);
  });

  it('kept still (camera:0,...): no drag turns it and no wheel zooms it', () => {
    const p = boot('half', [FIGURE, 'camera:0,1']);
    const start = p.step();
    for (let i = 0; i < 30; i += 1) p.drag(-100, 60);
    p.release();
    let cam = start;
    for (let i = 0; i < 10; i += 1) cam = p.zoom(3);
    expect(cam.position).toEqual(start.position);
    expect(cam.target).toEqual(start.target);
  });
});
