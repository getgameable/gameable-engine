import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Minimal final bundle shape shared by Rollup and Rolldown. */
export type SiteBundle = Record<
  string,
  | { type: 'chunk'; fileName: string; code: string }
  | { type: 'asset'; fileName: string; source: string | Uint8Array }
>;

/** One address and a published file proving it belongs to this game. */
interface Finding {
  value: string;
  file: string;
  site: string;
}

/** Reserved host routes; kept in sync with assets/manifest.ts SITE_ROOTS. */
const SITE_ROOTS = new Set(['services', 'companion', 'api', 'local']);
const MAX_BYTES = 20 * 1024 * 1024;

/**
 * Collect public files without reading their contents.
 *
 * @param dir Resolved public directory.
 * @param prefix Relative directory.
 * @returns Forward-slashed site paths.
 */
function publicFiles(dir: string, prefix = ''): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = `${prefix}${entry.name}`;
    return entry.isDirectory()
      ? publicFiles(join(dir, entry.name), `${file}/`)
      : entry.isFile() || entry.isSymbolicLink()
        ? [file]
        : [];
  });
}

/**
 * Extract literal addresses, skipping comments and common regex literals in JS.
 * This is intentionally lexical: it does not infer whether a string reaches a loader.
 *
 * @param text Emitted text.
 * @param extension JS, CSS or HTML.
 * @returns Candidate values in source order.
 */
function addresses(text: string, extension: string): string[] {
  const values: string[] = [];
  if (extension === 'css') {
    const clean = text.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const match of clean.matchAll(/\burl\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)]*))\s*\)/gi)) {
      values.push(match[1] || match[2] || match[3] || '');
    }
  } else if (extension === 'html') {
    const clean = text.replace(/<!--[\s\S]*?-->/g, '');
    for (const tag of clean.matchAll(/<[a-z][^>]*>/gi)) {
      for (const match of tag[0].matchAll(
        /\s(?:src|href|poster)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
      )) {
        values.push(match[1] || match[2] || match[3] || '');
      }
    }
  } else {
    // Consume comments/regexes before strings so quotes inside them are not candidates.
    // Regex recognition covers expression-start punctuation and return/throw/case.
    const tokens =
      /\/\/[^\n\r]*|\/\*[\s\S]*?\*\/|(?<=^|[=(:,[!&|?{};>~]|\breturn\s|\bthrow\s|\bcase\s)\s*\/(?![/*])(?:\\[^\n\r]|\[(?:\\.|[^\]\\\n\r])*\]|[^/\\[\n\r])+\/[a-z]*|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`/g;
    for (const match of text.matchAll(tokens)) {
      const token = match[0];
      if (token[0] !== '"' && token[0] !== "'" && token[0] !== '`') continue;
      const literal = token.slice(1, -1);
      const head = token[0] === '`' ? literal.split('${')[0] : literal;
      // Common emitted slash escapes; arbitrary JS/CSS escape evaluation is out of scope.
      values.push(head.replace(/\\\//g, '/'));
    }
  }
  return values;
}

/**
 * Check final build output and always replace the sandbox's report, even when disabled.
 *
 * @param root Vite root, never the output directory.
 * @param publicDir Resolved public directory, or false.
 * @param bundle Final emitted chunks and assets.
 * @param mode Whether to report errors, warn or skip scanning.
 * @param report Structured diagnostic callback, invoked after writing findings.
 */
export function reportRootPaths(
  root: string,
  publicDir: string | false,
  bundle: SiteBundle,
  mode: 'error' | 'warn' | 'off',
  report: (d: { code: string; message: string }) => void,
): void {
  const findings: Finding[] = [];
  if (mode !== 'off') {
    const sites = [
      ...new Set([
        ...Object.values(bundle).map((entry) => entry.fileName.replaceAll('\\', '/')),
        ...(publicDir === false ? [] : publicFiles(publicDir)),
      ]),
    ].sort();
    // Index exact files and every folder once; lookups stay constant time per candidate.
    const matches = new Map<string, string>();
    for (const site of sites) {
      matches.set(site, site);
      for (let slash = site.indexOf('/'); slash !== -1; slash = site.indexOf('/', slash + 1)) {
        const folder = site.slice(0, slash + 1);
        if (!matches.has(folder)) matches.set(folder, site);
      }
    }
    const seen = new Set<string>();
    for (const entry of Object.values(bundle)) {
      const extension = entry.type === 'chunk' ? 'js' : entry.fileName.split('.').pop();
      if (extension !== 'js' && extension !== 'css' && extension !== 'html') continue;
      const source = entry.type === 'chunk' ? entry.code : entry.source;
      const bytes = typeof source === 'string' ? Buffer.byteLength(source) : source.byteLength;
      if (bytes > MAX_BYTES) continue;
      const text = typeof source === 'string' ? source : Buffer.from(source).toString('utf8');
      for (const value of addresses(text, extension)) {
        if (!value.startsWith('/') || value.startsWith('//')) continue;
        let path: string;
        try {
          path = decodeURIComponent(value.split(/[?#]/, 1)[0].slice(1));
        } catch {
          continue;
        }
        if (!path || path.startsWith('/') || SITE_ROOTS.has(path.split('/')[0])) continue;
        // Source entries and source maps are not published file addresses.
        if ((path.startsWith('src/') && /\.[cm]?[jt]sx?$/.test(path)) || path.endsWith('.map'))
          continue;
        const site = matches.get(path) ?? matches.get(`${path}/`);
        const key = `${entry.fileName}\0${value}`;
        if (site === undefined || seen.has(key)) continue;
        seen.add(key);
        findings.push({ value, file: entry.fileName.replaceAll('\\', '/'), site });
      }
    }
  }
  mkdirSync(join(root, '.gameable'), { recursive: true });
  writeFileSync(
    join(root, '.gameable/root-paths.json'),
    `${JSON.stringify({ version: 1, findings: findings.slice(0, 200) })}\n`,
  );
  if (findings.length > 0) {
    const preview = findings
      .slice(0, 10)
      .map((finding) => finding.value)
      .join(', ');
    report({
      code: 'GAMEABLE_ROOT_PATH',
      message:
        `${String(findings.length)} file addresses start with '/' (${preview}${findings.length > 10 ? ', ...' : ''}). ` +
        "Engine loaders read them from the game's folder, but fetch(), <img> and CSS url() read them " +
        'from the site root and fail once published. Write them without the leading slash.\n' +
        "To fix an address, write it without the leading slash; to opt out, set rootPaths: 'warn' in the gameable() options.",
    });
  }
}
