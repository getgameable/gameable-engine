import { tokenize } from './lexer';
import { location, type GameDiagnostic } from './types';

const rawRoot = (value: string): boolean =>
  value.startsWith('/') &&
  !value.startsWith('//') &&
  !/^\/(?:services|companion|api|local)(?:\/|[?#]|$)/.test(value);

/**
 * Find literal browser URLs that bypass the game's root.
 *
 * @param file Source file name.
 * @param source Game source, never executed.
 * @returns Root URL diagnostics with source locations.
 * @example checkUrls('src/page.ts', "fetch('/worlds/x')");
 */
export function checkUrls(file: string, source: string): GameDiagnostic[] {
  const out: GameDiagnostic[] = [];
  const report = (value: string, offset: number): void => {
    if (rawRoot(value))
      out.push({
        file,
        ...location(source, offset),
        severity: 'error',
        code: 'GAMEABLE_RAW_ROOT_URL',
        message: "write game:x (the game folder) instead of a leading '/'",
      });
  };
  // Stylesheets are rewritten by Vite against the build's base; only addresses built in
  // game code (fetch, new URL, image src, url() inside a string) reach the browser as written.
  if (file.endsWith('.css')) return out;
  const css = (text: string, offset: number): void => {
    for (const match of text.matchAll(/\burl\(\s*(?:["']([^"']*)["']|([^\s)]*))\s*\)/gi))
      report(match[1] || match[2] || '', offset + match.index);
  };
  const tokens = tokenize(source);
  const images = new Set(['img', 'image', 'Image']);
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i + 1]?.text !== '=') continue;
    if (
      (tokens[i + 2]?.text === 'new' && tokens[i + 3]?.text === 'Image') ||
      (tokens[i + 2]?.text === 'document' &&
        tokens[i + 3]?.text === '.' &&
        tokens[i + 4]?.text === 'createElement' &&
        tokens[i + 6]?.value === 'img')
    )
      images.add(tokens[i].text);
  }
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    let value = token.value;
    if (token.text === '`') {
      const close = source.indexOf('`', token.offset + 1);
      const text = source.slice(token.offset + 1, close);
      if (close >= 0 && !text.includes('${') && !text.includes('\\')) value = text;
    }
    if (value === undefined) continue;
    const previous = tokens[i - 1]?.text;
    const name = tokens[i - 2]?.text;
    const before = tokens[i - 3]?.text;
    const call =
      previous === '(' &&
      ((name === 'fetch' &&
        (before !== '.' ||
          tokens[i - 4]?.text === 'window' ||
          tokens[i - 4]?.text === 'globalThis')) ||
        (name === 'URL' && before === 'new')) &&
      [',', ')'].includes(tokens[i + 1]?.text);
    const imageMember =
      before === '.' &&
      (images.has(tokens[i - 4]?.text) ||
        (tokens[i - 4]?.text === ')' &&
          tokens[i - 5]?.text === '(' &&
          tokens[i - 6]?.text === 'Image' &&
          tokens[i - 7]?.text === 'new'));
    const tag = (at: number): boolean => {
      for (let j = at; j >= 0; j--) {
        if (tokens[j].text === '>') return false;
        if (tokens[j].text === '<') return tokens[j + 1]?.text === 'img';
      }
      return false;
    };
    const assignment =
      previous === '=' &&
      name === 'src' &&
      (imageMember || tag(i - 3)) &&
      !['+', '?', '.'].includes(tokens[i + 1]?.text);
    const jsx =
      previous === '{' &&
      name === '=' &&
      before === 'src' &&
      tokens[i + 1]?.text === '}' &&
      tag(i - 4);
    if (call || assignment || jsx) report(value, token.offset);
    css(value, token.offset);
  }
  return out;
}
