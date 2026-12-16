import { expect, it } from 'vitest';
import { createMockHost } from '@gameable/test-harness';
import { guard } from './parts';

function throwValue(value: unknown): never {
  throw value;
}

it('guard output includes stack lines', () => {
  const host = createMockHost();
  const err = new TypeError('bad state');
  err.stack = 'TypeError: bad state\n    at update (game.ts:42:3)\n    at tick (runtime.ts:12:5)';
  expect(guard(host, 'update()', throwValue, err)).toBe(false);
  expect(host.log_).toEqual([
    {
      level: 'error',
      msg: 'update() threw: TypeError: bad state\n  at update (game.ts:42:3)\n  at tick (runtime.ts:12:5)',
    },
  ]);
});

it.each([true, false])('limits the stack to eight lines with header=%s', (header) => {
  const host = createMockHost();
  const err = new Error('failure');
  const frames = Array.from({ length: 10 }, (_, i) => `at callback${String(i)} (game.ts:1:1)`);
  err.stack = (header ? ['Error: failure', ...frames] : frames).join('\n');
  guard(host, 'system[0]', throwValue, err);
  expect(host.log_[0].msg).toBe(
    `system[0] threw: Error: failure\n  ${frames.slice(0, 8).join('\n  ')}`,
  );
});

it('logs Errors without a stack and stringifies non-Error throws', () => {
  const host = createMockHost();
  const err = new Error('no stack');
  err.stack = undefined;
  for (const value of [err, 'plain failure', null, 42]) guard(host, 'callback', throwValue, value);
  expect(host.log_.map((line) => line.msg)).toEqual([
    'callback threw: Error: no stack',
    'callback threw: plain failure',
    'callback threw: null',
    'callback threw: 42',
  ]);
});

it('returns true without logging when the callback succeeds', () => {
  const host = createMockHost();
  expect(guard(host, 'callback', () => {}, undefined)).toBe(true);
  expect(host.log_).toEqual([]);
});
