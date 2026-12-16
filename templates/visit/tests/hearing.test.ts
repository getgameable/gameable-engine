// @vitest-environment jsdom
/**
 * The microphone hears from the press (otherwise a published character on a phone shows no audio indication and
 * nothing goes through), with the real voxy 0.1.0 and the browser's microphone, audio graph
 * and worker stood in: the worker is never ready unless a test says so, as on a phone still fetching its 22 MB.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { hearAtOnce, readyHearing } from '../src/hearAtOnce';

type Data = { type?: string; value?: number; during?: string };
type Listener = (event: MessageEvent<Data>) => void;

/** voxy's model worker, never ready unless a test says so. */
class StandInWorker {
  static made: StandInWorker[] = [];
  onmessage: Listener | null = null;
  onerror: ((event: Event) => void) | null = null;
  sent: Data[] = [];
  private readonly listeners = new Set<Listener>();
  constructor(readonly url: string) {
    StandInWorker.made.push(this);
  }
  postMessage(data: Data): void {
    this.sent.push(data);
  }
  addEventListener(_type: string, listener: Listener): void {
    this.listeners.add(listener);
  }
  removeEventListener(_type: string, listener: Listener): void {
    this.listeners.delete(listener);
  }
  terminate(): void {}
  /** the worker says something */
  say(data: Data): void {
    const event = new MessageEvent<Data>('message', { data });
    this.onmessage?.(event);
    for (const listener of [...this.listeners]) listener(event);
  }
}

/** The audio worklet's node: its port carries the microphone's 32 ms frames. */
class StandInNode {
  static made: StandInNode[] = [];
  port = {
    onmessage: null as ((event: { data: { type: string; samples?: ArrayBuffer } }) => void) | null,
    postMessage(): void {},
    start(): void {},
    addEventListener(): void {},
    removeEventListener(): void {},
  };
  constructor() {
    StandInNode.made.push(this);
  }
  connect(): void {}
  disconnect(): void {}
}

class StandInContext {
  state = 'running';
  sampleRate: number;
  audioWorklet = { addModule: async (): Promise<void> => {} };
  constructor(options?: { sampleRate?: number }) {
    this.sampleRate = options?.sampleRate ?? 48000;
  }
  createMediaStreamSource(): { connect(): void; disconnect(): void } {
    return { connect() {}, disconnect() {} };
  }
  async resume(): Promise<void> {}
  async close(): Promise<void> {}
}

let refuse = false;

