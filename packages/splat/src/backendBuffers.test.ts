/**
 * The four splat buffers made empty on the card (backendBuffers.ts acquireClearedSplatGPUBuffers): against a backend
 * that keeps three's records (`DataMap`: an object for every attribute asked about) and makes a buffer mapped, with the
 * page's array copied in, only when the record has none (`WebGPUAttributeUtils.createAttribute`).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { WebGPURenderer } from 'three/webgpu';
import { acquireClearedSplatGPUBuffers } from './backendBuffers.js';

const USAGE = {
  MAP_READ: 0x0001,
  MAP_WRITE: 0x0002,
  COPY_SRC: 0x0004,
  COPY_DST: 0x0008,
  INDEX: 0x0010,
  VERTEX: 0x0020,
  UNIFORM: 0x0040,
  STORAGE: 0x0080,
  INDIRECT: 0x0100,
  QUERY_RESOLVE: 0x0200,
} as const;
const THREES = USAGE.STORAGE | USAGE.VERTEX | USAGE.COPY_SRC | USAGE.COPY_DST;

beforeEach(() => {
  (globalThis as unknown as Record<string, unknown>).GPUBufferUsage = USAGE;
});

interface Made {
  readonly size: number;
  readonly usage: number;
  readonly label: string;
  readonly mapped: boolean;
}

/** A renderer whose backend keeps three's records; its splat's four attributes, and what it made. */
function setup(count: number, centerItemSize = 4) {
  const records = new Map<object, { buffer?: Made }>();
  const madeEmpty: GPUBufferDescriptor[] = [];
  const madeMapped: object[] = [];
  const backend = {
    isWebGLBackend: false,
    device: {
      createBuffer(d: GPUBufferDescriptor): Made {
        madeEmpty.push(d);
        return {
          size: d.size,
          usage: d.usage,
          label: d.label ?? '',
          mapped: d.mappedAtCreation === true,
        };
      },
    },
    get(attribute: object) {
      let record = records.get(attribute);
      if (record === undefined) {
        record = {};
        records.set(attribute, record);
      }
      return record;
    },
    createStorageAttribute(attribute: object) {
      const record = this.get(attribute);
      if (record.buffer !== undefined) return;
      madeMapped.push(attribute);
      const array = (attribute as { array: ArrayBufferView }).array;
      record.buffer = { size: array.byteLength, usage: THREES, label: '', mapped: true };
    },
  };
  const attribute = (array: Float32Array | Uint32Array, itemSize: number, name: string) => ({
    array,
    itemSize,
    name,
  });
  const a = {
    center: attribute(new Float32Array(count * centerItemSize), centerItemSize, 'center'),
    covarianceA: attribute(new Float32Array(count * 4), 4, 'covarianceA'),
    covarianceB: attribute(new Float32Array(count * 4), 4, 'covarianceB'),
    color: attribute(new Uint32Array(count), 1, 'color'),
  };
  const splat = {
    _buffers: {
      count,
      centerRead: { value: a.center },
      covarianceARead: { value: a.covarianceA },
      covarianceBRead: { value: a.covarianceB },
      colorRead: { value: a.color },
    },
  };
  return {
    renderer: { backend } as unknown as WebGPURenderer,
    splat,
    a,
    records,
    madeEmpty,
    madeMapped,
  };
}

describe('the splat buffers made empty on the card', () => {
  it('makes the four with three’s size and use, never mapped, and three keeps them as its own', () => {
    const t = setup(1000);
    const buffers = acquireClearedSplatGPUBuffers(t.renderer, t.splat);
    expect(t.madeMapped).toEqual([]);
    expect(t.madeEmpty.map((d) => [d.label, d.size, d.usage, d.mappedAtCreation ?? false])).toEqual(
      [
        ['center', 16_000, THREES, false],
        ['covarianceA', 16_000, THREES, false],
        ['covarianceB', 16_000, THREES, false],
        ['color', 4_000, THREES, false],
      ],
    );
    // the buffers handed back are the ones on three's records
    expect(buffers.center).toBe(t.records.get(t.a.center)?.buffer);
    expect(buffers.color).toBe(t.records.get(t.a.color)?.buffer);
    // asked again: the same buffers, nothing made
    const again = acquireClearedSplatGPUBuffers(t.renderer, t.splat);
    expect(again.covarianceB).toBe(buffers.covarianceB);
    expect(t.madeEmpty).toHaveLength(4);
  });

  it('keeps a buffer three already made, and leaves to three one it would pad', () => {
    const made = setup(10);
    (
      made.renderer as unknown as { backend: { createStorageAttribute(a: object): void } }
    ).backend.createStorageAttribute(made.a.center);
    made.madeMapped.length = 0;
    acquireClearedSplatGPUBuffers(made.renderer, made.splat);
    expect(made.madeEmpty.map((d) => d.label)).toEqual(['covarianceA', 'covarianceB', 'color']);
    expect(made.madeMapped).toEqual([]);
    // a vec3 centre, which three pads to vec4: three's own
    const padded = setup(10, 3);
    acquireClearedSplatGPUBuffers(padded.renderer, padded.splat);
    expect(padded.madeEmpty.map((d) => d.label)).toEqual(['covarianceA', 'covarianceB', 'color']);
    expect(padded.madeMapped).toEqual([padded.a.center]);
  });
});
