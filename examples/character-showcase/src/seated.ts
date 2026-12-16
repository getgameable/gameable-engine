/**
 * Moves from the seat, shown: a rider sat astride a plain bench with a bar for its two grips
 * and two rests for its feet, at a machine's own numbers, plays a move of a riding set on one
 * limb over the riding pose (the bridge's `motion.riding` and `seatedMove`). The character and
 * the set are the lessons page's copies (`public/lessons/`; never committed). The takes of the
 * set this page is shown with are STAND-INS cut from everyday takes: they prove the layer,
 * and nobody judges their look.
 *
 * | Address | What |
 * | --- | --- |
 * | `?name=Lars` | The rider |
 * | `?set=<address>` | The riding set. Default `/lessons/motion/riding-standins.motion.bin`; `?set=none`: no riding set (the bridge then has no `seatedMove`) |
 * | `?machine=pink|juggernaut|storm` | Whose numbers the bench is built to (the seat, the two grips, the two rests). Default `pink` |
 * | `?view=side|three-quarter|front` | Where the camera stands |
 * | `?bars=20` | Degrees the bars are turned to the left |
 * | `?marks=0` | No target ball |
 * | `?floor=plain` | A plain floor with no grid |
 * | `?hud=0` | No words over the picture (for a picture or a recording) |
 * | `?keepOut=bench|pink` | What the rider is kept out of. `bench`: the bench's own shape, made here from its boxes and bars. `pink`: the Pink Menace's own shape (`/lessons/machines/pink_menace/keepout.json`), its top drawn as a grey surface in place of the bench's long body and seat pad. Left out: no shape. The rider's body is `/lessons/characters/<name>/body.json` when that file exists |
 * | `?field=0` | The keep-out shape without its distances (the two maps alone), for a comparison. Left out: with them where the shape's file holds them (the bench's: `/lessons/machines/bench_<machine>/keepout.json`, made from this page's own maps with `packages/animation/tools/keepout_field.py`) |
 * | `?limit=1` | With a keep-out shape: a move's trunk, neck and head are kept out of the shape (the limit as it stands: not usable yet). Left out or `?limit=0`: a move is laid on as it is, whatever it goes into (the riding pose itself is still held off the shape, and the gaps are still measured) |
 *
 * Keys: `1` `2` `3` ... play the set's moves in the order of the buttons (each move on each
 * side it has); `T` gives the next move the ball as its target or not; the arrow keys and
 * `PageUp` / `PageDown` move the ball; `[` and `]` turn the bars; `V` goes round the views;
 * `X` stops the move playing.
 *
 * `window.__SEATED__` carries the engine, the bridge, the bench's parts, the ball, what was
 * said, the keep-out shape when one was asked, and a row a frame for watching by numbers.
 */
import {
  type SeatedBody,
  type SeatedBodyPart,
  type SeatedKeepOutField,
  type SeatedKeepOutMap,
  type SeatedKeepOutSides,
} from 'gameable/animation';
import { createEngine, type Engine } from 'gameable/core';
import { splat } from 'gameable/splat';
import {
  createCharacterBridge,
  type CharacterBridge,
  type CharacterBridgeEntry,
  type CharacterSeat,
} from 'gameable/host/characters';
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  GridHelper,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three/webgpu';

const query = new URLSearchParams(location.search);
const heroName = query.get('name') ?? 'Lars';
const setAsked = query.get('set') ?? '/lessons/motion/riding-standins.motion.bin';
const machineAsked = query.get('machine') ?? 'pink';
const keepAsked = query.get('keepOut');
/** Which keep-out shape the seat is given: the bench's own, the Pink Menace's, or none. */
const keepKind: 'bench' | 'pink' | null =
  keepAsked === 'bench' || keepAsked === 'pink' ? keepAsked : null;
/** Whether a move is kept out of the shape too (`?limit=1`; left out or `?limit=0`: it is laid on as it is). */
const limitOn = query.get('limit') === '1';
/** Whether the shape's distances are given to the seat where its file holds them (`?field=0`: not). */
const fieldOn = query.get('field') !== '0';
const marks = query.get('marks') !== '0';
const plainFloor = query.get('floor') === 'plain';
const hud = query.get('hud') !== '0';

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const statsElement = document.getElementById('stats') as HTMLElement;
const errorElement = document.getElementById('error') as HTMLElement;
const subtitle = document.getElementById('subtitle') as HTMLElement;
const controls = document.getElementById('controls') as HTMLElement;
if (!hud) document.body.classList.add('bare');

/**
 * Where a rider meets a machine, in the machine's own frame: metres, +x its left, +y up, +z
 * its front, the origin the middle of its base. A grip's `along` is the way its bar runs
 * outward (the left grip's; the right one's is its mirror).
 */
