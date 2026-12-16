/**
 * How a table is asked for with the builder's own words (`MotionTableOptions`: how a walk
 * is stood on the floor): in place and through the sets' thread, and that a table asked
 * for with no word is the table it always was, asked for with the message it always was.
 *
 * The walk here is made, not performed: the legs swing straight under a pelvis that goes
 * ahead, both feet stated down with the toes turned up, so the heel's tip is her lowest
 * sole point and a stand by the sole differs from a stand by the middle of the joints.
 */
import {
  buildMotionTable,
  encodeMotionSet,
  motionRigFromSnapshot,
  snapshotMotionRig,
  SOMA_MOTION_RIG,
  type MotionRigSnapshot,
  type MotionTable,
  type MotionTableOptions,
} from '@gameable/animation';
import { Bone, Object3D } from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createMotionSets, type MotionSets, type ReadMotionSet } from './motionSets';
import type { MotionWorkerAnswer, MotionWorkerRequest } from './motionWire';

const FILE = 'https://sets.test/made.motion.bin';
const JOINTS = ['Hips', 'LeftLeg', 'LeftShin', 'LeftFoot', 'RightLeg', 'RightShin', 'RightFoot'];

/**
 * A pelvis on two legs at rest, as a table reads it.
 *
 * @returns The little of the rig a table reads.
 */
function rig(): MotionRigSnapshot {
  const root = new Object3D();
  const make = (name: string, parent: Object3D, x: number, y: number, z: number): Bone => {
    const bone = new Bone();
    bone.name = name;
    bone.position.set(x, y, z);
    parent.add(bone);
    return bone;
  };
  const hips = make('Hips', root, 0, 0.9, 0);
  for (const [side, x] of [
    ['Left', 0.1],
    ['Right', -0.1],
  ] as const) {
    const thigh = make(`${side}Leg`, hips, x, 0, 0);
    const shin = make(`${side}Shin`, thigh, 0, -0.42, 0);
    const foot = make(`${side}Foot`, shin, 0, -0.42, 0);
    make(`${side}ToeBase`, foot, 0, -0.05, 0.12);
  }
  root.updateMatrixWorld(true);
  return snapshotMotionRig(root);
}

/**
 * The made walk as a set's file: four seconds ahead at a metre a second, the legs swinging,
 * both feet stated down and turned toes up by a sixth of a radian.
 *
 * @returns The file's bytes.
 */
function file(): Uint8Array {
  const frames = 4 * 30;
  const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const root: number[] = [];
  const down: number[] = [];
  for (let f = 0; f < frames; f++) {
    root.push(0, 0.9, f / 30);
    down.push(1);
    const swing = 0.3 * Math.sin((f / 30) * 2 * Math.PI);
    for (const joint of JOINTS) {
      const a =
        joint === 'LeftLeg'
          ? swing
          : joint === 'RightLeg'
            ? -swing
            : joint.endsWith('Foot')
              ? -1 / 6
              : 0;
      bones[joint].push(Math.sin(a / 2), 0, 0, Math.cos(a / 2));
    }
  }
  return encodeMotionSet({
    format: 'soma-motion',
    version: 1,
    name: 'made',
    takes: [
      {
        name: 'made-walk',
        module: 'walk',
        fps: 30,
        frames,
        bones,
        root,
        contacts: { left: down, right: [...down] },
      },
    ],
  } as never);
}

/**
 * A `fetch` that knows the one file.
 *
 * @returns The fetch.
 */
function fetchOf(): (input: RequestInfo | URL) => Promise<Response> {
  const bytes = file();
  return () => Promise.resolve(new Response(bytes.slice().buffer, { status: 200 }));
}

/**
 * The table the builder itself makes of a reading, on the same rig.
 *
 * @param read The reading.
 * @param how The builder's words; absent: none stated, the call as it always was.
 * @returns The table.
 */
function direct(read: ReadMotionSet, how?: MotionTableOptions): MotionTable {
  const root = motionRigFromSnapshot(rig());
  return how === undefined
    ? buildMotionTable(read.data, root, SOMA_MOTION_RIG)
    : buildMotionTable(read.data, root, SOMA_MOTION_RIG, undefined, how);
}

/**
 * The largest difference between two tables' drawn hips, in any number.
 *
 * @param a One table.
 * @param b The other.
 * @returns Metres.
 */
function apart(a: MotionTable, b: MotionTable): number {
  let most = 0;
  for (let i = 0; i < a.hipsPosition.length; i++)
    most = Math.max(most, Math.abs(a.hipsPosition[i] - b.hipsPosition[i]));
  return most;
}

/** A thread that is not one: the sets' own thread code, run in place, and what it was asked. */
interface FakeThread {
  /** Hand to `createMotionSets` as its `worker`. */
  start: () => Worker;
  /** Every message the page sent the thread, in order. */
  asked: MotionWorkerRequest[];
}

