/** Small numerical TSL test runner. Executes the production deformation graph, without a GPU. */
import type { Matrix4, Vector4 } from 'three/webgpu';

type Value = number | number[] | CpuNode;
const values = (v: Value): number[] =>
  v instanceof CpuNode ? v.read() : typeof v === 'number' ? [v] : v;
const scalar = (v: Value): number => values(v)[0];

/** A numeric node; element/swizzle assignments write through to their backing storage. */
export class CpuNode {
  constructor(
    readonly read: () => number[],
    readonly write: (v: number[]) => void = () => {
      throw new Error('immutable numeric node');
    },
  ) {}
  toVar(): CpuNode {
    let v = this.read().slice();
    return new CpuNode(
      () => v,
      (x) => {
        v = x.slice();
      },
    );
  }
  assign(v: Value): this {
    this.write(values(v));
    return this;
  }
  op(v: Value, f: (a: number, b: number) => number): CpuNode {
    const a = this.read(),
      b = values(v);
    return node(
      Array.from({ length: Math.max(a.length, b.length) }, (_, i) =>
        f(a[i % a.length], b[i % b.length]),
      ),
    );
  }
  add(v: Value): CpuNode {
    return this.op(v, (a, b) => a + b);
  }
  sub(v: Value): CpuNode {
    return this.op(v, (a, b) => a - b);
  }
  mul(v: Value): CpuNode {
    const a = this.read(),
      b = values(v);
    if (a.length === 16 && b.length === 4)
      return node([0, 1, 2, 3].map((r) => b.reduce((s, x, c) => s + a[c * 4 + r] * x, 0)));
    return this.op(v, (a, b) => a * b);
  }
  div(v: Value): CpuNode {
    return this.op(v, (a, b) => a / b);
  }
  addAssign(v: Value): this {
    return this.assign(this.add(v));
  }
  subAssign(v: Value): this {
    return this.assign(this.sub(v));
  }
  mulAssign(v: Value): this {
    return this.assign(this.mul(v));
  }
  divAssign(v: Value): this {
    return this.assign(this.div(v));
  }
  negate(): CpuNode {
    return this.mul(-1);
  }
  mod(v: Value): CpuNode {
    return this.op(v, (a, b) => a - b * Math.floor(a / b));
  }
  not(): CpuNode {
    return node(this.read().map((x) => Number(!x)));
  }
  abs(): CpuNode {
    return node(this.read().map(Math.abs));
  }
  equal(v: Value): CpuNode {
    return this.op(v, (a, b) => Number(a === b));
  }
  notEqual(v: Value): CpuNode {
    return this.op(v, (a, b) => Number(a !== b));
  }
  greaterThan(v: Value): CpuNode {
    return this.op(v, (a, b) => Number(a > b));
  }
  greaterThanEqual(v: Value): CpuNode {
    return this.op(v, (a, b) => Number(a >= b));
  }
  lessThan(v: Value): CpuNode {
    return this.op(v, (a, b) => Number(a < b));
  }
  lessThanEqual(v: Value): CpuNode {
    return this.op(v, (a, b) => Number(a <= b));
  }
  and(v: Value): CpuNode {
    return this.op(v, (a, b) => Number(Boolean(a) && Boolean(b)));
  }
  or(v: Value): CpuNode {
    return this.op(v, (a, b) => Number(Boolean(a) || Boolean(b)));
  }
  bitOr(v: Value): CpuNode {
    return this.op(v, (a, b) => (a | b) >>> 0);
  }
  bitAnd(v: Value): CpuNode {
    return this.op(v, (a, b) => (a & b) >>> 0);
  }
  shiftLeft(v: Value): CpuNode {
    return this.op(v, (a, b) => (a << b) >>> 0);
  }
  shiftRight(v: Value): CpuNode {
    return this.op(v, (a, b) => a >>> b);
  }
  swizzle(indices: number[]): CpuNode {
    return new CpuNode(
      () => indices.map((i) => this.read()[i]),
      (v) => {
        const a = this.read().slice();
        indices.forEach((i, k) => {
          a[i] = v[k];
        });
        this.write(a);
      },
    );
  }
  get x(): CpuNode {
    return this.swizzle([0]);
  }
  get y(): CpuNode {
    return this.swizzle([1]);
  }
  get z(): CpuNode {
    return this.swizzle([2]);
  }
  get w(): CpuNode {
    return this.swizzle([3]);
  }
  get xyz(): CpuNode {
    return this.swizzle([0, 1, 2]);
  }
  setName(): this {
    return this;
  }
  setPBO(): this {
    return this;
  }
  toReadOnly(): this {
    return this;
  }
}
const node = (v: number[]): CpuNode => new CpuNode(() => v);
const vector = (n: number, args: Value[]): CpuNode => {
  const flat = args.flatMap(values);
  return node(flat.length === 1 ? Array<number>(n).fill(flat[0]) : flat.slice(0, n));
};
export const vec3 = (...v: Value[]): CpuNode => vector(3, v);
export const vec4 = (...v: Value[]): CpuNode => vector(4, v);
export const float = (v: Value): CpuNode => node(values(v));
export const uint = (v: Value): CpuNode => node(values(v).map((x) => Math.floor(x) >>> 0));
export const max = (a: Value, b: Value): CpuNode => float(a).op(b, Math.max);
export const min = (a: Value, b: Value): CpuNode => float(a).op(b, Math.min);
export const clamp = (a: Value, lo: Value, hi: Value): CpuNode => min(max(a, lo), hi);
export const floor = (v: Value): CpuNode => node(values(v).map(Math.floor));
export const sqrt = (v: Value): CpuNode => node(values(v).map(Math.sqrt));
export const exp = (v: Value): CpuNode => node(values(v).map(Math.exp));
export const dot = (a: Value, b: Value): CpuNode =>
  node([values(a).reduce((s, x, i) => s + x * values(b)[i], 0)]);
