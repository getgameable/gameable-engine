/** Lazily constructed bus effects and shared parameter automation. */
import type { AudioBuses, BusName } from './engine';
import type { BusFx, FxPreset } from './fx';

/** A complete preset before per-call overrides. */
interface Preset {
  reverb: number;
  ir: number;
  highpassHz: number;
  lowpassHz: number;
  compressor: boolean;
}

const DRY: Preset = {
  reverb: 0,
  ir: 0,
  highpassHz: 10,
  lowpassHz: 22000,
  compressor: false,
};
const PRESETS: Record<FxPreset, Preset> = {
  dry: DRY,
  room: { ...DRY, reverb: 0.18, ir: 0.6 },
  hall: { ...DRY, reverb: 0.32, ir: 2.4 },
  cave: { ...DRY, reverb: 0.45, ir: 3.5, lowpassHz: 9000 },
  underwater: { ...DRY, reverb: 0.2, ir: 1.5, lowpassHz: 500 },
  radio: { ...DRY, highpassHz: 400, lowpassHz: 3200, compressor: true },
  muffled: { ...DRY, lowpassHz: 900 },
  arena: { ...DRY, reverb: 0.25, ir: 1.8, compressor: true },
};

/**
 * Set a parameter immediately or ramp from its current value.
 *
 * @param param The native audio parameter.
 * @param target Desired value.
 * @param now Context time.
 * @param fadeMs Ramp duration in milliseconds.
 * @example
 * ```ts
 * const context = new AudioContext();
 * rampParam(context.createGain().gain, 0, context.currentTime, 100);
 * ```
 */
export function rampParam(param: AudioParam, target: number, now: number, fadeMs: number): void {
  if (fadeMs > 0) {
    const current = param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(current, now);
    param.linearRampToValueAtTime(target, now + fadeMs / 1000);
  } else {
    param.setValueAtTime(target, now);
  }
}

/** The fixed graph for one bus. */
interface Chain {
  highpass: BiquadFilterNode;
  lowpass: BiquadFilterNode;
  dry: GainNode;
  convolver: ConvolverNode;
  wet: GainNode;
  compressor: DynamicsCompressorNode;
}

/**
 * Own the bus graphs and deterministic impulse cache for one engine.
 *
 * @param context Context owning all nodes.
 * @param buses Mixer nodes whose outgoing connections can be replaced.
 * @returns Effects controls and teardown.
 * @example
 * ```ts
 * const context = new AudioContext();
 * const master = context.createGain();
 * master.connect(context.destination);
 * const effects = createBusEffects(context, {
 *   master, sfx: context.createGain(), music: context.createGain(), voice: context.createGain(),
 * });
 * effects.set('master', { preset: 'hall' });
 * effects.dispose();
 * ```
 */
export function createBusEffects(
  context: AudioContext,
  buses: AudioBuses,
): {
  set(bus: BusName, fx: BusFx, fadeMs?: number): void;
  dispose(): void;
} {
  const chains = new Map<BusName, Chain>();
  const impulses = new Map<number, AudioBuffer>();

  /**
   * Generate once per impulse length, independently seeded for each channel.
   *
   * @param seconds Impulse duration.
   * @returns Cached stereo exponential-decay noise.
   */
  function impulse(seconds: number): AudioBuffer {
    const length = Math.round(seconds * context.sampleRate);
    const hit = impulses.get(length);
    if (hit) return hit;
    const buffer = context.createBuffer(2, length, context.sampleRate);
    for (let channel = 0; channel < 2; channel += 1) {
      const samples = buffer.getChannelData(channel);
      let seed = 0x12345678 + channel;
      for (let i = 0; i < length; i += 1) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        samples[i] = (seed / 0x80000000 - 1) * Math.exp((-6.9 * i) / context.sampleRate / seconds);
      }
    }
    impulses.set(length, buffer);
    return buffer;
  }

  /**
   * Build and rewire only on the first call for a bus.
   *
   * @param bus Mixer bus to rewire.
   * @returns The fixed effects graph.
   */
  function build(bus: BusName): Chain {
    const highpass = context.createBiquadFilter();
    const lowpass = context.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 10;
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 22000;
    const dry = context.createGain();
    const convolver = context.createConvolver();
    convolver.normalize = true;
    const wet = context.createGain();
    wet.gain.value = 0;
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = 0;
    compressor.knee.value = 0;
    compressor.ratio.value = 1;
    buses[bus].disconnect();
    buses[bus].connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(dry);
    dry.connect(compressor);
    lowpass.connect(convolver);
    convolver.connect(wet);
    wet.connect(compressor);
    compressor.connect(bus === 'master' ? context.destination : buses.master);
    const chain = { highpass, lowpass, dry, convolver, wet, compressor };
    chains.set(bus, chain);
    return chain;
  }

  return {
    set(bus, fx, fadeMs = 0): void {
      const chain = chains.get(bus) ?? build(bus);
      const preset = PRESETS[fx.preset ?? 'dry'];
      const reverb = fx.reverb ?? preset.reverb;
      if (preset.ir > 0 || reverb > 0) {
        const buffer = impulse(preset.ir || 1.2);
        if (chain.convolver.buffer !== buffer) chain.convolver.buffer = buffer;
      }
      const now = context.currentTime;
      rampParam(chain.highpass.frequency, fx.highpassHz ?? preset.highpassHz, now, fadeMs);
      rampParam(chain.lowpass.frequency, fx.lowpassHz ?? preset.lowpassHz, now, fadeMs);
      rampParam(chain.wet.gain, reverb, now, fadeMs);
      const on = fx.compressor ?? preset.compressor;
      rampParam(chain.compressor.threshold, on ? -18 : 0, now, fadeMs);
      rampParam(chain.compressor.knee, on ? 12 : 0, now, fadeMs);
      rampParam(chain.compressor.ratio, on ? 4 : 1, now, fadeMs);
      rampParam(chain.compressor.attack, 0.003, now, fadeMs);
      rampParam(chain.compressor.release, 0.25, now, fadeMs);
    },
    dispose(): void {
      for (const chain of chains.values()) {
        chain.highpass.disconnect();
        chain.lowpass.disconnect();
        chain.dry.disconnect();
        chain.convolver.disconnect();
        chain.convolver.buffer = null;
        chain.wet.disconnect();
        chain.compressor.disconnect();
      }
      chains.clear();
      impulses.clear();
    },
  };
}
