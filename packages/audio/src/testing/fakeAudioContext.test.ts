import { describe, expect, it, vi } from 'vitest';
import {
  asAudioContext,
  asMediaElement,
  createFakeAudioBuffer,
  createFakeAudioContext,
  createFakeMediaElement,
} from './fakeAudioContext';

// Expected values below are computed from the Web Audio interpolation equations,
// independently of the fake's evaluator.
describe('fake AudioParam automation', () => {
  it('keeps direct assignments event-free and legacy sets immediately visible', () => {
    const gain = createFakeAudioContext().createGain().gain;
    gain.value = 3;
    expect(gain.events).toEqual([]);
    expect(gain.valueAt(0)).toBe(3);
    expect(gain.setValueAtTime(5, 2)).toBe(gain);
    expect(gain.value).toBe(5);
    expect(gain.valueAt(1)).toBe(3);
    expect(gain.valueAt(2)).toBe(5);
    expect(gain.valueAt(100)).toBe(5);
    expect(gain.events).toEqual([{ type: 'setValueAtTime', value: 5, time: 2 }]);
  });

  it('evaluates linear ramps, endpoints and gaps exactly', () => {
    const gain = createFakeAudioContext().createGain().gain;
    gain.setValueAtTime(2, 1).linearRampToValueAtTime(10, 5).setValueAtTime(3, 7);
    expect([0, 1, 2, 3, 5, 6, 7].map((time) => gain.valueAt(time))).toEqual([
      1, 2, 4, 6, 10, 10, 3,
    ]);
    expect(gain.events[1]).toEqual({ type: 'linearRampToValueAtTime', value: 10, time: 5 });
  });

  it('anchors a first ramp at the scheduling clock', () => {
    const context = createFakeAudioContext();
    context.currentTime = 4;
    const gain = context.createGain().gain;
    gain.value = 2;
    gain.linearRampToValueAtTime(10, 8);
    expect(gain.valueAt(3)).toBe(2);
    expect(gain.valueAt(6)).toBe(6);
    expect(gain.events).toHaveLength(1);
  });

  it('sorts the effective timeline and replaces matching events, preserving the call log', () => {
    const gain = createFakeAudioContext().createGain().gain;
    gain.setValueAtTime(8, 4).setValueAtTime(2, 0).setValueAtTime(6, 4);
    gain.linearRampToValueAtTime(10, 8);
    expect(gain.valueAt(2)).toBe(2);
    expect(gain.valueAt(4)).toBe(6);
    expect(gain.valueAt(6)).toBe(8);
    expect(gain.events).toHaveLength(4);
  });

  it('evaluates exponential ramps using geometric interpolation', () => {
    const gain = createFakeAudioContext().createGain().gain;
    gain.setValueAtTime(1, 0).exponentialRampToValueAtTime(16, 4);
    expect([0, 1, 2, 3, 4, 5].map((time) => gain.valueAt(time))).toEqual([1, 2, 4, 8, 16, 16]);
    expect(gain.events[1]).toEqual({ type: 'exponentialRampToValueAtTime', value: 16, time: 4 });
    gain.setValueAtTime(0, 6).exponentialRampToValueAtTime(4, 8);
    expect(gain.valueAt(7)).toBe(0);
  });

  it('evaluates targets at one and two time constants and interrupts with a set', () => {
    const gain = createFakeAudioContext().createGain().gain;
    gain.setValueAtTime(2, 0).setTargetAtTime(10, 1, 2).setValueAtTime(4, 6);
    expect(gain.valueAt(1)).toBe(2);
    expect(gain.valueAt(3)).toBeCloseTo(10 - 8 / Math.E, 12);
    expect(gain.valueAt(5)).toBeCloseTo(10 - 8 / Math.E ** 2, 12);
    expect(gain.valueAt(6)).toBe(4);
    expect(gain.events[1]).toEqual({
      type: 'setTargetAtTime',
      value: 10,
      time: 1,
      timeConstant: 2,
    });
  });

  it('starts a second target at the value reached by the first', () => {
    const gain = createFakeAudioContext().createGain().gain;
    gain.setValueAtTime(1, 0).setTargetAtTime(0, 0, 1).setTargetAtTime(2, 1, 2);
    expect(gain.valueAt(3)).toBeCloseTo(2 + (1 / Math.E - 2) / Math.E, 12);
    gain.setTargetAtTime(7, 4, 0);
    expect(gain.valueAt(4)).toBe(7);
  });

  it('continues a running target until the clock where a ramp is scheduled', () => {
    const context = createFakeAudioContext();
    const gain = context.createGain().gain;
    gain.setValueAtTime(1, 0).setTargetAtTime(0, 0, 1);
    context.currentTime = 1;
    gain.linearRampToValueAtTime(2, 3);
    expect(gain.valueAt(0.5)).toBeCloseTo(Math.exp(-0.5), 12);
    expect(gain.valueAt(1)).toBeCloseTo(1 / Math.E, 12);
    expect(gain.valueAt(2)).toBeCloseTo((2 + 1 / Math.E) / 2, 12);
  });

  it('replaces a future target with a ramp starting at that target time', () => {
    const gain = createFakeAudioContext().createGain().gain;
    gain.setValueAtTime(1, 0).setTargetAtTime(0, 2, 1).exponentialRampToValueAtTime(16, 6);
    expect(gain.valueAt(1)).toBe(1);
    expect(gain.valueAt(2)).toBe(1);
    expect(gain.valueAt(4)).toBe(4);
  });

  it('copies curves, interpolates each segment and holds their final value', () => {
    const gain = createFakeAudioContext().createGain().gain;
    const curve = new Float32Array([0, 4, 2]);
    expect(gain.setValueCurveAtTime(curve, 2, 4)).toBe(gain);
    curve[1] = 99;
    expect([1, 2, 3, 4, 5, 6, 7].map((time) => gain.valueAt(time))).toEqual([1, 0, 2, 4, 3, 2, 2]);
    expect(gain.events).toEqual([
      { type: 'setValueCurveAtTime', value: new Float32Array([0, 4, 2]), time: 2, duration: 4 },
    ]);
    gain.linearRampToValueAtTime(6, 10);
    expect(gain.valueAt(4)).toBe(4);
    expect(gain.valueAt(8)).toBe(4);
  });

  it('cancels scheduled endpoints inclusively and retains all recorded calls', () => {
    const gain = createFakeAudioContext().createGain().gain;
    gain.setValueAtTime(0, 0).linearRampToValueAtTime(1, 4).setValueAtTime(2, 5);
    expect(gain.cancelScheduledValues(4)).toBe(gain);
    expect(gain.valueAt(2)).toBe(0);
    expect(gain.valueAt(8)).toBe(0);
    expect(gain.events).toHaveLength(4);
    expect(gain.events[3]).toEqual({ type: 'cancelScheduledValues', time: 4 });
  });

  it('removes a curve when cancelling inside its duration', () => {
    const gain = createFakeAudioContext().createGain().gain;
    gain.setValueAtTime(3, 0).setValueCurveAtTime([0, 4], 1, 4).cancelScheduledValues(3);
    expect(gain.valueAt(2)).toBe(3);
    expect(gain.valueAt(10)).toBe(3);
  });

  it.each(['linearRampToValueAtTime', 'exponentialRampToValueAtTime'] as const)(
    'holds %s without changing the preceding ramp',
    (method) => {
      const gain = createFakeAudioContext().createGain().gain;
      gain.setValueAtTime(1, 0)[method](16, 4);
      const before = gain.valueAt(1);
      const held = method === 'linearRampToValueAtTime' ? 8.5 : 4;
      expect(gain.cancelAndHoldAtTime(2)).toBe(gain);
      expect(gain.valueAt(1)).toBe(before);
      expect(gain.valueAt(2)).toBe(held);
      expect(gain.valueAt(10)).toBe(held);
      expect(gain.events[2]).toEqual({ type: 'cancelAndHoldAtTime', time: 2 });
      gain.linearRampToValueAtTime(10, 4);
      expect(gain.valueAt(3)).toBe((held + 10) / 2);
    },
  );

  it('holds targets and curves without changing their preceding values', () => {
    const context = createFakeAudioContext();
    const target = context.createGain().gain;
    target.setValueAtTime(1, 0).setTargetAtTime(0, 0, 1).cancelAndHoldAtTime(1);
    expect(target.valueAt(0.5)).toBeCloseTo(Math.exp(-0.5), 12);
    expect(target.valueAt(10)).toBeCloseTo(1 / Math.E, 12);
    const curve = context.createGain().gain;
    curve.setValueCurveAtTime([0, 4, 2], 0, 4).cancelAndHoldAtTime(3);
    expect(curve.valueAt(1)).toBe(2);
    expect(curve.valueAt(3)).toBe(3);
    expect(curve.valueAt(10)).toBe(3);
    curve.cancelScheduledValues(2);
    expect(curve.valueAt(10)).toBe(1);
  });
});

