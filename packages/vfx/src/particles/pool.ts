import { DynamicDrawUsage, InstancedBufferAttribute } from 'three/webgpu';

/** three clears updateRanges after upload; reuse records instead of allocating per flush. */
class PooledAttribute extends InstancedBufferAttribute {
  private readonly empty: { start: number; count: number }[] = [];
  private readonly first = { start: 0, count: 0 };
  private readonly second = { start: 0, count: 0 };
  private readonly one = [this.first];
  private readonly two = [this.first, this.second];
  /**
   * Uses one of two preallocated upload records.
   *
   * @param start - First component to upload.
   * @param count - Number of components to upload.
   */
  override addUpdateRange(start: number, count: number): void {
    const range = this.updateRanges.length === 0 ? this.first : this.second;
    range.start = start;
    range.count = count;
    this.updateRanges = this.updateRanges.length === 0 ? this.one : this.two;
  }
  /**
   * Selects the preallocated empty range array.
   *
   */
  override clearUpdateRanges(): void {
    this.updateRanges = this.empty;
  }
}

/**
 * Six vec4 columns in a fixed ring; spawn copies a flat row of 24 floats.
 *
 * @example
 * ```ts
 * import { ParticlePool } from 'gameable/vfx';
 * const pool = new ParticlePool(64);
 * const row = new Float32Array(24);
 * row[7] = 1;
 * pool.spawn(row);
 * pool.flush();
 * console.log(pool.alive(0)); // 1
 * ```
 */
export class ParticlePool {
  readonly capacity: number;
  readonly data: readonly Float32Array[];
  readonly attributes: readonly InstancedBufferAttribute[];
  private next = 0;
  private dirtyStart = 0;
  private dirtyCount = 0;
  private uploadStart = 0;
  private uploadCount = 0;
  /**
   * Creates a fixed particle ring.
   *
   * @param capacity - Maximum particles in this pool.
   */
  constructor(capacity = 4096) {
    if (!Number.isInteger(capacity) || capacity < 1)
      throw new RangeError('Invalid particle capacity');
    this.capacity = capacity;
    this.data = Array.from({ length: 6 }, () => new Float32Array(capacity * 4));
    this.attributes = this.data.map((column) =>
      new PooledAttribute(column, 4).setUsage(DynamicDrawUsage),
    );
  }
  /**
   * Copies a0 through a5 into the next ring slot.
   *
   * @param row - Caller-owned 24-float birth record.
   * @returns The overwritten ring slot.
   */
  spawn(row: ArrayLike<number>): number {
    const slot = this.next;
    const offset = slot * 4;
    for (let c = 0; c < 6; c++) {
      const column = this.data[c];
      const r = c * 4;
      column[offset] = row[r];
      column[offset + 1] = row[r + 1];
      column[offset + 2] = row[r + 2];
      column[offset + 3] = row[r + 3];
    }
    if (this.dirtyCount === 0) this.dirtyStart = slot;
    this.dirtyCount = Math.min(this.capacity, this.dirtyCount + 1);
    this.next = (slot + 1) % this.capacity;
    return slot;
  }
  /**
   * Marks only changed components; a wrapped interval becomes two ranges.
   *
   */
  flush(): void {
    if (this.dirtyCount === 0) return;
    const pending = this.attributes[0].updateRanges.length !== 0;
    const start = pending ? this.uploadStart : this.dirtyStart;
    const count = Math.min(this.capacity, this.dirtyCount + (pending ? this.uploadCount : 0));
    for (let c = 0; c < 6; c++) {
      const attribute = this.attributes[c];
      attribute.clearUpdateRanges();
      if (count === this.capacity) attribute.addUpdateRange(0, this.capacity * 4);
      else {
        const first = Math.min(count, this.capacity - start);
        attribute.addUpdateRange(start * 4, first * 4);
        if (first < count) attribute.addUpdateRange(0, (count - first) * 4);
      }
      attribute.needsUpdate = true;
    }
    this.uploadStart = start;
    this.uploadCount = count;
    this.dirtyCount = 0;
  }
  /**
   * Counts living rows using the shader clock precision; called only for explicit statistics.
   *
   * @param now - Host time in seconds.
   * @returns The number of living particles.
   */
  alive(now: number): number {
    // Birth attributes and the shader clock are f32. Compare in the same precision
    // so a frame-end birth rounded upward is not counted as still in the future.
    now = Math.fround(now);
    let count = 0;
    for (let i = 0; i < this.capacity * 4; i += 4) {
      const age = Math.fround(now - this.data[0][i + 3]);
      const life = this.data[1][i + 3];
      if (life > 0 && age >= 0 && age <= life) count++;
    }
    return count;
  }
}