interface Machine {
  seat: [number, number, number];
  grip: [number, number, number];
  along: [number, number, number];
  rest: [number, number, number];
}
/** The racing game's machines, as their packages state them. */
const MACHINES: Record<string, Machine> = {
  pink: {
    seat: [0, 0.8056, -0.2526],
    grip: [0.4215, 0.8, 0.311],
    along: [0.7468, -0.0206, -0.6647],
    rest: [0.4545, 0.3613, -0.3288],
  },
  juggernaut: {
    seat: [0, 1.1663, -0.1728],
    grip: [0.6177, 1.5427, 0.1699],
    along: [0.7445, -0.0751, -0.6634],
    rest: [0.5583, 0.5195, 0.2329],
  },
  storm: {
    seat: [0, 0.7778, -0.0804],
    grip: [0.4428, 0.7962, 0.5487],
    along: [0.8984, 0.0686, -0.4338],
    rest: [0.3008, 0.3684, -0.276],
  },
};
const machine: Machine = MACHINES[machineAsked] ?? MACHINES.pink;

/**
 * The camera's views, by name: the way it stands from the middle of the rider and the bench
 * (across and along, each of length 1). It stands at the rider's chest height, far enough
 * for the rider to fill about six tenths of the picture's height, the whole bench in it.
 */
const VIEWS: Record<string, [number, number]> = {
  side: [-1, 0],
  'three-quarter': [-Math.SQRT1_2, Math.SQRT1_2],
  front: [0, 1],
};
const VIEW_NAMES = Object.keys(VIEWS);

/** The parts of the body a keep-out shape holds off itself, in the order a row states their gaps. */
const PARTS: readonly SeatedBodyPart[] = [
  'trunk',
  'head',
  'left-arm',
  'right-arm',
  'left-leg',
  'right-leg',
];

/** A keep-out shape as its file states it (`packages/animation/tools/keepout_shape.py`). */
interface ShapeFile {
  x0: number;
  z0: number;
  step: number;
  columns: number;
  rows: number;
  heights: (number | null)[];
  sides?: {
    y0: number;
    z0: number;
    step: number;
    columns: number;
    rows: number;
    left: (number | null)[];
    right: (number | null)[];
  };
  /** The same shape as distances (`packages/animation/tools/keepout_field.py`): 16-bit whole numbers of `unit` metres, base64. */
  field?: {
    x0: number;
    y0: number;
    z0: number;
    step: number;
    columns: number;
    rows: number;
    layers: number;
    unit: number;
    distances: string;
  };
}

/** A keep-out shape as the seat takes it: the top's map, the sides' map, and the same shape as distances where a file holds them. */
interface Shape {
  map: SeatedKeepOutMap;
  sides: SeatedKeepOutSides | null;
  field?: SeatedKeepOutField | null;
}

/**
 * A shape file's distances as the seat takes them (as the riding page reads them).
 *
 * @param file The file.
 * @returns The distances, or null when the file holds none.
 */
