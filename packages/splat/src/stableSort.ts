/**
 * The same draw order every frame for points that have not moved.
 *
 * `CountingSort` places a point with an atomic add, so points in one depth bin come out in
 * whatever order the GPU's threads ran. A character re-sorts every frame it moves, and its
 * points are close together: about 1,400 of Jace's 1.56 million share each of 4,096 bins, and
 * their order was dealt again every frame. With the page's clock stopped no two frames were the
 * same, and 6% of the character's pixels changed. That is the published page's flicker.
 *
 * This is a least-significant-digit radix sort of a 16-bit depth key, two passes of eight bits.
 * Each pass is stable, so a tie keeps the order of the pass before and finally the points' own:
 * the order depends on the depths alone. Sixteen bits are 27 micrometres over a body's two metres.
 *
 * Stability is the whole point, so a tile is ranked without subgroups (which WebGPU does not
 * promise) and without an atomic deciding any place. A workgroup packs a tile's digits four to a
 * word in workgroup memory, and each of its 256 threads owns one digit: it reads the tile in order
 * and numbers the keys that are its own. Every thread reads the same word at once, which workgroup
 * memory broadcasts. Then the threads move the tile's keys in order, so reads are coalesced. Only
 * the count uses atomics, where the order of adding changes nothing.
 *
 * It takes over one `CountingSort` instance rather than replacing the class, because the fork is
 * insertions only: it uses the sort's bin and order buffers and adds its own.
 * {@link StableDepthSort.release} hands `compute` back, for a place, whose indirect draw reads the
 * counting sort's histogram.
 */
/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return --
   three/tsl's node types do not carry `element`, `toAtomic` or the bit operators through a workgroup array: the shader's own compiler checks these. */
import {
  Fn,
  If,
  Loop,
  atomicAdd,
  atomicLoad,
  atomicStore,
  instanceIndex,
  localId,
  storage,
  uint,
  workgroupArray,
  workgroupBarrier,
  workgroupId,
} from 'three/tsl';
import { StorageBufferAttribute } from 'three/webgpu';

/** Depth key width. */
export const SORT_KEY_BITS = 16;
/** The largest depth key, the far end of the sort's range. */
export const SORT_KEY_MAX = 2 ** SORT_KEY_BITS - 1;

const DIGIT_BITS = 8;
const RADIX = 2 ** DIGIT_BITS;
const PASSES = SORT_KEY_BITS / DIGIT_BITS;
const SMALLEST_TILE = 256;
const LARGEST_TILE = 2048;
/** Tiles to aim for, so a light character still fills the GPU. */
const TILES_WANTED = 512;
const DIGITS_PER_WORD = 4;

/** A TSL node, as far as this file uses one. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- three/tsl's node types are not worth restating here
type Node = any;

/** The slice of `CountingSort` this takes over. */
export interface SortToStabilize {
  readonly binRead: Node;
  readonly binWrite: Node;
  readonly orderWrite: Node;
  compute(renderer: StableSortRenderer): void;
}

/** The slice of the renderer a sort calls. */
export interface StableSortRenderer {
  compute(nodes: object | object[]): unknown;
}

/** The keys a workgroup ranks for `count` points: a power of two, smaller for a light character. */
export function sortTile(count: number): number {
  const wanted = 2 ** Math.ceil(Math.log2(Math.max(1, count / TILES_WANTED)));
  return Math.min(LARGEST_TILE, Math.max(SMALLEST_TILE, wanted));
}

/** How many tiles `count` keys make. */
export function sortTiles(count: number): number {
  return Math.ceil(count / sortTile(count));
}

/**
 * The order the GPU passes make, on the CPU: the same tiles, digits and ranking, so a test can
 * hold the design to a plain stable sort. Not used at run time.
 *
 * @param keys The depth keys, each at most {@link SORT_KEY_MAX}.
 * @returns The points' indices, nearest key first, ties in index order.
 */
