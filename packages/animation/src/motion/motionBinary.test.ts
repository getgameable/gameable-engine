import { Bone, Object3D } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  decodeMotionSet,
  encodeMotionSet,
  isMotionBinary,
  MOTION_BINARY_MAGIC,
  parseMotionBytes,
  readMotionBinaryHeader,
} from './motionBinary';
import {
  buildMotionTable,
  MOTION_FEATURES,
  parseMotionSet,
  searchMotion,
  type MotionRigNames,
  type MotionSetSource,
  type MotionTakeSource,
} from './motionData';

const FPS = 30;
const JOINTS = [
  'Hips',
  'LeftLeg',
  'LeftShin',
  'LeftFoot',
  'RightLeg',
  'RightShin',
  'RightFoot',
  'LeftHandIndex1',
  'HeadEnd',
];
const NAMES: MotionRigNames = {
  hips: 'Hips',
  legs: [
    { thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' },
    { thigh: 'RightLeg', shin: 'RightShin', foot: 'RightFoot', toe: 'RightToeBase' },
  ],
};

/**
 * A pelvis on two legs, standing.
 *
 * @returns The rig's root.
 */
function rig(): Object3D {
  const root = new Object3D();
  const make = (name: string, parent: Object3D, x: number, y: number, z: number): Bone => {
    const b = new Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const hips = make('Hips', root, 0, 0.8, 0);
  for (const [side, x] of [
    ['Left', 0.1],
    ['Right', -0.1],
  ] as const) {
    const thigh = make(`${side}Leg`, hips, x, 0, 0);
    const shin = make(`${side}Shin`, thigh, 0, -0.42, 0);
    const foot = make(`${side}Foot`, shin, 0, -0.42, 0);
    make(`${side}ToeBase`, foot, 0, -0.04, 0.12);
  }
  return root;
}

/**
 * A turn about the x axis, as a rotation.
 *
 * @param angle Radians.
 * @returns x y z w.
 */
const aboutX = (angle: number): number[] => [Math.sin(angle / 2), 0, 0, Math.cos(angle / 2)];

/**
 * A small synthetic take: stand a second, walk, stand a second; the legs swing, a finger
 * curls, the top of the head never moves.
 *
 * @param name The take's name.
 * @param speed Its steady speed, metres a second.
 * @param extra More of what a text file says about a take.
 * @returns The take.
 */
function take(
  name: string,
  speed: number,
  extra: Partial<MotionTakeSource> & Record<string, unknown> = {},
): MotionTakeSource {
  const frames = 5 * FPS;
  const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const root: number[] = [];
  const left: number[] = [];
  const right: number[] = [];
  let z = 0;
  let phase = 0;
  for (let f = 0; f < frames; f++) {
    const t = f / FPS;
    const v = speed * Math.min(1, Math.max(0, t - 1), Math.max(0, 4 - t));
    z += v / FPS;
    phase += (v / FPS) * 2 * Math.PI;
    root.push(0.01 * Math.sin(phase), 0.8 + 0.02 * Math.cos(2 * phase), z);
    // (a rotation the long way round now and then: the same turn, the other sign)
    const flip = f % 7 === 3 ? -1 : 1;
    bones.Hips.push(
      0,
      flip * Math.sin(0.05 * Math.sin(phase)),
      0,
      flip * Math.cos(0.05 * Math.sin(phase)),
    );
    const swing = 0.5 * Math.sin(phase) * Math.min(1, v);
    bones.LeftLeg.push(...aboutX(swing));
    bones.LeftShin.push(...aboutX(0.3 * Math.max(0, -swing)));
    bones.LeftFoot.push(...aboutX(-0.1 * swing));
    bones.RightLeg.push(...aboutX(-swing));
    bones.RightShin.push(...aboutX(0.3 * Math.max(0, swing)));
    bones.RightFoot.push(...aboutX(0.1 * swing));
    bones.LeftHandIndex1.push(...aboutX(0.4 + 0.3 * Math.sin(t)));
    bones.HeadEnd.push(0, 0, 0, 1);
    left.push(swing <= 0 ? 1 : f % 2 === 0 ? 0.25 : 0);
    right.push(swing >= 0 ? 1 : 0);
  }
  return { name, fps: FPS, frames, bones, root, contacts: { left, right }, ...extra };
}

const set = (): MotionSetSource & Record<string, unknown> => ({
  format: 'soma-motion',
  version: 1,
  name: 'fixture',
  kind: 'third-person',
  modules: ['walk', 'run'],
  idle: { clip: 'idle', ranges: [{ take: 'walk_ahead', from: 0, to: 29, of: 'stand' }] },
  takes: [
    take('run_ahead', 3.5, { module: 'run', tags: ['run', 'stop'], ranges: { stand: [0, 30] } }),
    take('walk_ahead', 1.3, { module: 'walk', retime: 1.5, mirror: true }),
    take('wave', 0, {
      module: 'actions',
      heading: Array.from({ length: 5 * FPS }, (_, f) => f * 0.25 - 3),
      pivot: {
        left: Array.from({ length: 5 * FPS }, (_, f) => (f % 9 === 0 ? 1 : 0)),
        right: new Array<number>(5 * FPS).fill(0),
      },
      object: { kind: 'a seat', size: [0.5, 0.45] },
    }),
  ],
});

/**
 * The angle between two rotations, degrees.
 *
 * @param a x y z w.
 * @param i Offset into `a`.
 * @param b x y z w.
 * @param j Offset into `b`.
 * @returns Degrees.
 */
function degreesApart(a: ArrayLike<number>, i: number, b: ArrayLike<number>, j: number): number {
  // The turn between them is a * conj(b); its vector part's length is the sine of half the
  // angle (an arc cosine of a dot product next to 1 cannot tell a hundredth of a degree).
  const x = a[i + 3] * -b[j] + a[i] * b[j + 3] + a[i + 1] * -b[j + 2] - a[i + 2] * -b[j + 1];
  const y = a[i + 3] * -b[j + 1] - a[i] * -b[j + 2] + a[i + 1] * b[j + 3] + a[i + 2] * -b[j];
  const z = a[i + 3] * -b[j + 2] + a[i] * -b[j + 1] - a[i + 1] * -b[j] + a[i + 2] * b[j + 3];
  return (2 * Math.asin(Math.min(1, Math.hypot(x, y, z))) * 180) / Math.PI;
}

describe('encodeMotionSet / decodeMotionSet', () => {
  const source = set();
  const bytes = encodeMotionSet(source);

  it('writes a file a reader can tell from text, far smaller than the text', () => {
    expect(isMotionBinary(bytes)).toBe(true);
    expect(new DataView(bytes.buffer).getUint32(0, true)).toBe(MOTION_BINARY_MAGIC);
    expect(isMotionBinary(new TextEncoder().encode(JSON.stringify(source)))).toBe(false);
    expect(bytes.length).toBeLessThan(JSON.stringify(source).length / 4);
    expect(bytes.length % 2).toBe(0);
  });

  it('gives back every take in the text order, every rotation within a hundredth of a degree', () => {
    const back = decodeMotionSet(bytes);
    expect(back.format).toBe('soma-motion');
    expect(back.takes.map((t) => t.name)).toEqual(['run_ahead', 'walk_ahead', 'wave']);
    let worst = 0;
    let worstFinger = 0;
    let worstRoot = 0;
    let worstContact = 0;
    for (const [k, original] of source.takes.entries()) {
      const read = back.takes[k];
      expect(read.frames).toBe(original.frames);
      expect(read.fps).toBe(FPS);
      for (const joint of JOINTS) {
        expect(read.bones[joint].length).toBe(original.frames * 4);
        for (let f = 0; f < original.frames; f++) {
          const off = degreesApart(read.bones[joint], f * 4, original.bones[joint], f * 4);
          if (joint === 'LeftHandIndex1') worstFinger = Math.max(worstFinger, off);
          else worst = Math.max(worst, off);
        }
      }
      for (let i = 0; i < original.frames * 3; i++)
        worstRoot = Math.max(worstRoot, Math.abs(read.root[i] - original.root[i]));
      for (let f = 0; f < original.frames; f++) {
        worstContact = Math.max(
          worstContact,
          Math.abs((read.contacts?.left[f] ?? -1) - (original.contacts?.left[f] ?? -2)),
          Math.abs((read.contacts?.right[f] ?? -1) - (original.contacts?.right[f] ?? -2)),
        );
      }
    }
    expect(worst).toBeLessThan(0.01);
    expect(worstFinger).toBeLessThan(0.2);
    expect(worstRoot).toBeLessThan(0.0001);
    expect(worstContact).toBeLessThan(0.003);
  });

  it('never flips a track from one side of the sphere to the other between frames', () => {
    const hips = decodeMotionSet(bytes).takes[0].bones.Hips;
    for (let f = 1; f < 5 * FPS; f++) {
      const o = f * 4;
      const dot =
        hips[o] * hips[o - 4] +
        hips[o + 1] * hips[o - 3] +
        hips[o + 2] * hips[o - 2] +
        hips[o + 3] * hips[o - 1];
      expect(dot).toBeGreaterThan(0);
    }
  });

  it('keeps every word the text says about the set and its takes', () => {
    const back = decodeMotionSet(bytes) as MotionSetSource & Record<string, unknown>;
    expect(back.name).toBe('fixture');
    expect(back.kind).toBe('third-person');
    expect(back.modules).toEqual(['walk', 'run']);
    expect(back.idle).toEqual(source.idle);
    const walk = back.takes[1] as MotionTakeSource & Record<string, unknown>;
    expect(walk.module).toBe('walk');
    expect(walk.retime).toBe(1.5);
    expect(walk.mirror).toBe(true);
    expect(back.takes[0].tags).toEqual(['run', 'stop']);
    expect((back.takes[0] as unknown as Record<string, unknown>).ranges).toEqual({
      stand: [0, 30],
    });
  });

  it('carries any other per-frame track a take has, back where the text has it', () => {
    const wave = decodeMotionSet(bytes).takes[2] as unknown as {
      heading: Float32Array;
      pivot: { left: Uint8Array; right: Uint8Array };
      object: unknown;
    };
    expect(wave.heading).toBeInstanceOf(Float32Array);
    expect(wave.heading.length).toBe(5 * FPS);
    expect(wave.heading[10]).toBeCloseTo(-0.5, 6);
    expect(wave.pivot.left).toBeInstanceOf(Uint8Array);
    expect(Array.from(wave.pivot.left.subarray(0, 10))).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(wave.pivot.right.every((v) => v === 0)).toBe(true);
    // what is not one number per frame stays words in the header
    expect(wave.object).toEqual({ kind: 'a seat', size: [0.5, 0.45] });
    const header = readMotionBinaryHeader(bytes)!.header;
    const stated = header.takes.find((t) => t.name === 'wave')!;
    expect(stated.tracks).toEqual([
      { path: ['heading'], kind: 'f32' },
      { path: ['pivot', 'left'], kind: 'u8' },
      { path: ['pivot', 'right'], kind: 'u8' },
    ]);
    expect(stated.rest.heading).toBeUndefined();
    expect(stated.rest.pivot).toBeUndefined();
  });

  it('stores a joint that never moves once, and the fingers coarsely', () => {
    const index = readMotionBinaryHeader(bytes);
    expect(index).not.toBeNull();
    const header = index!.header;
    const headEnd = JOINTS.indexOf('HeadEnd');
    for (const each of header.takes) expect(each.still.map((s) => s[0])).toContain(headEnd);
    expect(header.bits[JOINTS.indexOf('Hips')]).toBe(15);
    expect(header.bits[JOINTS.indexOf('LeftHandIndex1')]).toBe(10);
    // the take that stands still stores no leg at all
    const wave = header.takes.find((t) => t.name === 'wave');
    expect(wave?.still.length).toBeGreaterThanOrEqual(7);
    expect(index!.fileBytes).toBe(bytes.length);
  });

  it('writes the walk before the run, so the first bytes of the file already play', () => {
    const index = readMotionBinaryHeader(bytes)!;
    expect(index.header.takes.map((t) => t.name)).toEqual(['walk_ahead', 'run_ahead', 'wave']);
    // nothing but the header: no take yet
    expect(decodeMotionSet(bytes, { available: index.bodyStart }).takes).toEqual([]);
    // the walk's block whole: the walk alone
    const first = decodeMotionSet(bytes.subarray(0, index.ends[0]));
    expect(first.takes.map((t) => t.name)).toEqual(['walk_ahead']);
    expect(decodeMotionSet(bytes, { available: index.ends[1] - 1 }).takes.length).toBe(1);
    expect(decodeMotionSet(bytes, { available: index.ends[1] }).takes.length).toBe(2);
    // by module
    expect(decodeMotionSet(bytes, { modules: ['run'] }).takes.map((t) => t.name)).toEqual([
      'run_ahead',
    ]);
    // the header itself still arriving
    expect(readMotionBinaryHeader(bytes.subarray(0, 12))).toBeNull();
    expect(readMotionBinaryHeader(bytes.subarray(0, 40))).toBeNull();
    expect(() => decodeMotionSet(bytes.subarray(0, 40))).toThrow(/not all arrived/);
  });

  it('refuses what is not a binary set, another version, and a take that does not fit', () => {
    expect(() => decodeMotionSet(new TextEncoder().encode('{"format":"soma-motion"}'))).toThrow(
      /not a binary motion set/,
    );
    const other = bytes.slice();
    new DataView(other.buffer).setUint16(4, 2, true);
    expect(() => readMotionBinaryHeader(other)).toThrow(/version 2/);
    const short = bytes.slice();
    new DataView(short.buffer).setUint32(12, 10, true);
    expect(() => readMotionBinaryHeader(short)).toThrow(/does not fit/);
    expect(() => encodeMotionSet({ format: 'soma-motion', version: 1, takes: [] })).toThrow(
      /no takes/,
    );
    const bad = set();
    bad.takes[0] = { ...bad.takes[0], root: [0, 0, 0] };
    expect(() => encodeMotionSet(bad)).toThrow(/root track/);
  });
});

describe('parseMotionBytes', () => {
  const source = set();
  const text = new TextEncoder().encode(JSON.stringify(source));
  const binary = encodeMotionSet(source);

  it('reads a set from either form, and says which', () => {
    const a = parseMotionBytes(text, parseMotionSet);
    const b = parseMotionBytes(binary, parseMotionSet);
    expect(a.binary).toBe(false);
    expect(b.binary).toBe(true);
    expect(b.data.name).toBe('fixture');
    expect(b.data.takes.map((t) => t.name)).toEqual(a.data.takes.map((t) => t.name));
    expect(b.data.frames).toBe(a.data.frames);
    expect(b.data.takes[1].retime).toBe(1.5);
    expect(b.data.takes[1].module).toBe('walk');
    expect((b.source as unknown as Record<string, unknown>).idle).toEqual(source.idle);
    expect(() => parseMotionBytes(new TextEncoder().encode('nonsense'), parseMotionSet)).toThrow();
  });

  it('gives a table that matches the text one: the same frames found, the same speeds', () => {
    const root = rig();
    const fromText = buildMotionTable(parseMotionBytes(text, parseMotionSet).data, root, NAMES);
    const fromBinary = buildMotionTable(parseMotionBytes(binary, parseMotionSet).data, root, NAMES);
    expect(fromBinary.matchableCount).toBe(fromText.matchableCount);
    let worstSpeed = 0;
    for (let f = 0; f < fromText.data.frames; f++)
      worstSpeed = Math.max(worstSpeed, Math.abs(fromBinary.rootSpeed[f] - fromText.rootSpeed[f]));
    // a tenth of a millimetre a frame is 3 mm a second
    expect(worstSpeed).toBeLessThan(0.01);
    expect(Array.from(fromBinary.contacts)).toEqual(Array.from(fromText.contacts));
    // every tenth frame of the text table, asked of the binary one, finds itself
    const query = new Float32Array(MOTION_FEATURES);
    const scaled = new Float32Array(MOTION_FEATURES);
    const match = { frame: -1, cost: 0 };
    let asked = 0;
    let found = 0;
    for (let f = 0; f < fromText.data.frames; f += 10) {
      if (fromText.matchable[f] === 0) continue;
      for (let i = 0; i < MOTION_FEATURES; i++)
        query[i] =
          fromText.scale[i] === 0
            ? fromText.mean[i]
            : fromText.features[f * MOTION_FEATURES + i] / fromText.scale[i] + fromText.mean[i];
      searchMotion(fromBinary, query, scaled, match);
      asked += 1;
      // (standing frames are all alike: any of them is a right answer)
      if (match.frame === f || fromText.rootSpeed[f] < 0.05) found += 1;
      expect(match.cost).toBeLessThan(0.01);
    }
    expect(asked).toBeGreaterThan(20);
    expect(found).toBe(asked);
  });

  it('reads the first module alone from the first bytes of a binary set', () => {
    const index = readMotionBinaryHeader(binary)!;
    const walk = parseMotionBytes(binary, parseMotionSet, { available: index.ends[0] });
    expect(walk.data.takes.map((t) => t.name)).toEqual(['walk_ahead']);
    expect(walk.data.name).toBe('fixture');
  });
});

describe('searchMotion, through the tree of boxes over the table', () => {
  it('finds the frame a look at every frame finds, whatever is asked and however it is filtered', () => {
    const table = buildMotionTable(parseMotionSet(set()), rig(), NAMES);
    const N = MOTION_FEATURES;
    expect(table.tree.order.length).toBe(table.matchableCount);
    expect(table.tree.nodes).toBeGreaterThan(table.matchableCount / 16);
    const query = new Float32Array(N);
    const scaled = new Float32Array(N);
    const match = { frame: -1, cost: 0 };
    let seed = 7;
    const random = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    let swapped = 0;
    for (let round = 0; round < 300; round++) {
      // a frame of the table, nudged; now and then something far from every frame
      const f = Math.floor(random() * table.data.frames);
      const wild = round % 10 === 0 ? 3 : 0.3;
      for (let i = 0; i < N; i++)
        query[i] =
          (table.scale[i] > 0 ? table.features[f * N + i] / table.scale[i] : 0) +
          table.mean[i] +
          (random() - 0.5) * wild;
      const slowerThan = round % 3 === 0 ? 0.6 : Infinity;
      const serves = round % 4 === 1 ? 2 : round % 4 === 2 ? 1 : 0;
      const steady = round % 5 === 0 ? 2 : 0;
      searchMotion(table, query, scaled, match, slowerThan, serves, steady);
      // the same, looking at every frame
      let best = Infinity;
      let bestFrame = -1;
      for (let g = 0; g < table.data.frames; g++) {
        if (table.matchable[g] === 0 || table.rootSpeed[g] >= slowerThan) continue;
        if (serves !== 0 && (table.gaits.serves[g] & serves) === 0) continue;
        let cost = steady * table.gaits.unsteady[g] + table.penalty[g];
        for (let i = 0; i < N; i++) {
          const d = table.features[g * N + i] - scaled[i];
          cost += d * d;
        }
        if (cost < best) {
          best = cost;
          bestFrame = g;
        }
      }
      // (the tree measures on turned axes: the same distances to the last digit a 32-bit
      // number holds, so two frames that cost the same to six digits may swap)
      if (bestFrame < 0) expect(match.frame).toBe(-1);
      else {
        expect(match.frame).toBeGreaterThanOrEqual(0);
        expect(Math.abs(match.cost - best)).toBeLessThan(1e-5 * Math.max(1, best));
        if (match.frame !== bestFrame) {
          let cost = steady * table.gaits.unsteady[match.frame] + table.penalty[match.frame];
          for (let i = 0; i < N; i++) {
            const d = table.features[match.frame * N + i] - scaled[i];
            cost += d * d;
          }
          expect(Math.abs(cost - best)).toBeLessThan(1e-5 * Math.max(1, best));
          swapped += 1;
        }
      }
    }
    // standing frames are all alike: a swap among them is expected, never among the rest
    expect(swapped).toBeLessThan(150);
  });
});

describe("a host spreads its characters' searches over its frames", () => {
  it('puts off a search that is merely due when told to, and never one that cannot wait', async () => {
    const { createMotionLayer } = await import('./motionLayer');
    // A take that really walks (each foot planted and still for six tenths of its stride),
    // so the layer has a walk to play.
    const legs = ['Hips', 'LeftLeg', 'LeftShin', 'LeftFoot', 'RightLeg', 'RightShin', 'RightFoot'];
    const bones: Record<string, number[]> = Object.fromEntries(legs.map((j) => [j, []]));
    const root: number[] = [];
    const angles = (y: number, z: number): [number, number, number] => {
      const ty = y - 0.8;
      const d = Math.min(Math.hypot(ty, z), 0.84 * 0.9999);
      const atHip = Math.acos((d * d) / (2 * 0.42 * d));
      const knee = Math.PI - Math.acos((2 * 0.42 * 0.42 - d * d) / (2 * 0.42 * 0.42));
      const thigh = Math.atan2(-z, -ty) - atHip;
      return [thigh, knee, -(thigh + knee)];
    };
    let travelled = 0;
    let phase = 0;
    for (let f = 0; f < 9 * FPS; f++) {
      const t = f / FPS;
      const speed = 1.2 * Math.min(1, Math.max(0, t - 1), Math.max(0, 7 - t));
      travelled += speed / FPS;
      phase = (phase + speed / FPS / 1.2) % 1;
      root.push(0, 0.8, travelled);
      bones.Hips.push(0, 0, 0, 1);
      for (const [k, side] of (['Left', 'Right'] as const).entries()) {
        const p = (phase + k * 0.5) % 1;
        const amount = Math.min(1, speed / 1.2);
        const reach = 0.36 * amount;
        const turns =
          p < 0.6
            ? angles(0.06, reach - (2 * reach * p) / 0.6)
            : angles(
                0.06 + 0.12 * amount * Math.sin((Math.PI * (p - 0.6)) / 0.4),
                -reach + (2 * reach * (p - 0.6)) / 0.4,
              );
        for (const [i, joint] of [`${side}Leg`, `${side}Shin`, `${side}Foot`].entries())
          bones[joint].push(Math.sin(turns[i] / 2), 0, 0, Math.cos(turns[i] / 2));
      }
    }
    const walking = {
      format: 'soma-motion',
      version: 1,
      takes: [{ name: 'walk', module: 'walk', fps: FPS, frames: 9 * FPS, bones, root }],
    };
    const table = buildMotionTable(parseMotionSet(walking), rig(), NAMES);
    expect(table.gaits.bands.length).toBeGreaterThan(0);
    const run = (answer: boolean | null): { searches: number; asked: number; musts: number } => {
      let asked = 0;
      let musts = 0;
      const layer = createMotionLayer({
        root: rig(),
        table,
        standing: 'own',
        ...(answer === null
          ? {}
          : {
              mayLook: (must: boolean) => {
                asked += 1;
                if (must) musts += 1;
                return answer;
              },
            }),
      });
      layer.on = true;
      let z = 0;
      for (let i = 0; i < 240; i++) {
        layer.update({ dt: 1 / 60, x: 0, z, yaw: 0, vx: 0, vz: 1.3 });
        z += layer.velocity[1] / 60;
      }
      return { searches: layer.debug.searches, asked, musts };
    };
    const free = run(null);
    const allowed = run(true);
    const refused = run(false);
    // told yes every time: exactly as with nobody to ask
    expect(allowed.searches).toBe(free.searches);
    expect(allowed.asked).toBeGreaterThanOrEqual(allowed.searches);
    // told no every time: only the searches that cannot wait are made, and those always
    expect(refused.searches).toBe(refused.musts);
    expect(refused.searches).toBeGreaterThan(0);
    expect(refused.searches).toBeLessThan(free.searches);
  });
});

describe("a set's fallback takes", () => {
  it('answer only when no other take does about as well', () => {
    // The same take twice, one of them marked a fallback: a question taken from the
    // fallback's own frames is answered by its twin.
    const twin = take('walk_main', 1.3, { module: 'walk' });
    const source = {
      format: 'soma-motion',
      version: 1,
      takes: [{ ...twin, name: 'walk_fallback', fallback: true }, twin],
    };
    const table = buildMotionTable(parseMotionSet(source), rig(), NAMES);
    expect(table.data.takes.map((t) => t.fallback)).toEqual([true, false]);
    const N = MOTION_FEATURES;
    const query = new Float32Array(N);
    const scaled = new Float32Array(N);
    const match = { frame: -1, cost: 0 };
    const main = table.data.takes[1];
    let asked = 0;
    for (let f = table.data.takes[0].first; f <= table.data.takes[0].last; f += 7) {
      if (table.matchable[f] === 0) continue;
      for (let i = 0; i < N; i++)
        query[i] =
          (table.scale[i] > 0 ? table.features[f * N + i] / table.scale[i] : 0) + table.mean[i];
      searchMotion(table, query, scaled, match);
      asked += 1;
      expect(match.frame).toBeGreaterThanOrEqual(main.first);
      expect(match.frame).toBeLessThanOrEqual(main.last);
    }
    expect(asked).toBeGreaterThan(10);
    // alone in a set, a fallback still answers
    const alone = buildMotionTable(
      parseMotionSet({ ...source, takes: [source.takes[0]] }),
      rig(),
      NAMES,
    );
    searchMotion(alone, query, scaled, match);
    expect(match.frame).toBeGreaterThanOrEqual(0);
  });
});
