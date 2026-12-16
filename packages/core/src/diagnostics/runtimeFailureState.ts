/** Internal coordination between the public card and the page runtime. */
export const runtimeFailures = new WeakMap<
  Window,
  {
    writing: boolean;
    network: boolean;
    rendered: (network: boolean, raw: string) => void;
  }
>();
