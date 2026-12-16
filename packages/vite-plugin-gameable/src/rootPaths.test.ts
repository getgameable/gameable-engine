import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { gameable } from './plugin';
import type { GameableOptions } from './config';
import { reportRootPaths, type SiteBundle } from './rootPaths';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture(files: Record<string, string> = {}): string {
  const scratch = join(tmpdir(), 'rootplug');
  mkdirSync(scratch, { recursive: true });
  const root = mkdtempSync(join(scratch, 'check-'));
  roots.push(root);
  for (const [file, contents] of Object.entries(files)) {
    mkdirSync(join(root, file, '..'), { recursive: true });
    writeFileSync(join(root, file), contents);
  }
  return root;
}

function chunk(code: string, fileName = 'assets/index-abc.js'): SiteBundle {
  return { [fileName]: { type: 'chunk', fileName, code } };
}

function asset(fileName: string, source: string | Uint8Array): SiteBundle {
  return { [fileName]: { type: 'asset', fileName, source } };
}

function run(
  root: string,
  bundle: SiteBundle,
  options: GameableOptions = { rootPaths: 'warn' },
  publicDir: string | false = join(root, 'public'),
  base = './',
) {
  const plugin = gameable(options);
  plugin.configResolved?.({ root, publicDir, base });
  const warn = vi.fn<(warning: { code: string; message: string }) => void>();
  const error = (d: { code: string; message: string }): never => {
    throw Object.assign(new Error(d.message), { code: d.code });
  };
  plugin.writeBundle?.call({ warn, error }, {}, bundle);
  const report = JSON.parse(readFileSync(join(root, '.gameable/root-paths.json'), 'utf8')) as {
    version: number;
    findings: { value: string; file: string; site: string }[];
  };
  return { warn, report };
}

