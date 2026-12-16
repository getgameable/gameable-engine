/** Minimal v3 source map data; decoded only after a guest reports an error. */
interface GuestMap {
  version: number;
  sources: string[];
  mappings: string;
}

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * Decode a single base64 VLQ segment, rejecting malformed or oversized values.
 *
 * @param segment One comma-delimited map segment.
 * @returns Decoded signed deltas.
 */
function segmentValues(segment: string): number[] {
  const values: number[] = [];
  let value = 0;
  let shift = 0;
  for (const char of segment) {
    const digit = alphabet.indexOf(char);
    if (digit < 0 || shift > 30) throw new Error('Invalid source map VLQ');
    value += (digit & 31) * 2 ** shift;
    if (digit & 32) shift += 5;
    else {
      values.push(value & 1 ? -Math.floor(value / 2) : Math.floor(value / 2));
      value = 0;
      shift = 0;
    }
  }
  if (shift) throw new Error('Incomplete source map VLQ');
  return values;
}

/**
 * Translate a QuickJS bundle position using the closest preceding mapped segment.
 *
 * @param map Parsed v3 map.
 * @param line One-based generated line.
 * @param column One-based generated column.
 * @returns Authored location, when mapped.
 */
function position(map: GuestMap, line: number, column: number): string | undefined {
  let source = 0;
  let originalLine = 0;
  let originalColumn = 0;
  const lines = map.mappings.split(';');
  for (let row = 0; row < line && row < lines.length; row++) {
    let generatedColumn = 0;
    let found: string | undefined;
    for (const segment of lines[row].split(',')) {
      if (!segment) continue;
      const values = segmentValues(segment);
      generatedColumn += values[0];
      if (values.length !== 1 && values.length !== 4 && values.length !== 5)
        throw new Error('Invalid source map segment');
      if (values.length > 1) {
        source += values[1];
        originalLine += values[2];
        originalColumn += values[3];
      }
      if (row === line - 1 && generatedColumn <= column - 1) {
        found = undefined;
        const path = values.length > 1 ? map.sources[source]?.replaceAll('\\', '/') : undefined;
        if (path) {
          const start = path.lastIndexOf('/src/');
          // Expose authored source paths, never the builder's filesystem paths.
          const file =
            start >= 0 ? path.slice(start + 1) : path.startsWith('src/') ? path : undefined;
          if (file) found = `${file}:${String(originalLine + 1)}:${String(originalColumn + 1)}`;
        }
      }
    }
    if (row === line - 1) return found;
  }
  return undefined;
}

/**
 * Map QuickJS frames only; host JavaScript and wasm frames retain their original positions.
 *
 * @param stack Guest error text.
 * @param raw Untrusted external map data.
 * @returns Error text with available authored positions.
 * @example
 * mapGuestStack('at init (/entry.ts:1:1)', { version: 3, sources: ['src/game.ts'], mappings: 'AAAA' });
 */
export function mapGuestStack(stack: string, raw: unknown): string {
  if (!raw || typeof raw !== 'object') return stack;
  const map = raw as GuestMap;
  if (map.version !== 3 || !Array.isArray(map.sources) || typeof map.mappings !== 'string')
    return stack;
  try {
    return stack.replace(
      /(^|[\s(])\/?(?:entry\.(?:ts|js)|game\.js):(\d+):(\d+)/gm,
      (frame: string, prefix: string, line: string, column: string) => {
        const mapped = position(map, Number(line), Number(column));
        return mapped ? prefix + mapped : frame;
      },
    );
  } catch {
    return stack;
  }
}

/**
 * Cache one best-effort lazy map fetch per sandbox; never fetch on a healthy frame.
 *
 * @param moduleUrl Transpiled guest entry URL, when known.
 * @returns A best-effort async error translator.
 * @example
 * const translate = guestErrorMapper(new URL('./guest/game.js', document.baseURI));
 * console.log(await translate('at init (/entry.ts:1:1)'));
 */
export function guestErrorMapper(
  moduleUrl: string | URL | undefined,
): (text: string) => Promise<string> {
  let loading: Promise<unknown> | undefined;
  return async (text) => {
    if (!moduleUrl || !/(?:entry\.(?:ts|js)|game\.js):\d+:\d+/.test(text)) return text;
    loading ??= Promise.resolve()
      .then(async () => {
        const page = globalThis as { location?: { href: string } };
        const base = new URL(String(moduleUrl), page.location?.href);
        const response = await fetch(new URL('game.js.map', base));
        if (!response.ok) return null;
        return response.json() as Promise<unknown>;
      })
      .catch(() => null);
    return mapGuestStack(text, await loading);
  };
}