export const length = (v: Value): CpuNode => node([Math.hypot(...values(v))]);
export const normalize = (v: Value): CpuNode => float(v).div(length(v));
export const cross = (a: Value, b: Value): CpuNode => {
  const [x, y, z] = values(a),
    [u, v, w] = values(b);
  return node([y * w - z * v, z * u - x * w, x * v - y * u]);
};
export const mix = (a: Value, b: Value, t: Value): CpuNode => float(a).add(float(b).sub(a).mul(t));
export const smoothstep = (a: Value, b: Value, x: Value): CpuNode => {
  const t = clamp(float(x).sub(a).div(float(b).sub(a)), 0, 1);
  return t.mul(t).mul(float(3).sub(t.mul(2)));
};
export const select = (c: Value, a: Value, b: Value): CpuNode => float(scalar(c) ? a : b);
const bits = new ArrayBuffer(4),
  f = new Float32Array(bits),
  u = new Uint32Array(bits);
export const uintBitsToFloat = (v: Value): CpuNode => {
  u[0] = scalar(v);
  return node([f[0]]);
};
export const floatBitsToUint = (v: Value): CpuNode => {
  f[0] = scalar(v);
  return node([u[0]]);
};
/**
 * A mutable uniform read at execution time.
 *
 * @param v Initial scalar or vector.
 * @returns The uniform node.
 */
export function uniform(v: number | Vector4): CpuNode & { value: number | Vector4 } {
  const box = { value: v };
  return Object.defineProperty(
    new CpuNode(() => (typeof box.value === 'number' ? [box.value] : box.value.toArray())),
    'value',
    {
      get: () => box.value,
      set: (v: number | Vector4) => {
        box.value = v;
      },
    },
  ) as CpuNode & { value: number | Vector4 };
}
/**
 * A vector or matrix uniform table.
 *
 * @param v The mutable values.
 * @returns Indexed access to the table.
 */
export function uniformArray(v: (Matrix4 | Vector4)[]) {
  return {
    setName() {
      return this;
    },
    element(i: Value) {
      return new CpuNode(() => v[scalar(i)].toArray());
    },
  };
}
/**
 * Numeric access to a storage attribute.
 *
 * @param attribute The backing attribute.
 * @param attribute.array The typed storage.
 * @param attribute.itemSize Lanes per element.
 * @returns Indexed nodes writing through to the attribute.
 */
export function storage(attribute: { array: Float32Array | Uint32Array; itemSize: number }) {
  const result = Object.assign(node([]), {
    value: attribute,
    element(i: Value) {
      const a = result.value,
        at = scalar(i) * a.itemSize;
      return new CpuNode(
        () => Array.from(a.array.slice(at, at + a.itemSize)),
        (v) => {
          a.array.set(v, at);
        },
      );
    },
  });
  return result;
}
export const instanceIndex = node([0]).toVar();
/**
 * Evaluate one branch of the production graph.
 *
 * @param c Numeric condition.
 * @param body Selected branch.
 * @returns Chained alternatives.
 */
export function If(c: Value, body: () => void) {
  let taken = Boolean(scalar(c));
  if (taken) body();
  const branch = {
    ElseIf(next: Value, run: () => void) {
      if (!taken && scalar(next)) {
        taken = true;
        run();
      }
      return branch;
    },
    Else(run: () => void) {
      if (!taken) run();
      return branch;
    },
  };
  return branch;
}
/**
 * Execute the graph over a bounded index range.
 *
 * @param spec Count or start/end pair.
 * @param body Loop body.
 * @returns Nothing.
 */
export function Loop(
  spec: number | { start: Value; end: Value },
  body: (arg: { i: CpuNode }) => void,
): void {
  const start = typeof spec === 'number' ? 0 : scalar(spec.start),
    end = typeof spec === 'number' ? spec : scalar(spec.end);
  for (let i = start; i < end; i++) body({ i: uint(i) });
}
export const Fn = (run: () => void) => () => ({
  compute(count: number) {
    return {
      count,
      run() {
        for (let i = 0; i < this.count; i++) {
          instanceIndex.assign(i);
          run();
        }
      },
    };
  },
});
/** Unused head-only operations fail if a mouth test accidentally starts evaluating them. */
export const unpackHalf2x16 = (): never => {
  throw new Error('head half decoding is outside this runner');
};
export const vec2 = (...v: Value[]): CpuNode => vector(2, v);
