import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { build, buildSync } from 'esbuild';

/**
 * A discovered export; file is relative to the game root.
 *
 * @example const test: DiscoveredGameTest = { file: 'src/smoke.gametest.ts', name: 'test_smoke' };
 */
export interface DiscoveredGameTest {
  file: string;
  name: string;
}
/**
 * Results; load/compile errors reject instead.
 *
 * @example const result: GameTestResult = { passed: 1, failed: [] };
 */
export interface GameTestResult {
  passed: number;
  failed: (DiscoveredGameTest & { message: string })[];
}

/**
 * List source test files without following directory entries that are symlinks.
 *
 * @param root Game directory.
 * @returns Sorted root-relative test files.
 */
function testFiles(root: string): string[] {
  const files: string[] = [];
  /**
   * Visit a source directory.
   *
   * @param dir Root-relative directory.
   */
  function walk(dir: string): void {
    if (!existsSync(join(root, dir))) return;
    for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory() && entry.name !== 'node_modules') walk(path);
      else if (entry.isFile() && entry.name.endsWith('.gametest.ts')) files.push(path);
    }
  }
  walk('src');
  return files.sort();
}

/**
 * Discover test_ exports in .gametest.ts files under src, sorted by file and name.
 * Discovery transpiles but never executes authored code; callable exports are validated on load.
 *
 * @param root Game project directory.
 * @returns Test export names and root-relative files.
 * @example const tests = discoverGameTests(process.cwd());
 */
export function discoverGameTests(root: string): DiscoveredGameTest[] {
  const files = testFiles(root);
  return files.flatMap((file) => {
    const result = buildSync({
      entryPoints: [resolve(root, file)],
      write: false,
      metafile: true,
      format: 'esm',
      logLevel: 'silent',
    });
    return Object.values(result.metafile.outputs).flatMap((output) =>
      output.exports
        .filter((name) => name.startsWith('test_'))
        .sort()
        .map((name) => ({ file, name })),
    );
  });
}

/**
 * Find package lookup directories for games stored outside this package tree.
 *
 * @returns Ancestor node_modules directories.
 */
function nodePaths(): string[] {
  const paths: string[] = [];
  let dir = dirname(fileURLToPath(import.meta.url));
  while (dirname(dir) !== dir) {
    paths.push(join(dir, 'node_modules'));
    dir = dirname(dir);
  }
  return paths;
}

/**
 * Locate the browser-safe runtime beside the Node entry in source or built packages.
 *
 * @returns Absolute runtime entry path.
 */
function runtimeEntry(): string {
  const dir = dirname(fileURLToPath(import.meta.url));
  for (const file of [
    'index.ts',
    '../../test-harness/src/index.ts',
    '../src/test.ts',
    'test.js',
    'index.js',
  ]) {
    if (existsSync(join(dir, file))) return join(dir, file);
  }
  throw new Error('Cannot locate gameable/test runtime');
}

/**
 * Run each test in a fresh worker with strict mock assets and a 10 second deadline.
 * Compile/import failures reject; thrown assertions and timeouts are reported as failures.
 *
 * @param root Game project directory.
 * @param options Run options.
 * @param options.filter Optional substring matched against export names.
 * @returns Passed count and failed tests with messages.
 * @example const result = await runGameTests(process.cwd(), { filter: 'door' });
 */
export async function runGameTests(
  root: string,
  options: { filter?: string } = {},
): Promise<GameTestResult> {
  root = resolve(root);
  const tests = discoverGameTests(root).filter((test) => test.name.includes(options.filter ?? ''));
  const result: GameTestResult = { passed: 0, failed: [] };
  // Build every file, even one with no matching exports: import/compile failures are load errors.
  for (const file of testFiles(root)) {
    const bundle = await build({
      stdin: {
        contents: `
        const { parentPort, workerData } = require('node:worker_threads');
        parentPort.on('message', () => {});
        try {
          const { createGameTest } = require(${JSON.stringify(runtimeEntry())});
          const game = require(${JSON.stringify(join(root, 'src/game.ts'))}).default;
          const tests = require(${JSON.stringify(join(root, file))});
          parentPort.postMessage({ loaded: true });
          if (workerData.name === null) { parentPort.postMessage({ done: true }); }
          else {
            const { t, shutdown } = createGameTest(game, workerData.assets);
            Promise.resolve().then(() => {
              if (typeof tests[workerData.name] !== 'function') throw new Error('Test export ' + workerData.name + ' must be a function (received ' + typeof tests[workerData.name] + ')');
              return tests[workerData.name](t);
            }).then(() => { shutdown(); parentPort.postMessage({ done: true }); },
              error => { shutdown(); parentPort.postMessage({ done: true, message: error instanceof Error ? error.message : String(error) }); });
          }
        } catch (error) { parentPort.postMessage({ loadError: error instanceof Error ? error.message : String(error) }); }
      `,
        resolveDir: root,
        sourcefile: 'gameable-test-runner.cjs',
      },
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'node',
      conditions: ['gameable-source'],
      nodePaths: nodePaths(),
      logLevel: 'silent',
    });
    const manifestPath = ['src/assets.json', 'assets.json', 'public/assets.json']
      .map((path) => join(root, path))
      .find(existsSync);
    const manifest = manifestPath
      ? (JSON.parse(readFileSync(manifestPath, 'utf8')) as {
          assets: {
            id: string;
            type?: string;
            tags?: string[];
            collider?: unknown;
            rig?: string;
          }[];
        })
      : { assets: [] };
    const assets = manifest.assets.map((entry) => ({
      name: entry.id,
      kind: entry.type,
      tags: entry.tags,
      hasCollider: !!entry.collider,
      rig: entry.rig,
    }));
    const selected = tests.filter((test) => test.file === file);
    for (const test of selected.length ? selected : [{ file, name: null }]) {
      const message = await new Promise<string | undefined>((resolveTest, reject) => {
        const worker = new Worker(bundle.outputFiles[0].text, {
          eval: true,
          workerData: { name: test.name, assets },
          stdout: true,
          stderr: true,
        });
        worker.stdout.resume();
        worker.stderr.resume();
        let loaded = false;
        let finished = false;
        const finish = (message?: string, loadError = false): void => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          void worker.terminate();
          if (loadError) reject(new Error(`${file}: ${message ?? 'Unknown load error'}`));
          else resolveTest(message);
        };
        const timer = setTimeout(() => {
          finish('Test timed out after 10000 ms', !loaded);
        }, 10_000);
        worker.on(
          'message',
          (value: { loaded?: boolean; done?: boolean; message?: string; loadError?: string }) => {
            if (value.loaded) loaded = true;
            if (value.loadError !== undefined) finish(value.loadError, true);
            if (value.done) finish(value.message);
          },
        );
        worker.on('error', (error: Error) => {
          finish(error.message, !loaded);
        });
        worker.on('exit', (code) => {
          finish(`Test worker exited (${String(code)})`, !loaded);
        });
      });
      if (test.name === null) continue;
      if (message === undefined) result.passed++;
      else result.failed.push({ ...test, name: test.name, message });
    }
  }
  return result;
}