/**
 * The sets' thread without a thread: `./motionWorker.ts` itself answers, a turn later.
 *
 * @returns The fake.
 */
async function thread(): Promise<FakeThread> {
  const scope = globalThis as unknown as {
    onmessage: ((event: { data: MotionWorkerRequest }) => void) | null;
  };
  const asked: MotionWorkerRequest[] = [];
  const page: { onmessage: ((event: { data: MotionWorkerAnswer }) => void) | null } = {
    onmessage: null,
  };
  // (the page asks whether it has threads at all before it starts one)
  vi.stubGlobal('Worker', () => undefined);
  // (what the thread's code posts is what the page hears)
  vi.stubGlobal('postMessage', (message: MotionWorkerAnswer) => {
    queueMicrotask(() => page.onmessage?.({ data: message }));
  });
  // (the thread's code takes the scope's `onmessage` when it is first loaded, and keeps it)
  await import('./motionWorker');
  const answerTo = scope.onmessage;
  const fake = {
    get onmessage() {
      return page.onmessage;
    },
    set onmessage(heard) {
      page.onmessage = heard;
    },
    onerror: null,
    postMessage(request: MotionWorkerRequest) {
      asked.push(request);
      queueMicrotask(() => answerTo?.({ data: request }));
    },
    terminate() {
      page.onmessage = null;
    },
  };
  return { start: () => fake as unknown as Worker, asked };
}

describe('a table asked for with the builder’s words', () => {
  let sets: MotionSets | null = null;
  afterEach(() => {
    sets?.dispose();
    sets = null;
    vi.unstubAllGlobals();
  });

  it('the made walk is stood differently by the sole than by the middle (what the other tests rest on)', async () => {
    sets = createMotionSets({ fetch: fetchOf(), worker: false });
    const read = await sets.read(FILE);
    expect(apart(direct(read, { stand: 'sole' }), direct(read))).toBeGreaterThan(0.002);
    expect(apart(direct(read, { stand: 'bearing' }), direct(read))).toBeGreaterThan(0.002);
    expect(apart(direct(read, { stand: 'middle' }), direct(read))).toBe(0);
  });

  it('in place: no word, the table as always; a word, the table the builder makes with it', async () => {
    sets = createMotionSets({ fetch: fetchOf(), worker: false });
    expect(sets.threaded).toBe(false);
    const read = await sets.read(FILE);
    const plain = await sets.table(read, rig());
    expect(plain.table.hipsPosition).toEqual(direct(read).hipsPosition);
    for (const stand of ['middle', 'sole', 'bearing'] as const) {
      const built = await sets.table(read, rig(), { stand });
      expect(built.table.hipsPosition, stand).toEqual(direct(read, { stand }).hipsPosition);
    }
    const bearing = await sets.table(read, rig(), { stand: 'bearing' });
    expect(apart(bearing.table, plain.table)).toBeGreaterThan(0.002);
  });

  it('through the thread: the word goes with the message, and the table is the builder’s with it', async () => {
    const fake = await thread();
    sets = createMotionSets({ fetch: fetchOf(), worker: fake.start });
    expect(sets.threaded).toBe(true);
    const read = await sets.read(FILE);
    expect(read.report.threaded).toBe(true);
    const plain = await sets.table(read, rig());
    const bearing = await sets.table(read, rig(), { stand: 'bearing' });
    const sole = await sets.table(read, rig(), { stand: 'sole' });
    const here = createMotionSets({ fetch: fetchOf(), worker: false });
    const mine = await here.read(FILE);
    here.dispose();
    expect(plain.table.hipsPosition).toEqual(direct(mine).hipsPosition);
    expect(bearing.table.hipsPosition).toEqual(direct(mine, { stand: 'bearing' }).hipsPosition);
    expect(sole.table.hipsPosition).toEqual(direct(mine, { stand: 'sole' }).hipsPosition);
    expect(apart(bearing.table, plain.table)).toBeGreaterThan(0.002);
    const tables = fake.asked.filter((request) => request.kind === 'table');
    expect(tables).toHaveLength(3);
    expect(tables[1]).toMatchObject({ kind: 'table', options: { stand: 'bearing' } });
    expect(tables[2]).toMatchObject({ kind: 'table', options: { stand: 'sole' } });
  });

  it('through the thread: with no word the message is the one it always was', async () => {
    const fake = await thread();
    sets = createMotionSets({ fetch: fetchOf(), worker: fake.start });
    const read = await sets.read(FILE);
    await sets.table(read, rig());
    const tables = fake.asked.filter((request) => request.kind === 'table');
    expect(tables).toHaveLength(1);
    expect(Object.keys(tables[0]).sort()).toEqual(['id', 'key', 'kind', 'rig']);
  });
});