describe('fake audio graph and buffers', () => {
  it('routes all new node kinds and disconnects without clearing other nodes', () => {
    const context = createFakeAudioContext();
    const media = asMediaElement(createFakeMediaElement());
    const source = context.createMediaElementSource(media);
    const filter = context.createBiquadFilter();
    const convolver = context.createConvolver();
    const compressor = context.createDynamicsCompressor();
    const gain = context.createGain();
    expect(source.connect(filter)).toBe(filter);
    filter.connect(convolver).connect(compressor).connect(gain).connect(context.destination);
    expect(source.mediaElement).toBe(media);
    expect(source.outputs[0]?.outputs[0]?.outputs[0]?.outputs[0]?.outputs[0]).toBe(
      context.destination,
    );
    expect(context.biquads).toEqual([filter]);
    expect(context.convolvers).toEqual([convolver]);
    expect(context.compressors).toEqual([compressor]);
    expect(context.mediaElementSources).toEqual([source]);
    for (const node of [source, filter, convolver, compressor]) {
      node.disconnect();
      expect(node.outputs).toEqual([]);
    }
    expect(gain.outputs).toEqual([context.destination]);
    expect(asAudioContext(context)).toBe(context);
  });

  it('uses native effect defaults and supports automation on every parameter', () => {
    const context = createFakeAudioContext();
    const filter = context.createBiquadFilter();
    const convolver = context.createConvolver();
    const compressor = context.createDynamicsCompressor();
    const panner = context.createPanner();
    expect(filter.type).toBe('lowpass');
    expect([
      filter.frequency.value,
      filter.Q.value,
      filter.gain.value,
      filter.detune.value,
    ]).toEqual([350, 1, 0, 0]);
    expect(convolver.buffer).toBeNull();
    expect(convolver.normalize).toBe(true);
    expect([
      compressor.threshold.value,
      compressor.knee.value,
      compressor.ratio.value,
      compressor.attack.value,
      compressor.release.value,
      compressor.reduction,
    ]).toEqual([-24, 30, 12, 0.003, 0.25, 0]);
    const params = [
      filter.frequency,
      filter.Q,
      filter.gain,
      filter.detune,
      compressor.threshold,
      compressor.knee,
      compressor.ratio,
      compressor.attack,
      compressor.release,
      panner.positionX,
      panner.positionY,
      panner.positionZ,
      context.listener.positionX,
      context.listener.positionY,
      context.listener.positionZ,
      context.listener.forwardX,
      context.listener.forwardY,
      context.listener.forwardZ,
      context.listener.upX,
      context.listener.upY,
      context.listener.upZ,
      context.createGain().gain,
      context.createBufferSource().playbackRate,
    ];
    for (const param of params) {
      param.setValueAtTime(0, 0).linearRampToValueAtTime(2, 2);
      expect(param.valueAt(1)).toBe(1);
      expect(param.events).toHaveLength(2);
    }
    filter.type = 'highpass';
    convolver.normalize = false;
    compressor.reduction = -3;
    convolver.buffer = context.createBuffer(2, 4, 4);
    expect(convolver.buffer.duration).toBe(1);
  });

  it('records precise source scheduling and keeps ending explicitly controlled', () => {
    const source = createFakeAudioContext().createBufferSource();
    const ended = vi.fn();
    source.onended = ended;
    expect(source.startedAt).toBeUndefined();
    expect(source.stoppedAt).toBeUndefined();
    expect(source.playbackRate.value).toBe(1);
    source.start(1.2345, 0.75, 3);
    source.stop(4.2345);
    expect([source.startedAt, source.startOffset, source.startDuration, source.stoppedAt]).toEqual([
      1.2345, 0.75, 3, 4.2345,
    ]);
    expect([source.startCount, source.stopCount]).toEqual([1, 1]);
    expect(ended).not.toHaveBeenCalled();
    source.end();
    expect(ended).toHaveBeenCalledTimes(1);
    source.onended = null;
    source.end();
    source.start();
    source.stop();
    expect([source.startedAt, source.startOffset, source.startDuration, source.stoppedAt]).toEqual([
      0,
      0,
      undefined,
      0,
    ]);
    expect([source.startCount, source.stopCount]).toEqual([2, 2]);
  });

  it('creates independent persistent channel arrays with exact requested dimensions', () => {
    const context = createFakeAudioContext();
    const buffer = context.createBuffer(2, 7, 4);
    expect([buffer.numberOfChannels, buffer.length, buffer.sampleRate, buffer.duration]).toEqual([
      2, 7, 4, 1.75,
    ]);
    expect(buffer.getChannelData(0)).toBeInstanceOf(Float32Array);
    expect(buffer.getChannelData(0)).toHaveLength(7);
    buffer.getChannelData(0)[0] = 0.5;
    expect(buffer.getChannelData(0)[0]).toBe(0.5);
    expect(buffer.getChannelData(1)[0]).toBe(0);
    buffer.copyToChannel(new Float32Array([1, 2, 3]), 1, 5);
    const destination = new Float32Array(2);
    buffer.copyFromChannel(destination, 1, 5);
    expect([...destination]).toEqual([1, 2]);
    expect(() => buffer.getChannelData(2)).toThrow();
    expect(context.createBuffer(1, 0, 48000).length).toBe(0);
    expect(createFakeAudioBuffer(0.5).duration).toBe(0.5);
  });

  it('allows tests to control time, sample rate and latencies independently', () => {
    const context = createFakeAudioContext();
    expect([
      context.currentTime,
      context.baseLatency,
      context.outputLatency,
      context.sampleRate,
    ]).toEqual([0, 0, 0, 48000]);
    context.currentTime = 8;
    context.baseLatency = 0.01;
    context.outputLatency = 0.02;
    context.sampleRate = 44100;
    expect([
      context.currentTime,
      context.baseLatency,
      context.outputLatency,
      context.sampleRate,
    ]).toEqual([8, 0.01, 0.02, 44100]);
  });
});