export function stableOrderOf(keys: Uint32Array): Uint32Array {
  const count = keys.length;
  const tile = sortTile(count);
  const tiles = sortTiles(count);
  let inKeys = keys;
  let inVals = Uint32Array.from(keys, (_, i) => i);
  for (let pass = 0; pass < PASSES; pass++) {
    const shift = pass * DIGIT_BITS;
    const digitOf = (key: number) => (key >>> shift) & (RADIX - 1);
    const counts = new Uint32Array(RADIX * tiles);
    for (let i = 0; i < count; i++) counts[digitOf(inKeys[i]) * tiles + Math.floor(i / tile)]++;
    const bases = new Uint32Array(RADIX);
    let total = 0;
    for (let d = 0; d < RADIX; d++) {
      bases[d] = total;
      let sum = 0;
      for (let t = 0; t < tiles; t++) {
        const n = counts[d * tiles + t];
        counts[d * tiles + t] = sum;
        sum += n;
      }
      total += sum;
    }
    const outKeys = new Uint32Array(count);
    const outVals = new Uint32Array(count);
    for (let t = 0; t < tiles; t++) {
      const ranks = new Uint32Array(RADIX);
      for (let i = t * tile; i < Math.min(count, (t + 1) * tile); i++) {
        const d = digitOf(inKeys[i]);
        const at = bases[d] + counts[d * tiles + t] + ranks[d]++;
        outKeys[at] = inKeys[i];
        outVals[at] = inVals[i];
      }
    }
    inKeys = outKeys;
    inVals = outVals;
  }
  return inVals;
}

/**
 * A stable sort over one `CountingSort`'s buffers.
 *
 * @example
 * ```ts
 * const stable = new StableDepthSort(sort, count);
 * stable.setKeyNode(() => depthKeyOfThisPoint);
 * stable.compute(renderer);
 * ```
 */
export class StableDepthSort {
  readonly #sort: SortToStabilize;
  readonly #count: number;
  readonly #tile: number;
  readonly #tiles: number;
  /** The buffers this adds, for the fork to name among its own when it is disposed. */
  readonly attributes: readonly StorageBufferAttribute[];
  readonly #keys: Node;
  readonly #vals: Node;
  readonly #counts: Node;
  readonly #totals: Node;
  readonly #bases: Node;
  #nodes: object[] | null = null;

