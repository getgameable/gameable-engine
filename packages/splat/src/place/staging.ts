/**
 * Uploads through mapped staging buffers instead of `queue.writeBuffer`.
 *
 * `writeBuffer` carries its bytes inside the browser's command stream to the graphics process, and
 * when that process is behind (a page drawing as fast as it can) the call waits for it: measured on
 * the street with the frame rate uncapped, 35,000 gaussians (3.6 MB) took 957 ms to write. A buffer
 * mapped for writing is shared memory the page fills directly; only a small copy command goes down
 * the stream. So: a few staging buffers, each mapped while it waits to be used, filled, unmapped,
 * copied from on the GPU, and mapped again (`mapAsync` resolves when the GPU is done with it). A
 * frame only uploads into buffers that are mapped now; it never waits for one.
 *
 * Clears (a freed slot's colour back to 0) go in the same command list with `clearBuffer`, in order
 * with the copies, so a slot freed and refilled in one frame ends with the new data.
 */

/** One staging buffer. */
interface Chunk {
  readonly buffer: GPUBuffer;
  /** Its mapped bytes while it is mapped, else null. */
  mapped: Uint8Array | null;
  /** Bytes written this frame. */
  used: number;
}

/** A GPU command recorded for the frame's submit. */
type Op =
  | {
      readonly kind: 'copy';
      readonly chunk: Chunk;
      readonly from: number;
      readonly target: GPUBuffer;
      readonly to: number;
      readonly size: number;
    }
  | {
      readonly kind: 'clear';
      readonly target: GPUBuffer;
      readonly to: number;
      readonly size: number;
    };

/** A frame's uploads, staged and copied on the GPU. */
export class StagingUploader {
  readonly #device: GPUDevice;
  readonly #chunks: Chunk[] = [];
  readonly #ops: Op[] = [];
  #open = false;
  #disposed = false;

  /**
   * Make the staging buffers (mapped from the start).
   *
   * @param device The renderer's device.
   * @param chunkBytes Bytes per staging buffer (a multiple of 4).
   * @param chunks How many.
   */
  constructor(device: GPUDevice, chunkBytes: number, chunks: number) {
    this.#device = device;
    const size = Math.ceil(chunkBytes / 4) * 4;
    for (let i = 0; i < chunks; i += 1) {
      const buffer = device.createBuffer({
        label: `place staging ${String(i)}`,
        size,
        usage: GPUBufferUsage.MAP_WRITE | GPUBufferUsage.COPY_SRC,
        mappedAtCreation: true,
      });
      this.#chunks.push({ buffer, mapped: new Uint8Array(buffer.getMappedRange()), used: 0 });
    }
  }

  /**
   * Bytes this frame can still stage (in buffers mapped now).
   *
   * @returns The count.
   */
  get room(): number {
    let room = 0;
    for (const chunk of this.#chunks) {
      if (chunk.mapped !== null) room += chunk.mapped.byteLength - chunk.used;
    }
    return room;
  }

  /**
   * Stage bytes for `target` at `targetOffset`; split across staging buffers as needed.
   *
   * @param target The destination buffer.
   * @param targetOffset Its byte offset (a multiple of 4).
   * @param data The bytes (a typed array view; its length a multiple of 4 bytes).
   * @returns False when they do not fit this frame (nothing is staged then).
   */
  write(target: GPUBuffer, targetOffset: number, data: ArrayBufferView): boolean {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (bytes.byteLength > this.room) return false;
    this.#open = true;
    let done = 0;
    for (const chunk of this.#chunks) {
      if (done >= bytes.byteLength) break;
      const mapped = chunk.mapped;
      if (mapped === null) continue;
      const space = mapped.byteLength - chunk.used;
      if (space <= 0) continue;
      const n = Math.min(space, bytes.byteLength - done);
      mapped.set(bytes.subarray(done, done + n), chunk.used);
      this.#ops.push({
        kind: 'copy',
        chunk,
        from: chunk.used,
        target,
        to: targetOffset + done,
        size: n,
      });
      chunk.used += n;
      done += n;
    }
    return true;
  }

  /**
   * Zero `size` bytes of `target` at `targetOffset`, in order with the staged copies.
   *
   * @param target The buffer.
   * @param targetOffset Byte offset (a multiple of 4).
   * @param size Bytes (a multiple of 4).
   * @returns Nothing.
   */
  clear(target: GPUBuffer, targetOffset: number, size: number): void {
    if (size <= 0) return;
    this.#open = true;
    this.#ops.push({ kind: 'clear', target, to: targetOffset, size });
  }

  /**
   * Send the frame's uploads: unmap what was written, copy and clear on the GPU, map again for later.
   *
   * @returns Nothing.
   */
  flush(): void {
    if (!this.#open || this.#disposed) return;
    this.#open = false;
    const used = this.#chunks.filter((chunk) => chunk.used > 0 && chunk.mapped !== null);
    for (const chunk of used) {
      chunk.buffer.unmap();
      chunk.mapped = null;
    }
    const encoder = this.#device.createCommandEncoder({ label: 'place upload' });
    for (const op of this.#ops) {
      if (op.kind === 'copy')
        encoder.copyBufferToBuffer(op.chunk.buffer, op.from, op.target, op.to, op.size);
      else encoder.clearBuffer(op.target, op.to, op.size);
    }
    this.#device.queue.submit([encoder.finish()]);
    this.#ops.length = 0;
    for (const chunk of used) {
      chunk.used = 0;
      chunk.buffer.mapAsync(GPUMapMode.WRITE).then(
        () => {
          if (!this.#disposed) chunk.mapped = new Uint8Array(chunk.buffer.getMappedRange());
        },
        () => {
          // the device went away or the buffer was destroyed: it stays unmapped and unused
        },
      );
    }
  }

  /**
   * Free the staging buffers.
   *
   * @returns Nothing.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const chunk of this.#chunks) chunk.buffer.destroy();
    this.#chunks.length = 0;
  }
}
