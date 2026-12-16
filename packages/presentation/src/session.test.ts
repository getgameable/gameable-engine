import { expect, it, vi } from 'vitest';
import { createSessionLifetime } from './sessionLifetime.js';
import { model } from './testing.js';
import { createSession, runSessions } from './session.js';

it('awaits reverse cleanup through two starts and leaves, then stops', async () => {
  const events: string[] = [];
  let starts = 0;
  await runSessions({
    choose: () => Promise.resolve(++starts <= 2 ? starts : undefined),
    boot: (intent, session) => {
      events.push(`start${String(intent)}`);
      session.use(async () => {
        await Promise.resolve();
        events.push(`engine${String(intent)}`);
      });
      session.use(() => {
        events.push(`ui${String(intent)}`);
      });
      return Promise.resolve('menu');
    },
    failed: () => Promise.resolve('stop'),
  });
  expect(events).toEqual(['start1', 'ui1', 'engine1', 'start2', 'ui2', 'engine2']);
});
it('cleans partial boot before reporting failure and allows retry', async () => {
  const events: string[] = [];
  let attempts = 0;
  await runSessions({
    choose: () => Promise.resolve(++attempts <= 2 ? attempts : undefined),
    boot: (intent, session) => {
      session.use(async () => {
        await Promise.resolve();
        events.push(`disposed${String(intent)}`);
      });
      if (intent === 1) throw new Error('bind failed');
      events.push('second');
      return Promise.resolve('menu');
    },
    failed: () => {
      events.push('failure');
      return Promise.resolve('menu');
    },
  });
  expect(events).toEqual(['disposed1', 'failure', 'second', 'disposed2']);
});
it('rejoins with the same intent only after disposal', async () => {
  const intent = { code: 'ABCD', version: '1.2.3' };
  let count = 0;
  const choose = vi.fn(() => Promise.resolve(intent));
  const disposed = vi.fn();
  await runSessions({
    choose,
    initial: intent,
    boot: (value, session) => {
      expect(value).toBe(intent);
      expect(disposed).toHaveBeenCalledTimes(count);
      session.use(disposed);
      return Promise.resolve(++count === 1 ? 'rejoin' : 'stop');
    },
    failed: () => Promise.resolve('stop'),
  });
  expect(choose).not.toHaveBeenCalled();
  expect(disposed).toHaveBeenCalledTimes(2);
});
it('disposes once, drains after failures and rejects additions after disposal', async () => {
  const session = createSession();
  const final = vi.fn();
  session.use(final);
  session.use(() => {
    throw new Error('cleanup');
  });
  const first = session.dispose();
  expect(session.dispose()).toBe(first);
  await expect(first).rejects.toThrow('Session cleanup failed');
  expect(final).toHaveBeenCalledOnce();
  expect(() => {
    session.use(final);
  }).toThrow('disposing');
});

it('is safe when a cleanup calls dispose again synchronously', async () => {
  const session = createSession();
  const cleanup = vi.fn(() => {
    void session.dispose();
  });
  session.use(cleanup);
  await session.dispose();
  expect(cleanup).toHaveBeenCalledOnce();
});

it('allows absent bridge entries at the round barrier but waits for local readiness', () => {
  const send = vi.fn(() => true);
  const lifetime = createSessionLifetime({ character: () => 'missing', send, timeoutSeconds: 90 });
  const race = model();
  lifetime.frame(race);
  expect(lifetime.character(race)).toBe('loading');
  lifetime.ready();
  expect(send).not.toHaveBeenCalled();
  race.phase = 'loading';
  race.roster[0].ready = true;
  lifetime.frame(race);
  expect(send).toHaveBeenCalledWith('race-loaded', { round: 1 });
  lifetime.dispose();
});
it('restarts a reused entity timeout and waits for its replacement before Loaded', () => {
  let now = 0;
  let state: 'loading' | 'failed' | 'ready' = 'loading';
  const send = vi.fn(() => true);
  const lifetime = createSessionLifetime({
    character: () => state,
    send,
    timeoutSeconds: 90,
    now: () => now,
  });
  const race = model();
  lifetime.frame(race);
  expect(lifetime.character(race)).toBe('loading');
  now = 90_000;
  expect(lifetime.character(race)).toBe('failed');
  lifetime.reset(7);
  race.phase = 'loading';
  race.roster[0].ready = true;
  lifetime.frame(race);
  expect(send).not.toHaveBeenCalled();
  state = 'ready';
  lifetime.frame(race);
  lifetime.frame(race);
  expect(send).toHaveBeenCalledTimes(1);
  expect(lifetime.character(race)).toBe('ready');
  lifetime.dispose();
});
