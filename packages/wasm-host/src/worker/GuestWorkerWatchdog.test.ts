import { Worker } from 'node:worker_threads';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDiagnostics } from '@gameable/core';
import {
  GuestWorkerWatchdog,
  type GuestWorkerPort,
  type GuestWorkerReply,
  type GuestWorkerRequest,
} from './GuestWorkerWatchdog';

class WorkerShim implements GuestWorkerPort {
  onmessage: GuestWorkerPort['onmessage'] = null;
  onerror: GuestWorkerPort['onerror'] = null;
  onmessageerror: GuestWorkerPort['onmessageerror'] = null;
  readonly messages: GuestWorkerRequest[] = [];
  terminate = vi.fn();

  postMessage(message: GuestWorkerRequest): void {
    this.messages.push(message);
  }

  reply(message = this.messages.at(-1)!): void {
    this.onmessage?.({ data: message } as MessageEvent<GuestWorkerReply>);
  }
}

// A real separate thread behind the browser-shaped port. No Node APIs are
// imported by browser code. The handshake proves the infinite loop is running
// before advancing the page's deadline.
function loopingWorker(phase: 'startup' | 'tick') {
  const port = new WorkerShim();
  const node = new Worker(
    `const { parentPort, workerData } = require('node:worker_threads');
     if (workerData === 'startup') {
       parentPort.postMessage('entered');
       while (true) {}
     }
     parentPort.on('message', request => {
       if (request.sequence > 0) {
         parentPort.postMessage('entered');
         while (true) {}
       }
       parentPort.postMessage(request);
     });`,
    { eval: true, workerData: phase },
  );
  const entered = new Promise<void>((resolve) => {
    node.on('message', (reply: GuestWorkerReply | string) => {
      if (reply === 'entered') resolve();
      else port.reply(reply as GuestWorkerReply);
    });
  });
  const exited = new Promise<void>((resolve) =>
    node.once('exit', () => {
      resolve();
    }),
  );
  port.postMessage = (request) => {
    node.postMessage(request);
  };
  port.terminate = vi.fn(() => {
    void node.terminate();
  });
  return { port, entered, exited };
}

beforeEach(() => {
  vi.useFakeTimers();
  installDiagnostics().reset();
});
afterEach(() => vi.useRealTimers());

describe('page-owned guest worker deadlines', () => {
  it.each(['startup', 'tick'] as const)(
    'terminates an actual endless loop during %s while the page timer runs',
    async (phase) => {
      const worker = loopingWorker(phase);
      const failed = vi.fn();
      let ready!: () => void;
      const started = new Promise<void>((resolve) => {
        ready = resolve;
      });
      const session = new GuestWorkerWatchdog(ready, failed);
      try {
        session.start(() => worker.port, { module: 'fixture' });
        if (phase === 'tick') {
          await started;
          expect(session.dispatch({ frame: 0 })).toBe(true);
        }
        await worker.entered;
        const responsive = vi.fn();
        setTimeout(responsive, 1);
        vi.advanceTimersByTime(1);
        expect(responsive).toHaveBeenCalledOnce();
        const deadline = phase === 'startup' ? 15_000 : 2_000;
        vi.advanceTimersByTime(deadline - 2);
        expect(worker.port.terminate).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(worker.port.terminate).toHaveBeenCalledOnce();
        expect(failed).toHaveBeenCalledOnce();
        expect(failed.mock.calls[0][0]).toMatchObject({ code: 'GAMEABLE_GUEST_HUNG' });
        vi.advanceTimersByTime(30_000);
        expect(installDiagnostics().list()).toMatchObject([
          {
            code: 'GAMEABLE_GUEST_HUNG',
            count: 1,
            phase: 'guest',
            severity: 'fatal',
            message:
              'The game stopped responding (it may be stuck in an endless loop), so it was stopped.',
          },
        ]);
        expect(session.dispatch({ frame: 1 })).toBe(false);
        await worker.exited;
      } finally {
        session.dispose();
      }
    },
  );

  it('arms startup before worker construction and catches constructor failures', () => {
    const failed = vi.fn();
    const session = new GuestWorkerWatchdog(vi.fn(), failed);
    session.start(() => {
      expect(vi.getTimerCount()).toBe(1);
      throw new Error('Worker blocked by CSP');
    }, {});
    expect(failed).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('has one ordered step in flight, copies reused encoder buffers and clears deadlines', () => {
    const port = new WorkerShim();
    const failed = vi.fn();
    const session = new GuestWorkerWatchdog(vi.fn(), failed);
    session.start(() => port, {});
    expect(session.dispatch({})).toBe(false);
    port.reply();
    const keys = new Uint32Array([5]);
    const bodies = new Float32Array([1, 2, 3]);
    const input = { keys, bodies, events: [{ tag: 'start' }] };
    expect(session.dispatch(input)).toBe(true);
    keys[0] = 9;
    bodies[0] = 8;
    input.events.length = 0;
    expect(port.messages[1].payload).toEqual({
      keys: new Uint32Array([5]),
      bodies: new Float32Array([1, 2, 3]),
      events: [{ tag: 'start' }],
    });
    expect(session.dispatch(input)).toBe(false);
    port.reply();
    vi.advanceTimersByTime(30_000);
    expect(failed).not.toHaveBeenCalled();
    expect(session.dispatch(input)).toBe(true);
    session.dispose();
    expect(port.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ignores stale generations, duplicate completions and replies queued before termination', () => {
    const port = new WorkerShim();
    const receive = vi.fn();
    const failed = vi.fn();
    const session = new GuestWorkerWatchdog(receive, failed);
    session.start(() => port, {});
    const startup = port.messages[0];
    port.reply(null as unknown as GuestWorkerReply);
    port.reply({ ...startup, generation: startup.generation - 1 });
    expect(receive).not.toHaveBeenCalled();
    port.reply();
    port.reply();
    expect(receive).toHaveBeenCalledOnce();
    session.dispatch({});
    port.reply(startup);
    expect(receive).toHaveBeenCalledOnce();
    const queuedHandler = port.onmessage!;
    vi.advanceTimersByTime(2_000);
    queuedHandler({ data: port.messages[1] } as MessageEvent<GuestWorkerReply>);
    expect(receive).toHaveBeenCalledOnce();
    expect(failed).toHaveBeenCalledOnce();
    session.dispose();
    expect(port.terminate).toHaveBeenCalledOnce();
  });
});