function fieldOfFile(file: ShapeFile): SeatedKeepOutField | null {
  if (!file.field) return null;
  const { unit, distances, ...grid } = file.field;
  const bytes = Uint8Array.from(atob(distances), (letter) => letter.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const metres = new Float32Array(bytes.length >> 1);
  for (let k = 0; k < metres.length; k += 1) metres[k] = view.getInt16(2 * k, true) * unit;
  return { ...grid, distances: metres };
}

/**
 * Whether a shape file states the same two maps as a shape made here (the bench's): the
 * file's distances then say the page's own shape.
 *
 * @param file The file.
 * @param shape The shape made here.
 * @returns Whether every number of the two maps is the same to the millimetre.
 */
function sameMaps(file: ShapeFile, shape: Shape): boolean {
  const same = (a: (number | null)[], b: ArrayLike<number>): boolean => {
    if (a.length !== b.length) return false;
    for (let k = 0; k < a.length; k += 1) {
      const x = a[k];
      const y = b[k];
      if (x === null ? Number.isFinite(y) : !(Math.abs(x - y) < 5e-4)) return false;
    }
    return true;
  };
  const { map, sides } = shape;
  return (
    file.columns === map.columns &&
    file.rows === map.rows &&
    Math.abs(file.x0 - map.x0) < 1e-6 &&
    Math.abs(file.z0 - map.z0) < 1e-6 &&
    Math.abs(file.step - map.step) < 1e-9 &&
    same(file.heights, map.heights) &&
    file.sides !== undefined &&
    sides !== null &&
    file.sides.columns === sides.columns &&
    file.sides.rows === sides.rows &&
    same(file.sides.left, sides.left) &&
    same(file.sides.right, sides.right)
  );
}

/**
 * A file that may not be there.
 *
 * @param url Its address.
 * @returns What it holds, or null when there is none.
 */
async function maybe<T>(url: string): Promise<T | null> {
  try {
    const answer = await fetch(url);
    return answer.ok ? ((await answer.json()) as T) : null;
  } catch {
    return null;
  }
}

/**
 * A shape file as the seat takes it: where the file has nothing (null), the top is
 * -Infinity and a side is not a number.
 *
 * @param file The file.
 * @returns The shape.
 */
function shapeOfFile(file: ShapeFile): Shape {
  return {
    map: {
      x0: file.x0,
      z0: file.z0,
      step: file.step,
      columns: file.columns,
      rows: file.rows,
      heights: Float32Array.from(file.heights, (h) => h ?? -Infinity),
    },
    sides: file.sides
      ? {
          ...file.sides,
          left: Float32Array.from(file.sides.left, (x) => x ?? Number.NaN),
          right: Float32Array.from(file.sides.right, (x) => x ?? Number.NaN),
        }
      : null,
    field: fieldOfFile(file),
  };
}

/**
 * The nearest whole number, a half going to the even one (as numpy's `rint`).
 *
 * @param value A number.
 * @returns The whole number.
 */
function rint(value: number): number {
  const whole = Math.round(value);
  return Math.abs(value % 1) === 0.5 && whole % 2 !== 0 ? whole - 1 : whole;
}

/**
 * The keep-out shape of everything drawn under one object, in that object's own frame: what
 * `packages/animation/tools/keepout_shape.py` writes for a model of the same triangles, made
 * the way that script makes it. Every triangle (its corners as a model file holds them: 32
 * bit) is covered with points no further apart than 0.45 of a step; each point goes to its
 * nearest place of the top's map (the highest point there stays) and of the sides' map (the
 * furthest to the left and to the right at that height and place along). The maps reach 0.1 m
 * past the triangles; a number is kept to the millimetre.
 *
 * @param root The object: its own frame is the shape's (+x left, +y up, +z front).
 * @param step The distance between two places, metres.
 * @returns The shape.
 */
function shapeOfMeshes(root: Object3D, step = 0.01): Shape {
  root.updateMatrixWorld(true);
  const toRoot = new Matrix4().copy(root.matrixWorld).invert();
  const matrix = new Matrix4();
  const corner = new Vector3();
  const corners: number[] = [];
  root.traverse((node) => {
    const mesh = node as Mesh;
    if ((mesh as { isMesh?: boolean }).isMesh !== true) return;
    matrix.multiplyMatrices(toRoot, mesh.matrixWorld);
    const position = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.getIndex();
    const count = Math.floor((index ? index.count : position.count) / 3) * 3;
    for (let k = 0; k < count; k += 1) {
      corner.fromBufferAttribute(position, index ? index.getX(k) : k).applyMatrix4(matrix);
      corners.push(Math.fround(corner.x), Math.fround(corner.y), Math.fround(corner.z));
    }
  });
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < corners.length; k += 1) {
    low[k % 3] = Math.min(low[k % 3], corners[k]);
    high[k % 3] = Math.max(high[k % 3], corners[k]);
  }
  const reach = (a: number, b: number): number =>
    Math.ceil((Math.max(Math.abs(a), Math.abs(b)) + 0.1) / step) * step;
  const half = reach(low[0], high[0]);
  const long = reach(low[2], high[2]);
  const x0 = -half;
  const z0 = -long;
  const columns = Math.round((2 * half) / step) + 1;
  const rows = Math.round((2 * long) / step) + 1;
  const sideRows = Math.ceil((high[1] + 0.1) / step) + 1;
  const top = new Float64Array(columns * rows).fill(-Infinity);
  const left = new Float64Array(sideRows * rows).fill(-Infinity);
  const right = new Float64Array(sideRows * rows).fill(Infinity);
  const spacing = step * 0.45;
  for (let k = 0; k < corners.length; k += 9) {
    const t = corners.slice(k, k + 9);
    const edge = Math.max(
      Math.hypot(t[3] - t[0], t[4] - t[1], t[5] - t[2]),
      Math.hypot(t[6] - t[3], t[7] - t[4], t[8] - t[5]),
      Math.hypot(t[0] - t[6], t[1] - t[7], t[2] - t[8]),
    );
    const n = Math.min(400, Math.max(1, Math.ceil(edge / spacing)));
    for (let i = 0; i <= n; i += 1) {
      for (let j = 0; i + j <= n; j += 1) {
        const u = i / n;
        const w = j / n;
        const a = 1 - u - w;
        const x = a * t[0] + u * t[3] + w * t[6];
        const y = a * t[1] + u * t[4] + w * t[7];
        const z = a * t[2] + u * t[5] + w * t[8];
        const column = rint((x - x0) / step);
        const row = rint((z - z0) / step);
        if (row < 0 || row >= rows) continue;
        if (column >= 0 && column < columns) {
          const at = row * columns + column;
          if (y > top[at]) top[at] = y;
        }
        const up = rint(y / step);
        if (up < 0 || up >= sideRows) continue;
        const at = up * rows + row;
        if (x > left[at]) left[at] = x;
        if (x < right[at]) right[at] = x;
      }
    }
  }
  const mm = (value: number): number => Math.round(value * 1000) / 1000;
  return {
    map: {
      x0: Math.round(x0 * 1e4) / 1e4,
      z0: Math.round(z0 * 1e4) / 1e4,
      step,
      columns,
      rows,
      heights: Float32Array.from(top, (h) => (Number.isFinite(h) ? mm(h) : -Infinity)),
    },
    sides: {
      y0: 0,
      z0: Math.round(z0 * 1e4) / 1e4,
      step,
      columns: rows,
      rows: sideRows,
      left: Float32Array.from(left, (x) => (Number.isFinite(x) ? mm(x) : Number.NaN)),
      right: Float32Array.from(right, (x) => (Number.isFinite(x) ? mm(x) : Number.NaN)),
    },
  };
}