beforeEach(() => {
  StandInWorker.made = [];
  StandInNode.made = [];
  refuse = false;
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('Worker', StandInWorker);
  vi.stubGlobal('AudioWorkletNode', StandInNode);
  vi.stubGlobal('AudioContext', StandInContext);
  URL.createObjectURL = (): string => 'blob:vad-processor';
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: (): Promise<unknown> =>
        refuse
          ? Promise.reject(new DOMException('refused', 'NotAllowedError'))
          : Promise.resolve({ getTracks: () => [{ stop() {} }] }),
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A voxy capture as the page makes it (no noise filter here: its wasm is not what is measured), and what it says. */
async function capture(fix: boolean): Promise<{
  voxy: {
    start(): Promise<void>;
    on(name: string, fn: (value: unknown) => void): void;
  };
  heard: Record<string, number>;
}> {
  const { VoxyCore } = await import('@getgameable/voxy/core');
  const voxy = new VoxyCore({
    sampleRate: 16000,
    modelUrl: '/silero_vad.onnx',
    noiseSuppression: false,
  });
  if (fix) expect(hearAtOnce(voxy)).toBe(true);
  const heard: Record<string, number> = {};
  for (const name of ['vad-frame', 'speech-start', 'utterance-audio', 'error'])
    voxy.on(name as 'vad-frame', () => {
      heard[name] = (heard[name] ?? 0) + 1;
    });
  return { voxy, heard };
}

/** n frames of 32 ms from the microphone at the given amplitude. */
function feed(n: number, amplitude: number): void {
  const port = StandInNode.made.at(-1)!.port;
  for (let i = 0; i < n; i++) {
    const samples = new Float32Array(512);
    if (amplitude)
      for (let s = 0; s < 512; s++)
        samples[s] = amplitude * Math.sin((2 * Math.PI * 220 * s) / 16000);
    port.onmessage?.({ data: { type: 'frame', samples: samples.buffer } });
  }
}

describe('voxy 0.1.0 alone (why a phone heard nothing)', () => {
  it('judges nothing until its worker is ready: no wave, no line, every frame queued', async () => {
    const { voxy, heard } = await capture(false);
    await voxy.start();
    feed(20, 0.3);
    feed(30, 0);
    expect(heard).toEqual({});
    expect(StandInWorker.made[0].url).toBe('/assets/vad-worker-DZkXFv2p.js');
    expect(StandInWorker.made[0].sent.map((m) => m.type)).toEqual(['init']);
  });
});

describe('the page’s microphone', () => {
  it('hears from the first frame while the worker is still coming: the wave moves, a line is sent when the voice stops', async () => {
    const { voxy, heard } = await capture(true);
    await voxy.start();
    feed(1, 0.3);
    expect(heard['vad-frame']).toBe(1);
    // a voice of 640 ms, then the quiet: voxy's own 150 ms to start a line and 800 ms of quiet to end it
    feed(19, 0.3);
    expect(heard['speech-start']).toBe(1);
    feed(30, 0);
    expect(heard['utterance-audio']).toBe(1);
    expect(heard['vad-frame']).toBe(50);
    expect(StandInWorker.made[0].sent.map((m) => m.type)).toEqual(['init']);
  });

  it('gives the judging to the model the moment its worker is ready', async () => {
    const { voxy, heard } = await capture(true);
    await voxy.start();
    feed(3, 0);
    const worker = StandInWorker.made[0];
    worker.say({ type: 'ready' });
    feed(1, 0.3);
    expect(worker.sent.map((m) => m.type)).toEqual(['init', 'frame']);
    // (the model's answer is the frame's judgement now)
    expect(heard['vad-frame']).toBe(3);
    worker.say({ type: 'prob', value: 0.9 });
    expect(heard['vad-frame']).toBe(4);
  });

  it('drops the loudness noise floor so the model can hear quiet speech', async () => {
    const { voxy, heard } = await capture(true);
    await voxy.start();
    const { vadEngine } = (
      voxy as unknown as {
        pipeline: { vadEngine: { noiseFloorRms: number; calibrated: boolean } };
      }
    ).pipeline;
    // voxy needs 30 frames of room sound to learn the floor
    feed(15, 0.011);
    feed(15, 0.013);
    expect(vadEngine.calibrated).toBe(true);
    expect(vadEngine.noiseFloorRms).toBeGreaterThan(0);
    expect(heard['speech-start']).toBeUndefined();

    const worker = StandInWorker.made[0];
    worker.say({ type: 'ready' });
    expect(vadEngine.noiseFloorRms).toBe(0);
    expect(vadEngine.calibrated).toBe(false);

    // five frames above the room but below the old gate, enough for voxy's 150 ms onset
    for (let i = 0; i < 5; i++) {
      feed(1, 0.022);
      worker.say({ type: 'prob', value: 0.99 });
    }
    expect(heard['speech-start']).toBe(1);
  });

  it('a worker that never comes up keeps the loudness, as voxy itself would', async () => {
    const { voxy, heard } = await capture(true);
    await voxy.start();
    StandInWorker.made[0].say({ type: 'error', during: 'init' });
    feed(20, 0.3);
    feed(30, 0);
    expect(heard['utterance-audio']).toBe(1);
  });

  it('a refused microphone is said as before, and nothing else is touched', async () => {
    refuse = true;
    const { voxy, heard } = await capture(true);
    await voxy.start();
    expect(heard['error']).toBe(1);
    expect(StandInWorker.made).toEqual([]);
  });

  it('a capture that is not voxy 0.1.0 is left as it is', () => {
    const start = async (): Promise<void> => {};
    const other = { start };
    expect(hearAtOnce(other)).toBe(false);
    expect(other.start).toBe(start);
  });

  it('is the capture the page makes (talk.ts)', () => {
    const talk = readFileSync(join(import.meta.dirname, '../src/talk.ts'), 'utf8').replace(
      /\r\n/g,
      '\n',
    );
    expect(talk).toMatch(
      /const capture = new VoxyCore\(\{[^}]*\}\);\n(?:\s*\/\/[^\n]*\n)*\s*hearAtOnce\(capture\);/,
    );
  });
});

// Voice talking must work at once, every time: on a cold phone on a weak line the press must wait on nothing from the
// line
describe('the microphone’s small files come with the page', () => {
  it('voxy’s code and its noise filter are fetched before any press, the model’s worker not', async () => {
    const asked: string[] = [];
    await readyHearing('/assets/rnnoise.wasm', (url) => {
      asked.push(url);
      return Promise.resolve(new Response(new Uint8Array(8)));
    });
    expect(asked).toEqual(['/assets/rnnoise.wasm']);
    expect(StandInWorker.made).toEqual([]);
  });

  it('a filter that cannot be had now is left for the press, as before', async () => {
    await expect(
      readyHearing('/x', () => Promise.reject(new Error('offline'))),
    ).resolves.toBeUndefined();
  });

  it('is done as the page sets up its talk (talk.ts)', () => {
    const talk = readFileSync(join(import.meta.dirname, '../src/talk.ts'), 'utf8').replace(
      /\r\n/g,
      '\n',
    );
    expect(talk).toMatch(/\n {2}void readyHearing\(noiseUrl\);\n/);
    // (the same noise filter voxy is given)
    expect(talk).toMatch(/noiseSuppressionUrl: noiseUrl,/);
  });
});
