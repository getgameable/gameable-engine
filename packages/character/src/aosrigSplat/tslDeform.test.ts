/**
 * The TSL deformation's compile(): both passes built ahead through the renderer's async compile,
 * once, and the first dispatch finds them built. Without it three builds a compute pipeline
 * synchronously inside the first frame (Tala's first picture a second later).
 */
import { StorageInstancedBufferAttribute } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';

import type { GnmNode } from '../rig/gnm/gnmNode.js';
import type { SplatSink } from '../splatSink.js';
import {
  createChunkedInputs,
  type BoundInputs,
  type ChunkedBoundInputs,
} from './boundSplatNode.js';
import { createTslDeform, prepareTslDeform } from './tslDeform.js';

const headPass = { isComputeNode: true, name: 'head' };
const deformPass = { isComputeNode: true, name: 'deform' };

/** The shared program double: the node it hands out, every bind, how many were made. */
const shared = vi.hoisted(() => ({
  node: { isComputeNode: true, name: 'shared' },
  bound: [] as { offset: number; at: number; count: number }[],
  made: 0,
  program: null as null | object,
}));

vi.mock('./boundSplatNode.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('./boundSplatNode.js')>();
  return {
    ...real,
    createBoundSplatNode: () => ({
      compute: deformPass,
      attributes: [],
      setBones: () => undefined,
    }),
    sharedBoundProgram: () => {
      if (!shared.program) {
        shared.made++;
        shared.program = {
          compute: shared.node,
          compiled: null,
          bind: (target: { offset: number }, chunk: { at: number; count: number }) => {
            shared.bound.push({ offset: target.offset, at: chunk.at, count: chunk.count });
          },
          release: () => undefined,
        };
      }
      return shared.program;
    },
  };
});

/**
 * A head pass double: the output the deformation reads, and the compute node the renderer gets.
 *
 * @returns The double.
 */
function fakeHead(): GnmNode {
  return {
    compute: headPass,
    outputAttribute: new StorageInstancedBufferAttribute(new Float32Array(4), 4),
    capacity: 1,
    attributes: [],
    update: () => undefined,
  } as unknown as GnmNode;
}

/**
 * A sink double with the storage nodes the deformation asks for.
 *
 * @returns The double.
 */
function fakeSink(): SplatSink {
  return { nodes: {}, storageCapacity: 1 } as unknown as SplatSink;
}

const inputs = { count: 1, shCount: 0, shAt: 0 } as unknown as BoundInputs;

describe('createTslDeform().readsCamera', () => {
  for (const shCount of [0, 9, 24, 45]) {
    for (const chunked of [false, true]) {
      it(`reports the harmonics dependency for shCount=${String(shCount)}, chunked=${String(chunked)}`, () => {
        const layout = { ...inputs, shCount };
        const deform = createTslDeform({
          ...(chunked
            ? {
                chunked: {
                  ...layout,
                  chunks: [{ count: 1, attributes: [{}] }],
                } as unknown as ChunkedBoundInputs,
              }
            : { inputs: layout }),
          offset: 0,
          joints: 2,
          bandAt: 0,
          head: fakeHead(),
          sink: {
            nodes: { center: {}, covarianceA: {}, covarianceB: {}, color: {} },
            storageCapacity: 1,
          } as unknown as SplatSink,
          renderer: { compute: vi.fn() },
          webgl: !chunked,
        });
        expect(deform.readsCamera).toBe(shCount > 0);
      });
    }
  }
});

describe('createTslDeform().compile()', () => {
  it('builds both passes once through the renderer, before any dispatch', async () => {
    const compileComputeAsync = vi.fn(() => Promise.resolve());
    const compute = vi.fn();
    const deform = createTslDeform({
      inputs,
      offset: 0,
      joints: 2,
      bandAt: 0,
      head: fakeHead(),
      sink: fakeSink(),
      renderer: { compute, compileComputeAsync },
      webgl: false,
    });
    const first = deform.compile();
    await deform.compile();
    await first;
    expect(compileComputeAsync).toHaveBeenCalledOnce();
    expect(compileComputeAsync).toHaveBeenCalledWith([headPass, deformPass]);
    expect(compute).not.toHaveBeenCalled();
    deform.dispatch();
    expect(compute).toHaveBeenCalledWith([headPass, deformPass]);
  });

  it('resolves on a renderer without the async compile, and the dispatch still runs', async () => {
    const compute = vi.fn();
    const deform = createTslDeform({
      inputs,
      offset: 0,
      joints: 2,
      bandAt: 0,
      head: fakeHead(),
      sink: fakeSink(),
      renderer: { compute },
      webgl: false,
    });
    await expect(deform.compile()).resolves.toBeUndefined();
    deform.dispatch();
    expect(compute).toHaveBeenCalledOnce();
  });

  it('warns and leaves a failed compile to the first frame', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const deform = createTslDeform({
      inputs,
      offset: 0,
      joints: 2,
      bandAt: 0,
      head: fakeHead(),
      sink: fakeSink(),
      renderer: {
        compute: vi.fn(),
        compileComputeAsync: () => Promise.reject(new Error('no device')),
      },
      webgl: false,
    });
    await expect(deform.compile()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('compile'), expect.any(Error));
    warn.mockRestore();
  });
});