/**
 * The top of a keep-out shape as a surface to look at: a point at each place of the map that
 * has a height, joined to its neighbours. Nothing lights this stage, so each point is given
 * its own grey: lighter where the surface faces up and toward the cameras' side, a little
 * lighter the higher it is, darker where it falls away steeply.
 *
 * @param map The top's map.
 * @returns The surface, in the map's own frame.
 */
function surfaceOf(map: SeatedKeepOutMap): Mesh {
  const { columns, rows, step, x0, z0, heights } = map;
  const number = new Int32Array(columns * rows).fill(-1);
  const places: number[] = [];
  const greys: number[] = [];
  let lowest = Infinity;
  let highest = -Infinity;
  for (let k = 0; k < columns * rows; k += 1) {
    const h = heights[k];
    if (!Number.isFinite(h)) continue;
    lowest = Math.min(lowest, h);
    highest = Math.max(highest, h);
  }
  const span = Math.max(1e-6, highest - lowest);
  /** The height at a place, or the height given where the map has nothing there. */
  const heightAt = (row: number, column: number, other: number): number => {
    if (row < 0 || row >= rows || column < 0 || column >= columns) return other;
    const h = heights[row * columns + column];
    return Number.isFinite(h) ? h : other;
  };
  // (the way the pretend light comes from: above, from the rider's right and from the front)
  const light = new Vector3(-0.45, 0.75, 0.5).normalize();
  const normal = new Vector3();
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const h = heights[row * columns + column];
      if (!Number.isFinite(h)) continue;
      number[row * columns + column] = places.length / 3;
      places.push(x0 + column * step, h, z0 + row * step);
      const across = (heightAt(row, column + 1, h) - heightAt(row, column - 1, h)) / (2 * step);
      const along = (heightAt(row + 1, column, h) - heightAt(row - 1, column, h)) / (2 * step);
      normal.set(-across, 1, -along).normalize();
      const shade =
        (0.22 + 0.78 * Math.max(0, normal.dot(light))) * (0.8 + (0.2 * (h - lowest)) / span);
      // (a point's colour is stated before the screen's own curve: 0.4 is drawn a middle grey)
      greys.push(0.4 * shade, 0.41 * shade, 0.44 * shade);
    }
  }
  const corners: number[] = [];
  for (let row = 0; row + 1 < rows; row += 1) {
    for (let column = 0; column + 1 < columns; column += 1) {
      const a = number[row * columns + column];
      const b = number[row * columns + column + 1];
      const c = number[(row + 1) * columns + column];
      const d = number[(row + 1) * columns + column + 1];
      const have = [a, b, c, d].filter((each) => each >= 0).length;
      if (have === 4) corners.push(a, c, b, b, c, d);
      else if (have === 3) corners.push(...[a, c, d, b].filter((each) => each >= 0));
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(places, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(greys, 3));
  geometry.setIndex(corners);
  const surface = new Mesh(
    geometry,
    new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }),
  );
  surface.name = 'keep-out top';
  return surface;
}

/** One frame, for watching by numbers. */
interface Row {
  frame: number;
  /** The move playing, how far in it is, seconds, and how much of a bend to the target is on. */
  move: string;
  seconds: number;
  bend: number;
  /** How far each hand and foot is from its spot, metres: left hand, right hand, left foot, right foot. */
  miss: number[];
  /** Where the two wrists and the two ankles are, world. */
  ends: number[][];
  /** The sharpest turn of any joint in this frame, degrees, and which. */
  turn: number;
  turnJoint: string;
  /**
   * How near the body is to the keep-out shape, metres (under 0: inside by that much): the
   * whole body's smallest gap, and each part's in the order of `PARTS` (the trunk with the
   * neck, the head, the left arm, the right arm, the left leg, the right leg). Null with no
   * shape.
   */
  keepGap: number | null;
  gaps: (number | null)[];
  /**
   * What a move gave up this frame to stay out of the shape: how far the back was raised
   * (degrees), the share of the move's trunk turn that was kept (0 to 1), and how far the
   * driven limb was turned clear (degrees). Null with no seated pose.
   */
  raised: number | null;
  kept: number | null;
  limb: number | null;
  /** The plan made ahead for the take: the share of the hips' turn taken back this frame, how many frames the net has acted in, the plan's own numbers. */
  more: {
    back: number | null;
    net: number;
    plan: Record<string, number> | null;
  };
}

