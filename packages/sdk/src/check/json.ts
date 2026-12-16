/**
 * A JSON syntax problem independent of engine-specific error messages.
 *
 * @example const error = new JsonProblem("Fix JSON syntax", 5);
 */
export class JsonProblem extends Error {
  constructor(
    message: string,
    readonly offset: number,
  ) {
    super(message);
  }
}

/**
 * Narrow a JSON value to a record.
 *
 * @example record({ actors: [] }); // true
 * @param value Parsed JSON value.
 * @returns Whether the value is a record.
 */
export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Parse JSON and retain the source offset of every value.
 *
 * @example readJson('{"actors":[]}').positions.get('$.actors'); // 10
 * @param source JSON text.
 * @returns Parsed data and value offsets indexed by JSON path.
 */
export function readJson(source: string): { data: unknown; positions: Map<string, number> } {
  let i = 0;
  const positions = new Map<string, number>();
  const fail = (): never => {
    throw new JsonProblem('Invalid JSON; fix the syntax at this position', i);
  };
  const space = (): void => {
    while (/[\x20\t\r\n]/.test(source[i] ?? '') && i < source.length) i++;
  };
  const string = (): string => {
    const start = i++;
    while (i < source.length) {
      if (source[i] === '"') {
        i++;
        try {
          return JSON.parse(source.slice(start, i)) as string;
        } catch {
          fail();
        }
      }
      if (source[i] === '\\') {
        i++;
        if (source[i] === 'u') {
          if (!/^[\da-fA-F]{4}$/.test(source.slice(i + 1, i + 5))) fail();
          i += 5;
        } else {
          if (!'"\\/bfnrt'.includes(source[i] ?? '\0')) fail();
          i++;
        }
      } else {
        if (source.charCodeAt(i) < 32) fail();
        i++;
      }
    }
    return fail();
  };
  const value = (path: string): unknown => {
    space();
    positions.set(path, i);
    if (source[i] === '"') return string();
    if (source[i] === '{') {
      i++;
      space();
      const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
      if (source[i] === '}') {
        i++;
        return out;
      }
      for (;;) {
        space();
        if (source[i] !== '"') fail();
        const key = string();
        space();
        if (source[i++] !== ':') {
          i--;
          fail();
        }
        out[key] = value(`${path}.${key}`);
        space();
        if (source[i] === '}') {
          i++;
          return out;
        }
        if (source[i++] !== ',') {
          i--;
          fail();
        }
      }
    }
    if (source[i] === '[') {
      i++;
      space();
      const out: unknown[] = [];
      if (source[i] === ']') {
        i++;
        return out;
      }
      for (;;) {
        out.push(value(`${path}[${String(out.length)}]`));
        space();
        if (source[i] === ']') {
          i++;
          return out;
        }
        if (source[i++] !== ',') {
          i--;
          fail();
        }
      }
    }
    const literal = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(
      source.slice(i),
    );
    if (!literal) return fail();
    i += literal[0].length;
    return JSON.parse(literal[0]) as unknown;
  };
  const data = value('$');
  space();
  if (i !== source.length) fail();
  return { data, positions };
}
