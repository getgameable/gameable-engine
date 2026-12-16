/**
 * A source token with an optional decoded string value.
 *
 * @example const token: Token = { text: "name", offset: 0, kind: "word" };
 */
export interface Token {
  text: string;
  value?: string;
  offset: number;
  kind: 'word' | 'string' | 'other';
}

/**
 * Decode escapes in a JavaScript quoted string without evaluating it.
 *
 * @example unescape('sword'); // sword
 * @param text Quoted literal contents without delimiters.
 * @returns Decoded literal contents.
 */
function unescape(text: string): string {
  return text.replace(
    /\\(?:u\{([\da-fA-F]+)\}|u([\da-fA-F]{4})|x([\da-fA-F]{2})|\r?\n|(.))/gs,
    (_all: string, point: string, unicode: string, hex: string, char: string | undefined) => {
      if (point || unicode || hex) {
        const code = Number.parseInt(point || unicode || hex, 16);
        return code <= 0x10ffff ? String.fromCodePoint(code) : '';
      }
      return (
        (
          { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '0': '\0' } as Partial<
            Record<string, string>
          >
        )[char ?? ''] ??
        char ??
        ''
      );
    },
  );
}

/**
 * Tokenize JavaScript, keeping literal source offsets and skipping comments and templates.
 *
 * @example tokenize("assetId('sword')");
 * @param source JavaScript or TypeScript source text.
 * @returns Tokens with offsets and decoded string values.
 */
export function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const quote = (delimiter: string): void => {
    i++;
    while (i < source.length) {
      if (source[i] === '\\') {
        i += 2;
        continue;
      }
      if (source[i++] === delimiter) break;
    }
  };
  // Skip interpolations too, including nested strings, braces, comments and templates.
  const template = (): void => {
    i++;
    while (i < source.length) {
      if (source[i] === '\\') {
        i += 2;
        continue;
      }
      if (source[i] === '`') {
        i++;
        return;
      }
      if (source[i] === '$' && source[i + 1] === '{') {
        i += 2;
        let depth = 1;
        while (i < source.length && depth) {
          if (source[i] === '`') template();
          else if (source[i] === '"' || source[i] === "'") quote(source[i]);
          else if (comment()) continue;
          else {
            if (source[i] === '{') depth++;
            if (source[i] === '}') depth--;
            i++;
          }
        }
      } else i++;
    }
  };
  const comment = (): boolean => {
    if (source.slice(i, i + 2) === '//') {
      while (i < source.length && source[i] !== '\n') i++;
      return true;
    }
    if (source.slice(i, i + 2) === '/*') {
      const end = source.indexOf('*/', i + 2);
      i = end < 0 ? source.length : end + 2;
      return true;
    }
    return false;
  };
  while (i < source.length) {
    if (/\s/.test(source[i])) {
      i++;
      continue;
    }
    if (comment()) continue;
    const offset = i;
    const char = source[i];
    if (char === '`') {
      template();
      tokens.push({ text: '`', offset, kind: 'other' });
      continue;
    }
    if (char === '"' || char === "'") {
      quote(char);
      tokens.push({
        text: source.slice(offset, i),
        value: unescape(source.slice(offset + 1, i - 1)),
        offset,
        kind: 'string',
      });
      continue;
    }
    // A slash after an expression-start token begins a regular expression, not a call.
    const previous = tokens.at(-1)?.text;
    if (char === '/' && (!previous || /^(?:[=(:,![;{?]|return|throw|=>)$/.test(previous))) {
      i++;
      let bracket = false;
      while (i < source.length && source[i] !== '\n') {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === '[') bracket = true;
        if (source[i] === ']') bracket = false;
        if (source[i++] === '/' && !bracket) break;
      }
      while (/[a-z]/i.test(source[i] ?? '') && i < source.length) i++;
      tokens.push({ text: '/', offset, kind: 'other' });
      continue;
    }
    if (/[\w$]/.test(char)) {
      while (i < source.length && /[\w$]/.test(source[i])) i++;
      tokens.push({ text: source.slice(offset, i), offset, kind: 'word' });
    } else {
      i++;
      tokens.push({ text: char, offset, kind: 'other' });
    }
  }
  return tokens;
}