describe('root-absolute build addresses', () => {
  it('error mode throws GAMEABLE_ROOT_PATH when fetch("/worlds/x/") matches a published file', () => {
    const root = fixture({ 'public/worlds/x/world.json': '{}' });
    const report = (d: { code: string; message: string }): never => {
      throw Object.assign(new Error(d.message), { code: d.code });
    };
    expect(() => {
      reportRootPaths(root, join(root, 'public'), chunk('fetch("/worlds/x/")'), 'error', report);
    }).toThrow(expect.objectContaining({ code: 'GAMEABLE_ROOT_PATH' }));
    expect(JSON.parse(readFileSync(join(root, '.gameable/root-paths.json'), 'utf8'))).toEqual({
      version: 1,
      findings: [{ value: '/worlds/x/', file: 'assets/index-abc.js', site: 'worlds/x/world.json' }],
    });
  });

  it('default mode is error for a relative base', () => {
    const root = fixture({ 'public/worlds/x/world.json': '{}' });
    expect(() => run(root, chunk('fetch("/worlds/x/")'), {})).toThrow(
      expect.objectContaining({ code: 'GAMEABLE_ROOT_PATH' }),
    );
  });

  it.each(['/', '/play/demo/', 'https://cdn.example/g/'])(
    'default mode only warns for the absolute base %s',
    (base) => {
      const root = fixture({ 'public/worlds/x/world.json': '{}' });
      const { report, warn } = run(
        root,
        chunk('fetch("/worlds/x/")'),
        {},
        join(root, 'public'),
        base,
      );
      expect(report.findings).toHaveLength(1);
      expect(warn).toHaveBeenCalledOnce();
    },
  );

  it('explicit error mode fails even with an absolute base', () => {
    const root = fixture({ 'public/worlds/x/world.json': '{}' });
    expect(() =>
      run(root, chunk('fetch("/worlds/x/")'), { rootPaths: 'error' }, join(root, 'public'), '/'),
    ).toThrow(expect.objectContaining({ code: 'GAMEABLE_ROOT_PATH' }));
  });

  it('warn mode still writes .gameable/root-paths.json and does not throw', () => {
    const root = fixture({ 'public/worlds/x/world.json': '{}' });
    const { report, warn } = run(root, chunk('fetch("/worlds/x/")'), { rootPaths: 'warn' });
    expect(report.findings).toHaveLength(1);
    expect(warn.mock.calls[0][0].message).toContain('write it without the leading slash');
    expect(warn.mock.calls[0][0].message).toContain("rootPaths: 'warn' in the gameable() options");
  });

  it('reports JS literals and template heads, CSS urls and HTML attributes against public files', () => {
    const root = fixture({
      'public/worlds/dungeon/world.json': '{}',
      'public/sounds/hit.mp3': '',
      'public/pictures/a b.png': '',
    });
    const bundle = {
      ...chunk(
        'fetch(\'/worlds/dungeon/\'); const a = "/sounds/hit.mp3?q=1#hit"; const b = `/worlds/${id}/world.json`;',
      ),
      ...asset(
        'assets/style.css',
        'a{background:url(/pictures/a%20b.png)}b{background:url("/sounds/hit.mp3")}',
      ),
      ...asset(
        'index.html',
        '<img src="/pictures/a%20b.png"><a href=\'/worlds/dungeon/\'>go</a><video poster=/pictures/a%20b.png>',
      ),
    };
    const { warn, report } = run(root, bundle);
    expect(report).toEqual({
      version: 1,
      findings: [
        {
          value: '/worlds/dungeon/',
          file: 'assets/index-abc.js',
          site: 'worlds/dungeon/world.json',
        },
        { value: '/sounds/hit.mp3?q=1#hit', file: 'assets/index-abc.js', site: 'sounds/hit.mp3' },
        { value: '/worlds/', file: 'assets/index-abc.js', site: 'worlds/dungeon/world.json' },
        { value: '/pictures/a%20b.png', file: 'assets/style.css', site: 'pictures/a b.png' },
        { value: '/sounds/hit.mp3', file: 'assets/style.css', site: 'sounds/hit.mp3' },
        { value: '/pictures/a%20b.png', file: 'index.html', site: 'pictures/a b.png' },
        { value: '/worlds/dungeon/', file: 'index.html', site: 'worlds/dungeon/world.json' },
      ],
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0].code).toBe('GAMEABLE_ROOT_PATH');
    expect(warn.mock.calls[0][0].message).toContain('7 file addresses');
    expect(existsSync(join(root, 'dist/.gameable/root-paths.json'))).toBe(false);
  });

  it('remote, protocol-relative, data: and blob: addresses are never findings', () => {
    const root = fixture(
      Object.fromEntries(
        [
          'services/rooms',
          'companion/x',
          'api/x',
          'local/x',
          'src/main.ts',
          'worlds/a/world.json',
        ].map((file) => [`public/${file}`, '']),
      ),
    );
    const { warn, report } = run(
      root,
      chunk(`const paths = [
      '/services/rooms', '/companion/x', '/api/x', '/local/x', '//cdn.x/a',
      'https://x/worlds/a/', 'http://x/worlds/a/', '//host/worlds/a/', 'data:/worlds/a/', 'blob:/worlds/a/',
      'worlds/a/', '/x', './assets/index-a.js', '/src/main.ts', '/%61pi/x', '/%2fcdn.x/a', '/bad%ZZ'
    ];`),
    );
    expect(report).toEqual({ version: 1, findings: [] });
    expect(warn).not.toHaveBeenCalled();
  });

  it('matches emitted files, folder boundaries, encoded paths and escaped slashes', () => {
    const root = fixture();
    const { report } = run(root, {
      ...chunk(String.raw`const a = ["\/images\/a.png", '/images', '/imag', '/images/a.png#v'];`),
      ...asset('images/a.png', new Uint8Array()),
    });
    expect(report.findings.map((finding) => finding.value)).toEqual([
      '/images/a.png',
      '/images',
      '/images/a.png#v',
    ]);
  });

  it('skips comments, common regex literals, sourcemaps and non-text assets', () => {
    const root = fixture({ 'public/a.png': '' });
    const { report } = run(root, {
      ...chunk(String.raw`
        // '/a.png'
        /* "/a.png" */
        /["']\/a.png/.test(input);
        const re = /["']/a;
        const re2 = /["']\/a.png/;
        function check() { return /["']\/a.png/; }
      `),
      ...asset('style.css', '/*url(/a.png)*/'),
      ...asset('index.html', '<!--<img src="/a.png">-->'),
      ...asset('assets/index.js.map', '"/a.png"'),
      ...asset('data.bin', '"/a.png"'),
    });
    expect(report.findings).toEqual([]);
  });

  it('keeps interpolation syntax literal inside quoted JS strings', () => {
    const root = fixture({ 'public/worlds/${id}.json': '' });
    expect(run(root, chunk("fetch('/worlds/${id}.json')")).report.findings).toEqual([
      { value: '/worlds/${id}.json', file: 'assets/index-abc.js', site: 'worlds/${id}.json' },
    ]);
  });

  it('ignores source-map addresses even if a map is emitted', () => {
    const root = fixture();
    expect(
      run(root, { ...chunk('fetch("/a.js.map")'), ...asset('a.js.map', '{}') }).report.findings,
    ).toEqual([]);
  });

  it('uses the resolved publicDir and supports publicDir: false', () => {
    const root = fixture({ 'static/a.png': '' });
    const bundle = chunk('fetch("/a.png")');
    expect(
      run(root, bundle, { rootPaths: 'warn' }, join(root, 'static')).report.findings,
    ).toHaveLength(1);
    expect(run(root, bundle, {}, false).report.findings).toEqual([]);
  });

  it('rewrites stale findings after a clean build and when scanning is off', () => {
    const root = fixture({ 'public/a.png': '' });
    expect(run(root, chunk('fetch("/a.png")')).report.findings).toHaveLength(1);
    expect(run(root, chunk('fetch("a.png")')).report).toEqual({ version: 1, findings: [] });
    run(root, chunk('fetch("/a.png")'));
    const { report, warn } = run(root, chunk('fetch("/a.png")'), { rootPaths: 'off' });
    expect(report).toEqual({ version: 1, findings: [] });
    expect(warn).not.toHaveBeenCalled();
  });

  it('caps the report at 200 and warning examples at 10, retaining the total count', () => {
    const root = fixture();
    const files = Object.fromEntries(
      Array.from({ length: 205 }, (_, i) => Object.entries(asset(`a${String(i)}.png`, ''))[0]),
    );
    const { report, warn } = run(root, {
      ...files,
      ...chunk(Array.from({ length: 205 }, (_, i) => `fetch('/a${String(i)}.png');`).join('')),
    });
    expect(report.findings).toHaveLength(200);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0].message).toContain('205 file addresses');
    expect(warn.mock.calls[0][0].message).toContain('/a9.png, ...');
    expect(warn.mock.calls[0][0].message).not.toContain('/a10.png');
  });

  it('skips text larger than 20 MB and decodes byte-backed text assets', () => {
    const root = fixture({ 'public/a.png': '' });
    const { report } = run(root, {
      ...chunk(' '.repeat(20 * 1024 * 1024) + 'fetch("/a.png")'),
      ...asset('index.html', Buffer.from('<img src="/a.png">')),
    });
    expect(report.findings).toEqual([{ value: '/a.png', file: 'index.html', site: 'a.png' }]);
  });

  it.each(['warn', 'error', undefined] as const)(
    'checks a real relative-base Vite build (rootPaths: %s)',
    async (rootPaths) => {
      const root = fixture({
        'index.html': '<script type="module" src="/src/main.js"></script><img src="/a.svg">',
        'src/main.js': 'import "./style.css"; fetch("/worlds/a/");',
        'src/style.css': 'body{background:url(/a.svg)}',
        'public/a.svg': '<svg/>',
        'public/worlds/a/world.json': '{}',
      });
      const result = build({
        root,
        configFile: false,
        base: './',
        logLevel: 'silent',
        // check: 'off' keeps the source checker's GAMEABLE_RAW_ROOT_URL out of the way: this
        // test is about the scan of the built output.
        plugins: [gameable({ mode: 'direct', rootPaths, check: 'off', runtime: false })],
      });
      if (rootPaths === 'warn') await result;
      else await expect(result).rejects.toThrow(/file addresses start with '\/'/);
      const report = JSON.parse(readFileSync(join(root, '.gameable/root-paths.json'), 'utf8')) as {
        findings: { value: string }[];
      };
      // Vite rewrites its HTML and CSS asset URLs relative to the game folder.
      expect(report.findings.map((finding) => finding.value)).toEqual(['/worlds/a/']);
      expect(readFileSync(join(root, 'dist/index.html'), 'utf8')).toContain('./a.svg');
    },
    60_000,
  );
});
