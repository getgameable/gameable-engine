/**
 * Match manifest-relative file globs (*, **, ? and character classes).
 *
 * @param path POSIX path relative to the manifest folder.
 * @param patterns Manifest include or exclude patterns.
 * @returns Whether any pattern matches the complete path.
 * @example matchesAssetGlob('media/a.png', ['media/**']); // true
 */
export function matchesAssetGlob(path: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => {
    let expression = '';
    pattern = pattern.replace(/^\.\//, '');
    for (let i = 0; i < pattern.length; i++) {
      const char = pattern[i];
      if (char === '*') {
        if (pattern[i + 1] === '*') {
          i++;
          if (pattern[i + 1] === '/') {
            expression += '(?:.*/)?';
            i++;
          } else expression += '.*';
        } else expression += '[^/]*';
      } else if (char === '?') expression += '[^/]';
      else if (char === '[' && pattern.indexOf(']', i + 1) > i + 1) {
        const end = pattern.indexOf(']', i + 1);
        expression += pattern.slice(i, end + 1).replace(/^\[!/, '[^');
        i = end;
      } else expression += char.replace(/[\\^$+?.()|{}[\]]/g, '\\$&');
    }
    return new RegExp(`^${expression}$`).test(path.replace(/^\.\//, ''));
  });
}

/**
 * Convert a page-visible public file path to the manifest's relative disk path.
 *
 * @param manifestFile Project-relative manifest name.
 * @param url Local public URL.
 * @returns Normalized POSIX path relative to the manifest folder.
 * @example manifestRelativePath('src/assets.json', '/media/a.png'); // ../public/media/a.png
 */
export function manifestRelativePath(manifestFile: string, url: string): string {
  const normalize = (path: string): string[] => {
    const out: string[] = [];
    for (const part of path.split('/')) {
      if (part === '..') out.pop();
      else if (part && part !== '.') out.push(part);
    }
    return out;
  };
  const from = normalize(manifestFile).slice(0, -1);
  let path = url.split(/[?#]/, 1)[0];
  try {
    path = decodeURIComponent(path);
  } catch {
    // A local filename may contain a literal percent sign.
  }
  const to = normalize(`public/${path.replace(/^\//, '')}`);
  while (from.length && from[0] === to[0]) {
    from.shift();
    to.shift();
  }
  return '../'.repeat(from.length) + to.join('/');
}

/**
 * Collect file references, resolving rig paths beside their visual source.
 *
 * @param entry Manifest entry record.
 * @param base Manifest base URL.
 * @returns Local or remote file addresses for exclusion checks.
 * @example assetFileReferences({ src: '/hero/body.glb', rig: { pack: 'rig.bin' } }, '/');
 */
export function assetFileReferences(entry: Record<string, unknown>, base: string): string[] {
  const absolute = (path: string): boolean => /^(?:[a-z][a-z0-9+.-]*:|\/|@)/i.test(path);
  const join = (base: string, path: string): string =>
    absolute(path) ? path : `${base.replace(/\/$/, '')}/${path}`;
  const src = typeof entry.src === 'string' ? join(base, entry.src) : '';
  const paths: string[] = [];
  const visit = (value: unknown, anchor: string): void => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return;
    for (const [key, item] of Object.entries(value)) {
      if (
        [
          'src',
          'poster',
          'bakedLighting',
          'shadowSources',
          'lightProbes',
          'pack',
          'light',
          'motion',
          'arkitMap',
        ].includes(key) &&
        typeof item === 'string'
      )
        paths.push(join(anchor, item));
      else if (key === 'clips' && Array.isArray(item))
        for (const path of item) {
          if (typeof path === 'string') paths.push(join(anchor, path));
        }
      else if (item && typeof item === 'object')
        visit(item, key === 'rig' ? src.slice(0, src.lastIndexOf('/')) : anchor);
    }
  };
  visit(entry, base);
  return paths;
}
