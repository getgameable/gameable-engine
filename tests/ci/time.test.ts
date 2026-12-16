import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const timer = fileURLToPath(new URL('../../tools/ci-time.mjs', import.meta.url));
const run = (...args: string[]) =>
  spawnSync(process.execPath, [timer, ...args], { encoding: 'utf8', timeout: 10_000 });

describe('ci-time', () => {
  it('prints exactly one duration line with a valid label and one decimal', () => {
    const result = run('Test.npm-ci_1', '--', process.execPath, '-e', '');
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.split('\n')).toHaveLength(2);
    expect(result.stdout).toMatch(/^ci-duration stage=Test\.npm-ci_1 seconds=\d+\.\d status=0\n$/);
  });

  it('inherits child stdout and stderr and keeps arguments literal', () => {
    const argument = 'spaces "quotes" $HOME; $(echo injected) & |';
    const result = run(
      'output',
      '--',
      process.execPath,
      '-e',
      'console.log(process.argv[1]); console.error("child stderr")',
      argument,
    );
    expect(result.status).toBe(0);
    expect(result.stdout.startsWith(`${argument}\n`)).toBe(true);
    expect(result.stdout.slice(argument.length + 1)).toMatch(
      /^ci-duration stage=output seconds=\d+\.\d status=0\n$/,
    );
    expect(result.stderr).toBe('child stderr\n');
  });

  it('propagates a non-zero exit code', () => {
    const result = run('failure', '--', process.execPath, '-e', 'process.exit(23)');
    expect(result.status).toBe(23);
    expect(result.stdout).toMatch(/^ci-duration stage=failure seconds=\d+\.\d status=23\n$/);
  });

  it('measures time spent in the child', () => {
    const result = run('elapsed', '--', process.execPath, '-e', 'setTimeout(() => {}, 250)');
    expect(result.status).toBe(0);
    const seconds = /^ci-duration stage=elapsed seconds=(\d+\.\d) status=0\n$/.exec(result.stdout);
    expect(seconds).not.toBeNull();
    expect(Number(seconds?.[1])).toBeGreaterThanOrEqual(0.2);
  });

  it.skipIf(process.platform !== 'win32')('runs npm on Windows without a shell', () => {
    const result = run('npm', '--', 'npm', '--version');
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(
      /^\d+\.\d+\.\d+\r?\nci-duration stage=npm seconds=\d+\.\d status=0\n$/,
    );
  });

  it('reports a spawn failure and exits 127', () => {
    const result = run(
      'missing',
      '--',
      fileURLToPath(new URL('./no-such-command', import.meta.url)),
    );
    expect(result.status).toBe(127);
    expect(result.stdout).toMatch(
      /^ci-duration stage=missing seconds=\d+\.\d status=spawn-error\n$/,
    );
  });

  it.skipIf(process.platform === 'win32')('reports a signal and exits 1', () => {
    const result = run(
      'signal',
      '--',
      process.execPath,
      '-e',
      'process.kill(process.pid, "SIGTERM")',
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toMatch(/^ci-duration stage=signal seconds=\d+\.\d status=SIGTERM\n$/);
  });

  it.each(['', 'bad label', 'bad\nlabel', 'bad\n', 'bad\r', 'bad;label', 'bad/label', 'é'])(
    'rejects invalid label %j before spawning',
    (label) => {
      const result = run(label, '--', process.execPath, '-e', 'console.log("should not run")');
      expect(result.status).toBe(2);
      expect(result.stdout).toBe('');
      expect(result.stderr).toBe('usage: node tools/ci-time.mjs <label> -- <command> [args...]\n');
    },
  );

  it.each([
    { args: [] },
    { args: ['valid'] },
    { args: ['valid', '--'] },
    { args: ['valid', 'wrong', process.execPath] },
  ])('rejects malformed usage $args', ({ args }) => {
    const result = run(...args);
    expect(result.status).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('usage: node tools/ci-time.mjs <label> -- <command> [args...]\n');
  });
});