  /**
   * @param sort The counting sort whose buffers this shares. Its `compute` becomes this one's.
   * @param count The points it sorts.
   */
  constructor(sort: SortToStabilize, count: number) {
    this.#sort = sort;
    this.#count = count;
    this.#tile = sortTile(count);
    this.#tiles = sortTiles(count);
    const buffer = (n: number) => new StorageBufferAttribute(new Uint32Array(n), 1);
    const keys = buffer(count);
    const vals = buffer(count);
    const counts = buffer(RADIX * this.#tiles);
    const totals = buffer(RADIX);
    const bases = buffer(RADIX);
    this.attributes = [keys, vals, counts, totals, bases];
    this.#keys = storage(keys, 'uint', count);
    this.#vals = storage(vals, 'uint', count);
    this.#counts = storage(counts, 'uint', RADIX * this.#tiles);
    this.#totals = storage(totals, 'uint', RADIX);
    this.#bases = storage(bases, 'uint', RADIX);
    sort.compute = (renderer) => {
      this.compute(renderer);
    };
  }

  /** Hands `compute` back to the counting sort. */
  release(): void {
    delete (this.#sort as { compute?: unknown }).compute;
  }

  /**
   * Sets the depth key and builds the passes.
   *
   * @param keyNode A function returning a `Node<uint>` of at most {@link SORT_KEY_MAX} for the
   *   point at `instanceIndex`, smaller for what draws first.
   */
  setKeyNode(keyNode: () => Node): void {
    const sort = this.#sort;
    const key = Fn(() => {
      sort.binWrite.element(instanceIndex).assign(keyNode());
    })()
      .compute(this.#count, [RADIX])
      .setName('StableSortKey');
    // Two passes end in the order buffer: bins -> keys + vals -> order.
    const passes = [
      { keys: sort.binRead, vals: null, keysOut: this.#keys, valsOut: this.#vals },
      { keys: this.#keys, vals: this.#vals, keysOut: null, valsOut: sort.orderWrite },
    ];
    const nodes: object[] = [key];
    passes.forEach((pass, i) => {
      const shift = i * DIGIT_BITS;
      nodes.push(this.#countNode(pass.keys, shift), this.#scanNode(), this.#basesNode(), this.#scatterNode(pass, shift));
    });
    this.#nodes = nodes;
  }

  /**
   * Sorts. Every dispatch runs in one compute pass, in order.
   *
   * @param renderer The renderer.
   */
  compute(renderer: StableSortRenderer): void {
    if (this.#nodes !== null) renderer.compute(this.#nodes);
  }

  /** The tile's keys from `first`, each thread a key `RADIX` apart, so reads are coalesced. */
  #eachKey(first: Node, body: (slot: Node, at: Node) => void): void {
    Loop({ start: 0, end: this.#tile / RADIX, type: 'uint', condition: '<' }, ({ i }: { i: Node }) => {
      const slot = i.mul(RADIX).add(localId.x).toVar('slot');
      const at = first.add(slot).toVar('at');
      If(at.lessThan(uint(this.#count)), () => {
        body(slot, at);
      });
    });
  }

  /** Each tile's count of each digit, digit-major so the scan reads a digit's tiles in a row. */
  #countNode(keys: Node, shift: number): object {
    return Fn(() => {
      const held: Node = workgroupArray('uint', RADIX).toAtomic();
      const first = uint(workgroupId.x).mul(this.#tile).toVar('first');
      atomicStore(held.element(localId.x), uint(0));
      workgroupBarrier();
      this.#eachKey(first, (_, at) => {
        atomicAdd(held.element(keys.element(at).shiftRight(uint(shift)).bitAnd(uint(RADIX - 1))), uint(1));
      });
      workgroupBarrier();
      this.#counts.element(localId.x.mul(this.#tiles).add(workgroupId.x)).assign(atomicLoad(held.element(localId.x)));
    })()
      .compute(this.#tiles * RADIX, [RADIX])
      .setName('StableSortCount');
  }

  /** Each tile's start within its digit, and each digit's total: a workgroup a digit. */
  #scanNode(): object {
    return Fn(() => {
      const sums: Node = workgroupArray('uint', RADIX);
      const row = uint(workgroupId.x).mul(this.#tiles).toVar('row');
      const carry = uint(0).toVar('carry');
      Loop({ start: 0, end: Math.ceil(this.#tiles / RADIX), type: 'uint', condition: '<' }, ({ i }: { i: Node }) => {
        const tile = i.mul(RADIX).add(localId.x).toVar('tile');
        const here = uint(0).toVar('here');
        If(tile.lessThan(uint(this.#tiles)), () => {
          here.assign(this.#counts.element(row.add(tile)));
        });
        sums.element(localId.x).assign(here);
        workgroupBarrier();
        for (let reach = 1; reach < RADIX; reach *= 2) {
          const sum = sums.element(localId.x).toVar('sum');
          If(localId.x.greaterThanEqual(uint(reach)), () => {
            sum.addAssign(sums.element(localId.x.sub(uint(reach))));
          });
          workgroupBarrier();
          sums.element(localId.x).assign(sum);
          workgroupBarrier();
        }
        If(tile.lessThan(uint(this.#tiles)), () => {
          this.#counts.element(row.add(tile)).assign(carry.add(sums.element(localId.x)).sub(here));
        });
        carry.addAssign(sums.element(uint(RADIX - 1)));
        workgroupBarrier();
      });
      If(localId.x.equal(uint(0)), () => {
        this.#totals.element(workgroupId.x).assign(carry);
      });
    })()
      .compute(RADIX * RADIX, [RADIX])
      .setName('StableSortScan');
  }

  /** Where each digit starts in the output. */
  #basesNode(): object {
    return Fn(() => {
      const totals: Node = workgroupArray('uint', RADIX);
      totals.element(localId.x).assign(this.#totals.element(localId.x));
      workgroupBarrier();
      const base = uint(0).toVar('base');
      Loop({ start: 0, end: RADIX, type: 'uint', condition: '<' }, ({ i }: { i: Node }) => {
        If(i.lessThan(localId.x), () => {
          base.addAssign(totals.element(i));
        });
      });
      this.#bases.element(localId.x).assign(base);
    })()
      .compute(RADIX, [RADIX])
      .setName('StableSortBases');
  }

  /** Numbers the tile's keys by digit in workgroup memory, then moves them, in the tile's order. */
  #scatterNode(pass: { keys: Node; vals: Node; keysOut: Node; valsOut: Node }, shift: number): object {
    const tile = this.#tile;
    const wordCount = tile / DIGITS_PER_WORD;
    return Fn(() => {
      const words: Node = workgroupArray('uint', wordCount);
      const ranks: Node = workgroupArray('uint', tile);
      const starts: Node = workgroupArray('uint', RADIX);
      const first = uint(workgroupId.x).mul(tile).toVar('first');
      const digitAt = (at: Node) => pass.keys.element(at).shiftRight(uint(shift)).bitAnd(uint(RADIX - 1));
      starts
        .element(localId.x)
        .assign(this.#bases.element(localId.x).add(this.#counts.element(localId.x.mul(this.#tiles).add(workgroupId.x))));
      Loop({ start: 0, end: Math.ceil(wordCount / RADIX), type: 'uint', condition: '<' }, ({ i }: { i: Node }) => {
        const word = i.mul(RADIX).add(localId.x).toVar('word');
        If(word.lessThan(uint(wordCount)), () => {
          const packed = uint(0).toVar('packed');
          for (let b = 0; b < DIGITS_PER_WORD; b++) {
            const at = first.add(word.mul(DIGITS_PER_WORD).add(uint(b))).toVar('at');
            If(at.lessThan(uint(this.#count)), () => {
              packed.assign(packed.bitOr(digitAt(at).shiftLeft(uint(b * DIGIT_BITS))));
            });
          }
          words.element(word).assign(packed);
        });
      });
      workgroupBarrier();
      // A tail past the last point packs as digit 0: it is numbered after every real one, and never moved.
      const rank = uint(0).toVar('rank');
      Loop({ start: 0, end: wordCount, type: 'uint', condition: '<' }, ({ i }: { i: Node }) => {
        const packed = words.element(i).toVar('packed');
        for (let b = 0; b < DIGITS_PER_WORD; b++) {
          If(packed.shiftRight(uint(b * DIGIT_BITS)).bitAnd(uint(RADIX - 1)).equal(localId.x), () => {
            ranks.element(i.mul(DIGITS_PER_WORD).add(uint(b))).assign(rank);
            rank.addAssign(uint(1));
          });
        }
      });
      workgroupBarrier();
      this.#eachKey(first, (slot, at) => {
        const key = pass.keys.element(at).toVar('key');
        const place = starts.element(key.shiftRight(uint(shift)).bitAnd(uint(RADIX - 1))).add(ranks.element(slot)).toVar('place');
        if (pass.keysOut !== null) pass.keysOut.element(place).assign(key);
        pass.valsOut.element(place).assign(pass.vals === null ? at : pass.vals.element(at));
      });
    })()
      .compute(this.#tiles * RADIX, [RADIX])
      .setName('StableSortScatter');
  }
}