describe('createTslDeform() on WebGPU, in chunks over the shared program', () => {
  /**
   * A character's chunked inputs, every chunk full.
   *
   * @param count Gaussians.
   * @param chunk Gaussians per chunk.
   * @returns The inputs.
   */
  async function chunkedOf(count: number, chunk: number): Promise<ChunkedBoundInputs> {
    const inputs = createChunkedInputs(count, 0, new Float32Array(3), chunk);
    await inputs.add(new Float32Array(count * 44), new Float32Array(1), 0, count, 0);
    return inputs;
  }

  /**
   * A sink double whose storage nodes carry attributes, as the splat package's do.
   *
   * @returns The double.
   */
  function sinkWithNodes(): SplatSink {
    const node = (): { value: object } => ({ value: {} });
    return {
      nodes: { center: node(), covarianceA: node(), covarianceB: node(), color: node() },
      storageCapacity: 1,
    } as unknown as SplatSink;
  }

  it('starts both compiles before the packing, and compile() then waits for the same work', async () => {
    shared.program = null;
    const compileComputeAsync = vi.fn(() => Promise.resolve());
    const renderer = { compute: vi.fn(), compileComputeAsync };
    let headCompiled: Promise<void> | null = null;
    const head = {
      ...fakeHead(),
      compileOnce: vi.fn((compile: (nodes: unknown[]) => Promise<void>) => {
        headCompiled ??= compile([headPass]);
        return headCompiled;
      }),
    } as unknown as GnmNode;
    prepareTslDeform(renderer, head, 2, 0);
    expect(compileComputeAsync).toHaveBeenCalledWith([shared.node]);
    expect(compileComputeAsync).toHaveBeenCalledWith([headPass]);
    const deform = createTslDeform({
      chunked: await chunkedOf(3, 4),
      offset: 0,
      joints: 2,
      bandAt: 0,
      head,
      sink: sinkWithNodes(),
      renderer,
      webgl: false,
    });
    await deform.compile();
    // neither node is compiled a second time
    expect(compileComputeAsync).toHaveBeenCalledTimes(2);
    shared.program = null;
    shared.made = 0;
    shared.bound.length = 0;
  });

  it('dispatches the head, then the shared node once per chunk, and two characters of a layout compile it once', async () => {
    const compileComputeAsync = vi.fn(() => Promise.resolve());
    const compute = vi.fn();
    const renderer = { compute, compileComputeAsync };
    const first = createTslDeform({
      chunked: await chunkedOf(10, 4),
      offset: 0,
      joints: 2,
      bandAt: 0,
      head: fakeHead(),
      sink: sinkWithNodes(),
      renderer,
      webgl: false,
    });
    const second = createTslDeform({
      chunked: await chunkedOf(3, 4),
      offset: 10,
      joints: 2,
      bandAt: 0,
      head: fakeHead(),
      sink: sinkWithNodes(),
      renderer,
      webgl: false,
    });
    await Promise.all([first.compile(), second.compile()]);
    // the shared node once, each character's head pass once
    expect(shared.made).toBe(1);
    expect(compileComputeAsync).toHaveBeenCalledTimes(3);
    expect(compileComputeAsync).toHaveBeenCalledWith([shared.node]);
    first.dispatch();
    // one call for the head and the first chunk, then one per further chunk (4, 4 and 2 points,
    // each chunk's count set by its bind)
    expect(compute.mock.calls).toEqual([[[headPass, shared.node]], [shared.node], [shared.node]]);
    expect(shared.bound.map((b) => [b.offset, b.at, b.count])).toEqual([
      [0, 0, 4],
      [0, 0, 4],
      [0, 4, 4],
      [0, 8, 2],
    ]);
    compute.mockClear();
    // the mouth's passes ride the head's call
    const mouthPass = { isComputeNode: true, name: 'mouth' } as never;
    second.dispatch([mouthPass]);
    expect(compute.mock.calls).toEqual([[[headPass, shared.node, mouthPass]]]);
    first.dispose();
    second.dispose();
  });
});
