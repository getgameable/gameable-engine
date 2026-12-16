import { tokenize, type Token } from './lexer';

import { ASSET_REFERENCES, ACTOR_DECLARATIONS, importAliases } from './calls';

/**
 * A statically discovered asset argument; an absent id means a computed value.
 *
 * @example const ref: Reference = { offset: 8, id: "sword" };
 */
export interface Reference {
  offset: number;
  id?: string;
}

/**
 * Find the token after a balanced expression or a single token.
 *
 * @example end(tokenize('(name)'), 0); // 3
 * @param tokens Source tokens.
 * @param start First token of the expression.
 * @returns Exclusive end token index.
 */
export function end(tokens: Token[], start: number): number {
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const close = pairs[tokens[start]?.text];
  if (!close) return start + 1;
  let i = start + 1;
  while (i < tokens.length && tokens[i].text !== close) i = end(tokens, i);
  return Math.min(i + 1, tokens.length);
}
/**
 * Split a token range at separators outside nested expressions.
 *
 * @example parts(tokenize('a,b'), 0, 3);
 * @param tokens Source tokens.
 * @param start First token to split.
 * @param stop Exclusive end token index.
 * @param separator Top-level separator token.
 * @returns Non-empty token ranges.
 */
export function parts(
  tokens: Token[],
  start: number,
  stop: number,
  separator = ',',
): [number, number][] {
  const out: [number, number][] = [];
  let first = start;
  for (let i = start; i < stop;) {
    if (tokens[i].text === separator) {
      if (first < i) out.push([first, i]);
      first = ++i;
    } else i = end(tokens, i);
  }
  if (first < stop) out.push([first, stop]);
  return out;
}
/**
 * Collect a literal id or a computed reference from an argument.
 *
 * @example reference(tokenize("'sword'"), 0, 1, false, []);
 * @param tokens Source tokens.
 * @param start First argument token.
 * @param stop Exclusive argument end.
 * @param arrays Whether literal lists contain asset ids.
 * @param out Destination for discovered references.
 */
function reference(
  tokens: Token[],
  start: number,
  stop: number,
  arrays: boolean,
  out: Reference[],
): void {
  const token = tokens.at(start);
  if (!token || token.text === 'undefined' || token.text === 'null' || /^\d+$/.test(token.text))
    return;
  if (arrays && token.text === '[' && end(tokens, start) === stop) {
    for (const [a, b] of parts(tokens, start + 1, stop - 1)) reference(tokens, a, b, false, out);
  } else
    out.push({
      offset: token.offset,
      id: token.kind === 'string' && stop === start + 1 ? token.value : undefined,
    });
}
/**
 * Collect asset-bearing fields from a declarative object.
 *
 * @example fields(tokenize("{asset:'sword'}"), 0, 5, ['asset'], false, []);
 * @param tokens Source tokens.
 * @param start First object token.
 * @param stop Exclusive object end.
 * @param paths Asset field paths.
 * @param arrays Whether fields can contain literal lists.
 * @param out Destination for discovered references.
 */
function fields(
  tokens: Token[],
  start: number,
  stop: number,
  paths: readonly string[],
  arrays: boolean,
  out: Reference[],
): void {
  if (tokens[start]?.text !== '{') return;
  for (const [a, b] of parts(tokens, start + 1, stop - 1)) {
    if (tokens[a + 1]?.text !== ':') continue;
    const key = tokens[a].value ?? tokens[a].text;
    for (const path of paths) {
      if (path === key) reference(tokens, a + 2, b, arrays, out);
      else if (path.startsWith(`${key}.`))
        fields(tokens, a + 2, b, [path.slice(key.length + 1)], false, out);
    }
  }
}

/**
 * Find SDK asset references and actor declarations without loading source.
 *
 * @example inspectCode("defineActor('Guard', {}); assetId('sword');");
 * @param source Untrusted game source text.
 * @returns Asset references and custom class names.
 */
export function inspectCode(source: string): { references: Reference[]; classes: string[] } {
  const tokens = tokenize(source);
  const references: Reference[] = [];
  const aliases = importAliases(tokens);
  const classes: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].kind !== 'word') continue;
    let after = i + 1;
    // Optional generic type arguments on defineActor/prefab, etc.
    if (tokens[after]?.text === '<') {
      let depth = 1;
      after++;
      while (after < tokens.length && depth) {
        if (tokens[after].text === '<') depth++;
        if (tokens[after].text === '>') depth--;
        after++;
      }
    }
    if (tokens[after]?.text !== '(') continue;
    const call = aliases.get(tokens[i].text) ?? tokens[i].text;
    const qualified =
      tokens[i - 1]?.text === '.'
        ? `${aliases.get(tokens[i - 2]?.text) ?? tokens[i - 2]?.text}.${call}`
        : call;
    const args = parts(tokens, after + 1, end(tokens, after) - 1);
    if (ACTOR_DECLARATIONS.includes(call)) {
      const first = args.at(0);
      if (first && first[1] === first[0] + 1 && tokens[first[0]].kind === 'string')
        classes.push(tokens[first[0]].value ?? '');
    }
    const rule = ASSET_REFERENCES.find((rule) => rule.call === qualified || rule.call === call);
    if (!rule) continue;
    if ('fields' in rule) {
      const first = args.at(0);
      if (first) fields(tokens, ...first, rule.fields, 'array' in rule, references);
    } else {
      const arg = args.at(rule.argument);
      if (arg) reference(tokens, ...arg, 'array' in rule, references);
    }
  }
  return { references, classes };
}