describe('fake media element', () => {
  it('plays, pauses, counts attempts and rejects only the next blocked play', async () => {
    const media = createFakeMediaElement();
    const playing = vi.fn();
    const pause = vi.fn();
    media.addEventListener('playing', playing);
    media.addEventListener('pause', pause);
    expect(asMediaElement(media)).toBe(media);
    expect(media.paused).toBe(true);
    media.rejectNextPlay();
    await expect(media.play()).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(media.paused).toBe(true);
    expect(playing).not.toHaveBeenCalled();
    await media.play();
    await media.play();
    expect(media.playCalls).toBe(3);
    expect(playing).toHaveBeenCalledTimes(1);
    media.pause();
    media.pause();
    expect(pause).toHaveBeenCalledTimes(1);
    expect(media.paused).toBe(true);
  });

  it('advances only during playback, ends once and loops across multiple durations', async () => {
    const media = createFakeMediaElement();
    const ended = vi.fn();
    media.duration = 5;
    media.addEventListener('ended', ended);
    media.advance(1);
    expect(media.currentTime).toBe(0);
    await media.play();
    media.advance(2);
    expect(media.currentTime).toBe(2);
    media.advance(10);
    expect(media.currentTime).toBe(5);
    expect(media.paused).toBe(true);
    media.advance(10);
    expect(ended).toHaveBeenCalledTimes(1);
    media.currentTime = 1;
    media.loop = true;
    await media.play();
    media.advance(16);
    expect(media.currentTime).toBe(2);
    expect(media.paused).toBe(false);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('supports removable, once, object and reentrant listeners and readiness events', () => {
    const media = createFakeMediaElement();
    const canplay = vi.fn();
    const error = { handleEvent: vi.fn() };
    const removed = vi.fn();
    media.addEventListener('canplay', canplay);
    media.addEventListener('canplay', canplay);
    media.addEventListener('error', error);
    media.addEventListener('error', removed);
    media.removeEventListener('error', removed);
    media.emit('canplay');
    expect(media.readyState).toBe(3);
    expect(canplay).toHaveBeenCalledTimes(1);
    expect(canplay.mock.calls[0]?.[0]).toMatchObject({ type: 'canplay', target: media });
    media.emit('error');
    expect(error.handleEvent).toHaveBeenCalledTimes(1);
    expect(removed).not.toHaveBeenCalled();
    const once = vi.fn(() => {
      media.emit('error');
    });
    media.addEventListener('error', once, { once: true });
    media.emit('error');
    expect(once).toHaveBeenCalledTimes(1);
  });

  it('retains media properties and resets playback on load', async () => {
    const media = createFakeMediaElement();
    media.src = 'track.ogg';
    media.crossOrigin = 'anonymous';
    media.preload = 'metadata';
    media.muted = true;
    media.volume = 0.5;
    media.duration = 12;
    media.currentTime = 4;
    media.emit('canplay');
    await media.play();
    media.load();
    expect([media.currentTime, media.readyState, media.paused]).toEqual([0, 0, true]);
    expect([media.src, media.crossOrigin, media.preload, media.muted, media.volume]).toEqual([
      'track.ogg',
      'anonymous',
      'metadata',
      true,
      0.5,
    ]);
  });
});
