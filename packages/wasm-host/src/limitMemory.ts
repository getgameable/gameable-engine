/** Wasm32 pages are always 64 KiB. */
const PAGE_BYTES = 65536;

/**
 * Clamp defined core memories before compilation. Unlike a post-tick check,
 * a declared maximum also bounds allocations made inside a non-returning call.
 * Imported memories inherit the maximum from the core that defines them.
 *
 * @param source Core wasm bytes (never a component).
 * @param limitBytes Maximum bytes per linear memory.
 * @returns A copy with the memory section's maxima clamped.
 */
export function limitMemory(source: Uint8Array, limitBytes: number): Uint8Array<ArrayBuffer> {
  const pages = Math.floor(limitBytes / PAGE_BYTES);
  if (!Number.isSafeInteger(limitBytes) || pages < 1 || pages > 65536)
    throw new RangeError('Guest memory limit must be between 64 KiB and 4 GiB');
  let cursor = 8;
  const chunks: Uint8Array[] = [source.subarray(0, 8)];
  let totalBytes = 8;
  /** @returns One unsigned LEB128 integer. */
  function read(): number {
    let value = 0;
    let scale = 1;
    for (let i = 0; i < 5; i += 1) {
      if (cursor >= source.length) throw new Error('Truncated wasm section');
      const byte = source[cursor++];
      value += (byte & 127) * scale;
      if (byte < 128) return value;
      scale *= 128;
    }
    throw new Error('Invalid wasm integer');
  }
  /**
   * @param value Integer to encode.
   * @param target Output buffer.
   */
  function write(value: number, target: number[]): void {
    do {
      const low = value % 128;
      value = Math.floor(value / 128);
      target.push(low | (value > 0 ? 128 : 0));
    } while (value > 0);
  }
  while (cursor < source.length) {
    const sectionStart = cursor;
    const id = source[cursor++];
    const size = read();
    const start = cursor;
    const end = start + size;
    if (end > source.length) throw new Error('Truncated wasm section');
    if (id !== 5) {
      chunks.push(source.subarray(sectionStart, end));
      totalBytes += end - sectionStart;
      cursor = end;
      continue;
    }
    const count = read();
    const section: number[] = [];
    write(count, section);
    for (let i = 0; i < count; i += 1) {
      const flags = read();
      if (flags > 3) throw new Error('Guest memory limits require wasm32 memory');
      const initial = read();
      const maximum = flags & 1 ? read() : 65536;
      if (initial > pages) throw new Error('Guest linear-memory limit exceeded at instantiation');
      write(flags | 1, section);
      write(initial, section);
      write(Math.min(maximum, pages), section);
    }
    if (cursor !== end) throw new Error('Invalid wasm memory section');
    const header = [id];
    write(section.length, header);
    const rewritten = Uint8Array.from([...header, ...section]);
    chunks.push(rewritten);
    totalBytes += rewritten.byteLength;
  }
  const output = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}