/** What the page shows a recorder and a reader of numbers. */
interface Shown {
  engine: Engine;
  bridge: CharacterBridge;
  entry: CharacterBridgeEntry | null;
  bench: Group;
  bars: Group;
  ball: Mesh;
  target: { x: number; y: number; z: number };
  cam: { view: string; eye: Vector3 | null; at: Vector3 | null; fov: number };
  barsDeg: number;
  frame: number;
  ready: boolean;
  /** Whether the riding set's takes have been read on the rider. */
  armed: boolean;
  useTarget: boolean;
  said: {
    frame: number;
    kind: string;
    name: string;
    reason: string;
    limb: number;
    point: number[];
    velocity: number[];
    amount: number;
  }[];
  rows: Row[];
  keep: boolean;
  /** The keep-out shape the seat was given (`?keepOut=`), and whether the rider's own body came with it; null with none. */
  keepOut: {
    kind: 'bench' | 'pink';
    shape: Shape;
    body: boolean;
    limit: boolean;
    field: boolean;
  } | null;
  play(move: string, side?: 'left' | 'right', rate?: number, hands?: 'follow' | 'hold'): string;
}

/**
 * Show a failure on the page.
 *
 * @param cause What went wrong.
 */
function fail(cause: unknown): void {
  document.title = `error: ${String(cause)}`;
  errorElement.textContent =
    cause instanceof Error ? (cause.stack ?? cause.message) : String(cause);
  errorElement.classList.add('visible');
}

/**
 * Boot the engine with the rider on its bench.
 *
 * @returns Nothing; the page runs from here.
 */
