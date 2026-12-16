/** Linear memory accounting shared by all core instances of one component. */
export class GuestMemory {
  private failure: Error | null = null;
  private readonly memories: WebAssembly.Memory[] = [];

  /**
   * @param limitBytes Maximum total bytes retained by exported or imported memories; null disables the cap.
   * @throws {RangeError} When the budget is not a positive whole number of bytes.
   */
  constructor(private readonly limitBytes: number | null) {
    if (limitBytes !== null && (!Number.isSafeInteger(limitBytes) || limitBytes <= 0))
      throw new RangeError('Guest memory limit must be a positive safe integer of bytes');
  }

  /**
   * Check after each export: wasm memory.grow bypasses JavaScript's Memory.grow.
   *
   * @throws {Error} When the component's total linear memory exceeds its budget.
   */
  check(): void {
    if (this.failure) throw this.failure;
    let total = 0;
    for (let i = 0; i < this.memories.length; i += 1) total += this.memories[i].buffer.byteLength;
    if (this.limitBytes !== null && total > this.limitBytes)
      throw new Error(
        `Guest linear-memory limit exceeded: ${String(total)} bytes > ${String(this.limitBytes)} bytes`,
      );
  }

  /**
   * Latch an allocator failure reported by the guest runtime, even if the SDK caught it.
   *
   * @param message Runtime diagnostic from the guest log import.
   */
  failed(message: string): void {
    this.failure ??= new Error(`Guest memory allocation failed: ${message}`);
  }

  /**
   * jco's core instantiation hook. Memories shared by adapters are counted once.
   *
   * @param source A core module or its bytes.
   * @param imports Core imports, including memories defined by earlier instances.
   * @returns The same shape as WebAssembly.instantiate.
   */
  readonly instantiate = (async (
    source: WebAssembly.Module | BufferSource,
    imports?: WebAssembly.Imports,
  ): Promise<WebAssembly.Instance | WebAssembly.WebAssemblyInstantiatedSource> => {
    if (imports !== undefined) {
      for (const namespace of Object.values(imports)) this.collect(namespace);
    }
    const result = await WebAssembly.instantiate(source, imports);
    // Byte callers get { module, instance }; jco normally passes compiled modules.
    const instance =
      result instanceof WebAssembly.Instance
        ? result
        : (result as WebAssembly.WebAssemblyInstantiatedSource).instance;
    this.collect(instance.exports);
    this.check();
    return result;
  }) as typeof WebAssembly.instantiate;

  /** @param values Core imports or exports to scan for memories. */
  private collect(values: Record<string, unknown>): void {
    for (const value of Object.values(values)) {
      if (value instanceof WebAssembly.Memory && !this.memories.includes(value))
        this.memories.push(value);
    }
  }
}
