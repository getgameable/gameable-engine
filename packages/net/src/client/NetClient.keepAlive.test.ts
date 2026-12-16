import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { blankInput } from '../server/room/roomTesting.js';
import { createNetClient, type NetClient } from './NetClient.js';
import { NetModule } from './module.js';
import { FakeConnection } from './scriptedNet.js';

const clients: NetClient[] = [];
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  for (const net of clients) net.leave();
  clients.length = 0;
  vi.useRealTimers();
});

function client() {
  const connection = new FakeConnection();
  const net = createNetClient(connection, { now: () => Date.now() });
  clients.push(net);
  net.start();
  const welcome = (): void => {
    connection.text({
      t: 'welcome',
      player: 0,
      entity: 0,
      secret: 's',
      frame: 0,
      snapshot: { frame: 0, entities: [] },
      players: [],
    });
  };
  return { net, connection, welcome };
}

it('pings every 10 s without fixed steps, only after joining, with one timer per welcome', () => {
  const { net, connection, welcome } = client();
  vi.advanceTimersByTime(30_000);
  expect(connection.texts).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
  welcome();
  welcome();
  expect(vi.getTimerCount()).toBe(1);
  vi.advanceTimersByTime(9_999);
  expect(connection.texts).toEqual([]);
  vi.advanceTimersByTime(20_001);
  expect(connection.texts.map((text) => (JSON.parse(text) as { t: string }).t)).toEqual([
    'ping',
    'ping',
    'ping',
  ]);
  expect(net.stats.inputsSent).toBe(0);
});

it('adds no keep-alive traffic while input frames flow', () => {
  const { net, connection, welcome } = client();
  welcome();
  const input = blankInput();
  for (let seq = 1; seq <= 35; seq += 1) {
    net.sendInput(seq, input);
    vi.advanceTimersByTime(1_000);
  }
  expect(connection.inputs).toHaveLength(35);
  expect(connection.texts).toEqual([]);
  vi.advanceTimersByTime(5_000);
  expect(connection.texts).toHaveLength(1);
});

it.each(['message', 'look', 'release', 'ping'] as const)(
  'counts a recent %s send toward the 5 s quiet window',
  (kind) => {
    const { net, connection, welcome } = client();
    welcome();
    vi.advanceTimersByTime(6_000);
    if (kind === 'message') net.send('ready', null);
    if (kind === 'look') net.setLook(undefined);
    if (kind === 'release') net.releaseInput();
    if (kind === 'ping') net.ping();
    const count = connection.texts.length;
    vi.advanceTimersByTime(4_000);
    expect(connection.texts).toHaveLength(count);
    vi.advanceTimersByTime(10_000);
    expect(connection.texts).toHaveLength(count + 1);
  },
);

it.each(['leave', 'close', 'dispose', 'reconnect'] as const)('stops the timer on %s', (kind) => {
  const { net, connection, welcome } = client();
  welcome();
  if (kind === 'leave') net.leave();
  if (kind === 'close') connection.events?.onState('closed', 'idle');
  if (kind === 'dispose') new NetModule(net, 2_000).dispose();
  if (kind === 'reconnect') connection.reconnect('lost');
  expect(vi.getTimerCount()).toBe(0);
  vi.advanceTimersByTime(30_000);
  expect(connection.texts).toEqual([]);
  if (kind === 'reconnect') {
    welcome();
    vi.advanceTimersByTime(10_000);
    expect(connection.texts).toHaveLength(1);
  }
});
