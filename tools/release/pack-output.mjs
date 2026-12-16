/**
 * The one package in the output of `npm pack --json`: npm 11 prints a list, npm 12 an
 * object keyed by package name. Lifecycle scripts may write lines before either.
 *
 * @param {string} output npm's standard output.
 * @returns {{ filename: string, size: number, files: { path: string }[] }}
 */
export function packedPackage(output) {
  // npm appends its pretty-printed report after any lifecycle output.
  // Nested JSON lines are indented, so the last unindented opener starts the report.
  let start;
  for (const match of output.matchAll(/^[[{]\s*$/gm)) start = match.index;
  if (start === undefined) throw new Error('npm pack printed no JSON');
  const packed = Object.values(JSON.parse(output.slice(start)));
  if (packed.length !== 1 || !packed[0]?.filename || !Array.isArray(packed[0].files))
    throw new Error('npm pack described no single package');
  return packed[0];
}