async function main(): Promise<void> {
  const state: { bridge?: CharacterBridge; update?: (dt: number) => void } = {};
  // The keep-out shape's files, when a shape was asked: the Pink Menace's own shape, and the
  // rider's own body as balls (without that file the seat makes rounded shapes from the
  // skeleton alone).
  const pinkFile =
    keepKind === 'pink'
      ? await maybe<ShapeFile>('/lessons/machines/pink_menace/keepout.json')
      : null;
  if (keepKind === 'pink' && pinkFile === null)
    throw new Error(
      'keepOut=pink was asked and /lessons/machines/pink_menace/keepout.json could not be had',
    );
  const body =
    keepKind === null ? null : await maybe<SeatedBody>(`/lessons/characters/${heroName}/body.json`);
  const engine: Engine = await createEngine({
    canvas,
    manifest: {
      version: 1,
      assets: [
        {
          id: 'char.rider',
          type: 'character' as const,
          src: `/lessons/characters/${heroName}/character.json`,
          rig: { backend: 'aosrig-splat' as const },
        },
      ],
    },
    renderer: { backend: 'webgpu', antialias: false },
    modules: [
      splat(),
      {
        id: 'seated-page',
        init() {},
        update(dt) {
          state.update?.(dt);
        },
        dispose() {
          state.bridge?.dispose();
        },
      },
    ],
  });
  engine.camera.near = 0.05;
  engine.camera.far = 200;

  // ---- the stage: a light backdrop and a floor
  engine.scene.background = new Color(0xe9ebef);
  if (!plainFloor) {
    const grid = new GridHelper(40, 40, 0x9aa1ae, 0xc3c8d1);
    grid.position.y = 0.001;
    engine.scene.add(grid);
  }
  const floor = new Mesh(
    new PlaneGeometry(80, 80),
    // (a plain floor is the backdrop's own colour: nothing but the rider and the bench is seen)
    new MeshBasicMaterial({ color: plainFloor ? 0xe9ebef : 0xd3d7de }),
  );
  floor.rotation.x = -Math.PI / 2;
  engine.scene.add(floor);

  // ---- the bench: a narrow box he sits astride, a bar where the grips are, two rests
  const bench = new Group();
  bench.name = 'bench';
  engine.scene.add(bench);
  const wood = new MeshBasicMaterial({ color: 0x8b93a3 });
  const dark = new MeshBasicMaterial({ color: 0x555c6b });
  const metal = new MeshBasicMaterial({ color: 0x3c4250 });
  const [, seatY, seatZ] = machine.seat;
  const [gripX, gripY, gripZ] = machine.grip;
  const [restX, restY, restZ] = machine.rest;
  /**
   * A box of the bench.
   *
   * @param size Its width, height and length.
   * @param at Its middle.
   * @param material What it is drawn with.
   * @param parent What it hangs from.
   * @returns The box.
   */
  const box = (
    size: [number, number, number],
    at: [number, number, number],
    material: MeshBasicMaterial,
    parent: Object3D = bench,
  ): Mesh => {
    // (nothing lights this stage: each face is given its own shade, so a box reads as a box)
    const faces = [0.9, 0.9, 1.1, 0.7, 0.78, 0.78].map((shade) => {
      const face = material.clone();
      face.color.multiplyScalar(shade);
      return face;
    });
    const mesh = new Mesh(new BoxGeometry(size[0], size[1], size[2]), faces);
    mesh.position.set(at[0], at[1], at[2]);
    parent.add(mesh);
    return mesh;
  };
  // the seat's top is the seat spot's height; the bench runs from behind the seat to the bars' post
  const benchBack = seatZ - 0.32;
  const benchFront = gripZ + 0.12;
  const longBody = box(
    [0.24, seatY - 0.04, benchFront - benchBack],
    [0, (seatY - 0.04) / 2, (benchFront + benchBack) / 2],
    wood,
  );
  const seatPad = box([0.26, 0.04, 0.5], [0, seatY - 0.02, seatZ], dark);
  // the rests: a plate each, on a strut out from the bench
  for (const side of [1, -1]) {
    box([0.12, 0.03, 0.16], [restX * side, restY - 0.015, restZ], dark);
    box([restX - 0.06, 0.03, 0.04], [((restX + 0.12) / 2) * side, restY - 0.045, restZ], metal);
  }
  // the bars: they turn about a post ahead of the grips
  const POST_AHEAD = 0.2;
  const bars = new Group();
  bars.name = 'bars';
  bars.position.set(0, gripY, gripZ + POST_AHEAD);
  bench.add(bars);
  box(
    [0.05, Math.max(0.05, gripY - seatY + 0.3), 0.05],
    [0, gripY - 0.15, gripZ + POST_AHEAD],
    metal,
  );
  const spot = (parent: Object3D, x: number, y: number, z: number): Object3D => {
    const object = new Object3D();
    object.position.set(x, y, z);
    parent.add(object);
    return object;
  };
  const grips: Object3D[] = [];
  const X = new Vector3(1, 0, 0);
  for (const side of [1, -1]) {
    // A grip's own frame: its left along its bar, toward the machine's left; its up the machine's.
    const along = new Vector3(machine.along[0], machine.along[1] * side, machine.along[2] * side);
    along.normalize();
    const grip = spot(bars, gripX * side, 0, -POST_AHEAD);
    grip.quaternion.setFromUnitVectors(X, along);
    grips.push(grip);
    // the bar under the hand, and an arm from the post to it
    const handle = new Mesh(new CylinderGeometry(0.016, 0.016, 0.2, 12), dark);
    handle.rotation.z = Math.PI / 2;
    grip.add(handle);
    const inner = new Vector3(gripX * side, 0, -POST_AHEAD).addScaledVector(
      new Vector3(machine.along[0] * side, machine.along[1], machine.along[2]).normalize(),
      -0.1,
    );
    const arm = new Mesh(new CylinderGeometry(0.012, 0.012, inner.length(), 10), metal);
    arm.position.copy(inner).multiplyScalar(0.5);
    arm.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), inner.clone().normalize());
    bars.add(arm);
  }
  // ---- what the rider is kept out of, in the bench's own frame (the bars straight)
  // `bench`: the bench as it is drawn (its long body, its seat pad, the two rests with their
  // struts, the bars' post, the two handles and their arms). `pink`: the Pink Menace's own
  // shape, the bench being built to that machine's numbers in the machine's own frame; its top
  // is drawn in place of the bench's long body and seat pad, the rests and the bars stay.
  let shape: Shape | null = null;
  if (keepKind === 'bench') {
    shape = shapeOfMeshes(bench);
    // (the bench's shape as distances: made once from this page's own two maps with
    // `packages/animation/tools/keepout_field.py` and kept beside the lessons' machines; taken
    // only while it still states the maps made here)
    const made = await maybe<ShapeFile>(`/lessons/machines/bench_${machineAsked}/keepout.json`);
    if (made !== null && sameMaps(made, shape)) shape.field = fieldOfFile(made);
    else if (made !== null)
      console.warn("seated: the bench's distances are of another bench: left out");
  } else if (pinkFile !== null) {
    shape = shapeOfFile(pinkFile);
    longBody.visible = false;
    seatPad.visible = false;
    bench.add(surfaceOf(shape.map));
  }
  const seat: CharacterSeat = {
    seat: spot(bench, machine.seat[0], seatY, seatZ),
    hands: [grips[0], grips[1]],
    feet: [spot(bench, restX, restY, restZ), spot(bench, -restX, restY, restZ)],
    floor: bench,
    // (with no shape asked the seat is the seat of before)
    ...(shape !== null
      ? {
          keepOut: {
            frame: bench,
            map: shape.map,
            sides: shape.sides,
            // (the same shape as distances: the pose is the same with them and without)
            ...(fieldOn && shape.field ? { field: shape.field } : {}),
            body,
            clearance: 0.008,
            // (left out, the seat lays a move on as it is: only `limit=1` asks for the limit)
            ...(limitOn ? { laid: true } : {}),
            // (`limbs=0`: the limit without the part that has a driven hand or foot give way)
            ...(limitOn && query.get('limbs') === '0' ? { laidLimbs: false } : {}),
          },
        }
      : {}),
  };

  // ---- the target: a ball that can be moved
  const ball = new Mesh(
    new SphereGeometry(0.06, 20, 14),
    // (dark blue: seen against the stage and against any rider)
    new MeshBasicMaterial({ color: 0x1b3fd6 }),
  );
  ball.position.set(-0.95, 0.75, 0.1);
  ball.visible = marks;
  engine.scene.add(ball);
  const target = { x: ball.position.x, y: ball.position.y, z: ball.position.z };

  // ---- the bridge: the one option that brings the moves from the seat is the set's address
  const bridge = createCharacterBridge({
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    shadows: false,
    motion: setAsked === 'none' ? {} : { riding: setAsked },
    warn: (message) => {
      console.warn(message);
    },
  });
  state.bridge = bridge;

  const ENTITY = 1;
  const place = new Group();
  place.name = 'rider';
  engine.scene.add(place);
  const shown: Shown = {
    engine,
    bridge,
    entry: null,
    bench,
    bars,
    ball,
    target,
    cam: { view: query.get('view') ?? 'three-quarter', eye: null, at: null, fov: 30 },
    barsDeg: Number(query.get('bars') ?? 0),
    frame: 0,
    ready: false,
    armed: false,
    useTarget: false,
    said: [],
    rows: [],
    keep: false,
    keepOut:
      shape !== null && keepKind !== null
        ? {
            kind: keepKind,
            shape,
            body: body !== null,
            limit: limitOn,
            field: fieldOn && (shape.field ?? null) !== null,
          }
        : null,
    play(move, side, rate, hands) {
      const answer = bridge.seatedMove?.(ENTITY, move, {
        ...(side !== undefined ? { side } : {}),
        ...(rate !== undefined ? { rate } : {}),
        ...(hands !== undefined ? { hands } : {}),
        target: shown.useTarget ? target : null,
      });
      if (answer === undefined) return 'this page was opened with no riding set';
      return answer.ok ? '' : answer.words;
    },
  };
  (window as unknown as { __SEATED__: Shown }).__SEATED__ = shown;

  bridge.spawn({
    entity: ENTITY,
    bundle: engine.assets.resolve('char.rider'),
    parent: place,
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    onAttached() {
      shown.entry = bridge.entryOf(ENTITY);
      bridge.seat(ENTITY, seat);
      shown.ready = true;
      if (!engine.running) engine.start();
    },
  });

  // ---- the buttons: each move of the set on each side it has, made when the set has come
  let buttons: { move: string; side: 'left' | 'right'; hands?: 'follow' | 'hold' }[] = [];
  let words = '';
  const play = (k: number): void => {
    const button = buttons[k];
    if ((button as (typeof buttons)[number] | undefined) === undefined) return;
    // (a move the set holds twice for a side, with both hands on the bars and with a hand
    // let go, has a button for each: the hands its take states pick the take)
    words = shown.play(button.move, button.side, undefined, button.hands);
  };
  const makeButtons = (): void => {
    const moves = bridge.entryOf(ENTITY)?.seatedMoves?.moves ?? [];
    // (the side a move is asked by is the side it goes to, when its take says one; else its limb's)
    buttons = moves.map((each) => ({
      move: each.move,
      side:
        each.toward === 'left' || each.toward === 'right'
          ? each.toward
          : each.limb.startsWith('left')
            ? ('left' as const)
            : ('right' as const),
      ...(each.hands === 'follow' || each.hands === 'hold' ? { hands: each.hands } : {}),
    }));
    controls.replaceChildren();
    const label = document.createElement('label');
    label.textContent = 'Stand-in moves';
    controls.append(label);
    const row = document.createElement('div');
    row.className = 'row';
    for (const [k, button] of buttons.entries()) {
      const element = document.createElement('button');
      element.textContent = `${String(k + 1)}  ${button.move}, ${button.side}${button.hands === 'follow' ? ', a hand let go' : ''}`;
      element.addEventListener('click', () => {
        play(k);
      });
      row.append(element);
    }
    controls.append(row);
    const more = document.createElement('label');
    more.textContent =
      'T: aim at the ball. Arrows, PageUp, PageDown: move it. [ ]: turn the bars. V: view. X: stop';
    controls.append(more);
  };
  window.addEventListener('keydown', (event) => {
    const digit = Number(event.key);
    if (Number.isInteger(digit) && digit >= 1) play(digit - 1);
    else if (event.key === 't' || event.key === 'T') shown.useTarget = !shown.useTarget;
    else if (event.key === 'x' || event.key === 'X') bridge.stopSeatedMove?.(ENTITY);
    else if (event.key === 'v' || event.key === 'V')
      shown.cam.view = VIEW_NAMES[(VIEW_NAMES.indexOf(shown.cam.view) + 1) % VIEW_NAMES.length];
    else if (event.key === '[') shown.barsDeg = Math.min(35, shown.barsDeg + 5);
    else if (event.key === ']') shown.barsDeg = Math.max(-35, shown.barsDeg - 5);
    else if (event.key === 'ArrowLeft') ball.position.x += 0.05;
    else if (event.key === 'ArrowRight') ball.position.x -= 0.05;
    else if (event.key === 'ArrowUp') ball.position.z += 0.05;
    else if (event.key === 'ArrowDown') ball.position.z -= 0.05;
    else if (event.key === 'PageUp') ball.position.y += 0.05;
    else if (event.key === 'PageDown') ball.position.y -= 0.05;
    else return;
    event.preventDefault();
  });

  // ---- every frame
  const ENDS = ['LeftHand', 'RightHand', 'LeftFoot', 'RightFoot'];
  const LIMB_NAMES = ['left hand', 'right hand', 'left foot', 'right foot'];
  let watched: Object3D[] = [];
  let last: Quaternion[] = [];
  /** A number for a row: itself, or null when it is none (no shape: not a number). */
  const whole = (value: number | undefined): number | null =>
    value !== undefined && Number.isFinite(value) ? value : null;
  /** An angle for a row, degrees: from radians, or null when there is none. */
  const degrees = (value: number | undefined): number | null =>
    value !== undefined && Number.isFinite(value) ? (value * 180) / Math.PI : null;
  const at = new Vector3();
  // The rider's head is about 0.85 m over the seat, its chest 0.4 m: the camera looks at the
  // middle of the rider and the bench from chest height.
  const tall = seatY + 0.85;
  const middle = new Vector3(0, tall / 2, seatZ + 0.12);
  const eyeY = seatY + 0.4;
  const away = 3.8 * (tall / 1.65);
  state.update = (dt: number): void => {
    shown.frame += 1;
    // the bars as asked, the ball where it was put (the target is the same object all along)
    bars.rotation.y = (shown.barsDeg * Math.PI) / 180;
    target.x = ball.position.x;
    target.y = ball.position.y;
    target.z = ball.position.z;
    ball.visible = marks && shown.useTarget;
    bridge.update(dt);

    const entry = bridge.entryOf(ENTITY);
    const moves = entry?.seatedMoves ?? null;
    if (!shown.armed && moves !== null) {
      shown.armed = true;
      makeButtons();
    }
    for (const end of bridge.clipEnds) {
      const motion = end.motion;
      if (motion === undefined || motion.kind === 'ready') continue;
      shown.said.push({
        frame: shown.frame,
        kind: motion.kind,
        name: motion.name,
        reason: motion.reason,
        limb: motion.limb,
        point: [...motion.point],
        velocity: [...motion.velocity],
        amount: motion.amount,
      });
    }
    bridge.clipEnds.length = 0;

    // ---- a row for watching by numbers
    if (shown.ready && watched.length === 0) {
      place.traverse((node) => {
        if ((node as { isBone?: boolean }).isBone === true) watched.push(node);
      });
      if (watched.length === 0) watched = [place];
      last = watched.map((bone) => bone.quaternion.clone());
    }
    if (shown.keep && shown.ready) {
      let turn = 0;
      let turnJoint = '';
      for (const [k, bone] of watched.entries()) {
        const angle = (bone.quaternion.angleTo(last[k]) * 180) / Math.PI;
        if (angle > turn) {
          turn = angle;
          turnJoint = bone.name;
        }
        last[k].copy(bone.quaternion);
      }
      shown.rows.push({
        frame: shown.frame,
        move: moves?.move ?? '',
        seconds: moves?.seconds ?? 0,
        bend: moves?.bend ?? 0,
        miss: Array.from(entry?.seated?.miss ?? []),
        ends: ENDS.map((name) => {
          const sample = bridge.jointOf(ENTITY, name);
          return sample ? [sample.position.x, sample.position.y, sample.position.z] : [];
        }),
        turn,
        turnJoint,
        keepGap: whole(entry?.seated?.keepGap),
        gaps: PARTS.map((part) => whole(entry?.seated?.gapOf(part))),
        raised: degrees(entry?.seated?.laidRaised),
        kept: whole(entry?.seated?.laidKept),
        limb: degrees(entry?.seated?.laidLimb),
        // (the plan made ahead for the take: what it takes back and raises, the net's count)
        more: {
          back: whole(entry?.seated?.laidBack),
          net: entry?.seated?.laidNet ?? 0,
          plan: entry?.seated?.laidPlan ? { ...entry.seated.laidPlan } : null,
        },
      });
    }

    // ---- the camera
    const view = VIEWS[shown.cam.view] ?? VIEWS['three-quarter'];
    if (shown.cam.eye !== null && shown.cam.at !== null) {
      engine.camera.position.copy(shown.cam.eye);
      at.copy(shown.cam.at);
    } else {
      engine.camera.position.set(middle.x + view[0] * away, eyeY, middle.z + view[1] * away);
      at.copy(middle);
    }
    engine.camera.lookAt(at);
    engine.camera.fov = shown.cam.fov;
    engine.camera.updateProjectionMatrix();

    if (!hud) return;
    const lines: string[] = [];
    lines.push(
      `<b>${heroName}</b>  ${moves?.playing ? `${moves.move}, ${moves.seconds.toFixed(2)} s` : 'riding'}`,
    );
    if (setAsked === 'none') lines.push('No riding set: the riding pose alone');
    else if (!shown.armed) lines.push('The riding set is coming');
    else lines.push(shown.useTarget ? 'Aimed at the ball' : 'Not aimed');
    const miss = entry?.seated?.miss;
    if (miss)
      lines.push(
        LIMB_NAMES.map((name, k) => `${name} ${(miss[k] * 1000).toFixed(0)} mm`).join('   '),
      );
    for (const each of shown.said.slice(-4))
      lines.push(
        `${each.kind} ${each.name}${each.limb >= 0 ? `, ${LIMB_NAMES[each.limb]}` : ''}${each.reason ? `: ${each.reason}` : ''}`,
      );
    if (words) lines.push(words);
    statsElement.innerHTML = lines.join('\n');
    subtitle.textContent = shown.ready
      ? 'the moves are stand-ins: they show that the layer works'
      : 'loading the rider';
  };
}

main().catch(fail);
