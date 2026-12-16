/**
 * The WebAudio engine behind `gameable/audio`.
 *
 * A four-bus gain graph, pooled voices, an id-keyed decode cache and a
 * listener driven from a position and a quaternion. It knows nothing about
 * entities, the ECS or the wasm boundary: the host maps `play-sound`,
 * `stop-sound` and `set-listener` commands onto these calls and turns the
 * `ended` pool back into `sound-ended` events.
 */

import { createConcurrency, type ConcurrencyVoice } from './concurrency';
import type { BusFx } from './fx';
import { DEFAULT_DISTANCE_LOWPASS } from './fx';
import { createBusEffects, rampParam } from './effects';
import { createMusicPlayer } from './music';
import type {
  AudioBuses,
  AudioEngine,
  AudioEngineOptions,
  BusName,
  PlayArgs,
  Quat,
  Vec3,
} from './engineTypes';

export type {
  AudioBuses,
  AudioEngine,
  AudioEngineOptions,
  BusName,
  PlayArgs,
  Quat,
  Vec3,
} from './engineTypes';

/** A pooled voice. The `AudioBufferSourceNode` is per-playback; the rest is reused. */
interface Voice extends ConcurrencyVoice {
  stolen: boolean;
  readonly gain: GainNode;
  panner: PannerNode | undefined;
  source: AudioBufferSourceNode | undefined;
  filter: BiquadFilterNode | undefined;
  positioned: boolean;
  cutoff: number;
  /** Context time the buffer runs out at; Infinity while looping or paused. */
  endsAt: number;
  /** Set by `onended`, or by `endsAt` passing. */
  finished: boolean;
}

/**
 * Most handles {@link AudioEngine.ended} holds before it stops growing.
 *
 * The host drains it every frame. A host that never does has either not
 * registered the audio module's event pump or has stopped ticking, and neither
 * is worth a megabyte of retained handles.
 */
const MAX_ENDED = 256;

/** Local forward axis, before the listener rotation is applied. */
const LOCAL_FORWARD: Vec3 = [0, 0, -1];

/** Local up axis, before the listener rotation is applied. */
const LOCAL_UP: Vec3 = [0, 1, 0];

/**
 * Rotate `v` by the unit quaternion `q`, writing into `out`.
 *
 * Uses `v + 2w(u x v) + 2(u x (u x v))` with `u = q.xyz`, so it allocates
 * nothing and can be called from the frame loop.
 *
 * @param q Unit quaternion, xyzw.
 * @param v Vector to rotate.
 * @param out Destination, may not alias `v`; it is mutated in place.
 */
function rotateVec3(q: Quat, v: Vec3, out: number[]): void {
  const qx = q[0];
  const qy = q[1];
  const qz = q[2];
  const qw = q[3];
  const vx = v[0];
  const vy = v[1];
  const vz = v[2];

  // t = 2 * (q.xyz x v)
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);

  out[0] = vx + qw * tx + (qy * tz - qz * ty);
  out[1] = vy + qw * ty + (qz * tx - qx * tz);
  out[2] = vz + qw * tz + (qx * ty - qy * tx);
}

/**
 * The `AudioContext` constructor, or `undefined` outside a DOM environment.
 *
 * @returns The constructor when the host provides one.
 */
function globalAudioContext(): typeof AudioContext | undefined {
  const g: Partial<typeof globalThis> = globalThis;
  return g.AudioContext;
}

/**
 * Create the audio engine.
 *
 * The graph is `source -> gain -> [lowpass -> panner] -> bus -> [effects] -> master`. Nothing is
 * allocated per frame: voices are pooled, the listener basis is written into
 * scratch arrays, and `ended` is reused.
 *
 * @param options Context to adopt and initial master gain.
 * @returns The engine, which is also the `'audio'` module's service.
 *
 * @example
 * ```ts
 * import { createAudioEngine } from 'gameable/audio';
 *
 * const engine = createAudioEngine({ masterVolume: 0.8 });
 * const buffer = await engine.decode('pistol', bytes);
 *
 * engine.play({ id: 1, buffer, pos: [3, 0, -4], bus: 'sfx' });
 * engine.update();
 * for (const id of engine.ended) console.log('ended', id);
 * engine.ended.length = 0;
 * ```
 */
export function createAudioEngine(options: AudioEngineOptions = {}): AudioEngine {
  const provided = options.context;
  let context: AudioContext;
  if (provided) {
    context = provided;
  } else {
    const Ctor = globalAudioContext();
    if (!Ctor) {
      throw new Error(
        'createAudioEngine: no global AudioContext; pass one as options.context (see @gameable/audio/testing)',
      );
    }
    context = new Ctor();
  }
  const ownsContext = provided === undefined;
  const concurrency = createConcurrency(options);
  const maxVoices = options.maxVoices ?? 32;
  const bufferIds = new WeakMap<AudioBuffer, string>();

  const master = context.createGain();
  master.gain.value = options.masterVolume ?? 1;
  master.connect(context.destination);

  const buses: AudioBuses = {
    master,
    sfx: context.createGain(),
    music: context.createGain(),
    voice: context.createGain(),
  };
  buses.sfx.connect(master);
  buses.music.connect(master);
  buses.voice.connect(master);

  const effects = createBusEffects(context, buses);
  const distance = options.distanceLowpass;
  const near = distance === false ? 0 : (distance?.near ?? DEFAULT_DISTANCE_LOWPASS.near);
  const far = distance === false ? 0 : (distance?.far ?? DEFAULT_DISTANCE_LOWPASS.far);
  const minHz = distance === false ? 22000 : (distance?.minHz ?? DEFAULT_DISTANCE_LOWPASS.minHz);

  /** Voices currently playing, in no particular order. */
  const active: Voice[] = [];
  /** Retired voices, ready to be handed back out. */
  const pool: Voice[] = [];
  /** Handle -> voice, for `stop` and `setVolume`. */
  const byId = new Map<number, Voice>();
  /** Decoded buffers, keyed by manifest asset id. */
  const decoded = new Map<string, Promise<AudioBuffer>>();
  /** Handles the host has not consumed yet. */
  const ended: number[] = [];

  /** Scratch listener basis; reused so `setListener` allocates nothing. */
  const forward = [0, 0, -1];
  const up = [0, 1, 0];

  /** Last listener pose written, as `[x, y, z, qx, qy, qz, qw]`. */
  const lastListener = new Float64Array(7);
  /** Whether {@link lastListener} holds a pose that was actually written. */
  let listenerSeeded = false;

  let disposed = false;

  /**
   * Take a voice from the pool, or build one.
   *
   * @returns A voice with a connected-nothing gain node.
   */
  function acquire(): Voice {
    const reused = pool.pop();
    if (reused) return reused;
    return {
      id: 0,
      group: 0,
      reserved: false,
      order: 0,
      stolen: false,
      gain: context.createGain(),
      panner: undefined,
      filter: undefined,
      positioned: false,
      volume: 1,
      occlusion: 0,
      cutoff: 22000,
      endsAt: 0,
      fading: false,
      source: undefined,
      finished: false,
    };
  }

  /**
   * Disconnect a voice and return it to the pool. Its `PannerNode`, if it ever
   * had one, stays attached to the voice so positional replays reuse it.
   *
   * @param voice The voice to retire.
   */
  function release(voice: Voice): void {
    const source = voice.source;
    if (source) {
      source.onended = null;
      source.disconnect();
      voice.source = undefined;
    }
    voice.gain.disconnect();
    voice.panner?.disconnect();
    voice.filter?.disconnect();
    voice.finished = false;
    voice.endsAt = 0;
    if (pool.length < maxVoices + 8) pool.push(voice);
  }

  /**
   * Stop a voice's source without emitting anything.
   *
   * @param voice The voice to silence.
   */
  function silence(voice: Voice): void {
    const source = voice.source;
    if (!source) return;
    source.onended = null;
    // No guard: `stop()` only throws `InvalidStateError` for a source that was
    // never started, and a source whose `start()` threw is released on the
    // spot and never reaches a voice. Stopping twice, or after the buffer ran
    // out, is explicitly a no-op in the Web Audio specification.
    source.stop();
  }

  /**
   * Remove `active[index]` and pool it, reporting it as ended only when it got
   * there on its own.
   *
   * @param index Position in `active`.
   * @param emit Whether to queue the handle for a `sound-ended` event. False
   *   for a stop the game asked for, which is not a completion.
   */
  function finishAt(index: number, emit: boolean): void {
    const voice = active[index];
    if (emit && ended.length < MAX_ENDED) ended.push(voice.id);
    if (byId.get(voice.id) === voice) byId.delete(voice.id);
    active[index] = active[active.length - 1];
    active.pop();
    release(voice);
  }

  /**
   * Point a panner at a world position.
   *
   * @param panner The voice's panner.
   * @param pos World position.
   */
  function placePanner(panner: PannerNode, pos: Vec3): void {
    panner.positionX.value = pos[0];
    panner.positionY.value = pos[1];
    panner.positionZ.value = pos[2];
  }

  /**
   * Decode encoded audio bytes, memoised by `id`.
   *
   * @param id Manifest asset id, the cache key.
   * @param data Encoded bytes.
   * @returns The decoded buffer.
   */
  function decode(id: string, data: ArrayBuffer): Promise<AudioBuffer> {
    const hit = decoded.get(id);
    if (hit) return hit;
    const pending = context.decodeAudioData(data).then((buffer) => {
      bufferIds.set(buffer, id);
      return buffer;
    });
    decoded.set(id, pending);
    // A failed decode must not poison the cache for the rest of the run.
    void pending.catch(() => {
      decoded.delete(id);
    });
    return pending;
  }

  /**
   * Start a voice, silently dropping requests rejected by concurrency limits.
   *
   * @param args What to play, where and how loud.
   */
  function play(args: PlayArgs): void {
    if (disposed) return;
    // Reap expired voices even when callers have not pumped update this tick.
    update();
    const now = context.currentTime;
    const busName = args.bus === 'dialogue' ? 'voice' : (args.bus ?? 'sfx');
    const admission = concurrency.admit({
      id: args.id,
      group: args.group ?? bufferIds.get(args.buffer) ?? args.id,
      bus: busName,
      now,
      active,
      distance: listenerDistance,
    });
    if (admission.kind === 'drop') return;
    for (const victim of admission.steal) {
      stop(victim.id, 30);
      victim.stolen = true;
    }
    stop(args.id);

    const voice = acquire();
    voice.group = admission.group;
    voice.reserved = admission.reserved;
    voice.order = admission.order;
    voice.stolen = false;
    voice.id = args.id;
    voice.finished = false;
    voice.fading = false;
    voice.occlusion = 0;
    voice.volume = args.volume ?? 1;
    voice.positioned = args.pos !== undefined;

    const source = context.createBufferSource();
    source.buffer = args.buffer;
    source.loop = args.loop ?? false;
    voice.source = source;
    const when = Math.max(context.currentTime, args.when ?? context.currentTime);
    const pitch = args.pitch ?? 1;
    source.playbackRate.value = pitch;
    voice.endsAt = source.loop ? Infinity : when + args.buffer.duration / pitch;

    voice.gain.gain.cancelScheduledValues(context.currentTime);
    voice.gain.gain.setValueAtTime(voice.volume, context.currentTime);
    source.connect(voice.gain);

    const bus = buses[busName];
    const pos = args.pos;
    if (pos) {
      let panner = voice.panner;
      if (!panner) {
        panner = context.createPanner();
        panner.panningModel = 'HRTF';
        panner.distanceModel = 'inverse';
        voice.panner = panner;
      }
      placePanner(panner, pos);
      const filter = voice.filter ?? (voice.filter = context.createBiquadFilter());
      filter.type = 'lowpass';
      filter.frequency.cancelScheduledValues(context.currentTime);
      updateCutoff(voice, 0, false);
      filter.frequency.setValueAtTime(voice.cutoff, context.currentTime);
      voice.gain.connect(filter);
      filter.connect(panner);
      panner.connect(bus);
    } else {
      voice.gain.connect(bus);
    }

    source.onended = (): void => {
      // Guard against a handler that outlived its voice being recycled.
      if (voice.source === source) voice.finished = true;
    };
    try {
      if (args.when === undefined) source.start();
      else source.start(when);
    } catch (err) {
      // A context that is closing, or a node the browser refused to schedule.
      // The voice never played, so it must not be left in `active` holding a
      // gain node nobody will ever disconnect.
      source.onended = null;
      release(voice);
      throw err;
    }

    concurrency.noteStarted(admission.group, now);
    byId.set(args.id, voice);
    active.push(voice);
  }

  /**
   * Listener distance; non-positioned voices have distance zero.
   *
   * @param voice The voice to measure.
   * @returns Distance in world units.
   */
  function listenerDistance(voice: Voice): number {
    const panner = voice.panner;
    if (!voice.positioned || !panner) return 0;
    return Math.hypot(
      panner.positionX.value - lastListener[0],
      panner.positionY.value - lastListener[1],
      panner.positionZ.value - lastListener[2],
    );
  }

  /**
   * Stop a voice without reporting a natural completion. Fading handles are
   * immediately reusable; their nodes stay active until the fade ends.
   *
   * @param id The sound handle. Unknown ids are ignored.
   * @param fadeMs Fade duration in milliseconds.
   */
  function stop(id: number, fadeMs = 0): void {
    const voice = byId.get(id);
    if (!voice) return;
    if (fadeMs > 0) {
      byId.delete(id);
      voice.fading = true;
      const now = context.currentTime;
      voice.endsAt = now + fadeMs / 1000;
      rampParam(voice.gain.gain, 0, now, fadeMs);
      voice.source?.stop(voice.endsAt);
      return;
    }
    silence(voice);
    const index = active.indexOf(voice);
    if (index >= 0) finishAt(index, false);
  }

  /**
   * Move the listener.
   *
   * @param pos World position.
   * @param rotQuat Orientation; forward is local -Z, up is local +Y.
   */
  function setListener(pos: Vec3, rotQuat: Quat): void {
    // The host calls this every frame with the camera's pose, which usually
    // has not moved. Nine `AudioParam` writes and two quaternion rotations for
    // an unchanged listener are pure waste.
    if (
      lastListener[0] === pos[0] &&
      lastListener[1] === pos[1] &&
      lastListener[2] === pos[2] &&
      lastListener[3] === rotQuat[0] &&
      lastListener[4] === rotQuat[1] &&
      lastListener[5] === rotQuat[2] &&
      lastListener[6] === rotQuat[3] &&
      listenerSeeded
    ) {
      return;
    }
    lastListener[0] = pos[0];
    lastListener[1] = pos[1];
    lastListener[2] = pos[2];
    lastListener[3] = rotQuat[0];
    lastListener[4] = rotQuat[1];
    lastListener[5] = rotQuat[2];
    lastListener[6] = rotQuat[3];
    listenerSeeded = true;

    rotateVec3(rotQuat, LOCAL_FORWARD, forward);
    rotateVec3(rotQuat, LOCAL_UP, up);

    const listener = context.listener;
    listener.positionX.value = pos[0];
    listener.positionY.value = pos[1];
    listener.positionZ.value = pos[2];
    listener.forwardX.value = forward[0];
    listener.forwardY.value = forward[1];
    listener.forwardZ.value = forward[2];
    listener.upX.value = up[0];
    listener.upY.value = up[1];
    listener.upZ.value = up[2];
  }

  /**
   * Change a playing voice's gain.
   *
   * @param id The sound handle. Unknown ids are ignored.
   * @param v Linear gain, 0..1.
   */
  function setVolume(id: number, v: number): void {
    const voice = byId.get(id);
    if (voice) {
      voice.volume = v;
      voice.gain.gain.cancelScheduledValues(context.currentTime);
      voice.gain.gain.setValueAtTime(v * (1 - 0.4 * voice.occlusion), context.currentTime);
    }
  }

  /**
   * Retire every voice whose buffer has run out and drain them into `ended`.
   */
  function update(): void {
    // One clock read for the whole sweep: `currentTime` is a live audio-thread
    // value and reading it per voice both costs more and can straddle a tick.
    const now = context.currentTime;
    for (let i = active.length - 1; i >= 0; i -= 1) {
      const voice = active[i];
      if (voice.positioned) updateCutoff(voice, now, true);
      if (voice.fading && now < voice.endsAt) continue;
      if (!voice.finished) {
        if (now < voice.endsAt) continue;
        voice.finished = true;
      }
      if (!voice.fading) silence(voice);
      finishAt(i, voice.stolen || !voice.fading);
    }
  }

  /**
   * Resume a context the browser suspended.
   *
   * @returns Resolves once the context is running.
   */
  async function resume(): Promise<void> {
    if (disposed) return;
    if (context.state === 'suspended') await context.resume();
  }

  /**
   * Stop everything, drop the graph, and close a context this engine created.
   */
  function dispose(): void {
    if (disposed) return;
    disposed = true;
    music.dispose();
    effects.dispose();
    for (let i = active.length - 1; i >= 0; i -= 1) {
      silence(active[i]);
      release(active[i]);
      active.pop();
    }
    byId.clear();
    pool.length = 0;
    decoded.clear();
    ended.length = 0;
    listenerSeeded = false;
    buses.sfx.disconnect();
    buses.music.disconnect();
    buses.voice.disconnect();
    master.disconnect();
    if (ownsContext) void context.close();
  }

  const music = createMusicPlayer(context, buses.music, options.music);

  /**
   * Apply a preset and overrides to a lazily built bus graph.
   *
   * @param bus Mixer bus.
   * @param fx Preset and per-call overrides.
   * @param fadeMs Ramp duration in milliseconds.
   */
  function setBusFx(bus: BusName, fx: BusFx, fadeMs = 0): void {
    if (!disposed) effects.set(bus, fx, fadeMs);
  }

  /**
   * Write the lower of the distance and occlusion cutoff into the pooled voice.
   * Returning a fractional number can box it on every frame when V8 does not
   * inline this helper. Keep the result in the voice's existing numeric field.
   *
   * @param voice Positioned voice.
   * @param now Context time for a smoothed filter change.
   * @param smooth Only write changes over 2%, scheduling a smoothed filter change.
   */
  function updateCutoff(voice: Voice, now: number, smooth: boolean): void {
    const panner = voice.panner;
    let distanceHz = 22000;
    if (distance !== false && panner) {
      const dx = panner.positionX.value - lastListener[0];
      const dy = panner.positionY.value - lastListener[1];
      const dz = panner.positionZ.value - lastListener[2];
      const metres = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (metres >= far) distanceHz = minHz;
      else if (metres > near) {
        distanceHz = 22000 * Math.pow(minHz / 22000, (metres - near) / (far - near));
      }
    }
    const value = Math.min(distanceHz, 22000 * Math.pow(600 / 22000, voice.occlusion));
    if (!smooth || Math.abs(value - voice.cutoff) / voice.cutoff > 0.02) {
      voice.cutoff = value;
      if (smooth) voice.filter?.frequency.setTargetAtTime(value, now, 0.05);
    }
  }

  /**
   * Clamp occlusion and ramp the positioned voice's combined cutoff and gain.
   *
   * @param id Sound handle; unknown and non-positioned voices are ignored.
   * @param amount Occlusion, clamped to 0..1.
   * @param fadeMs Ramp duration in milliseconds.
   */
  function setOcclusion(id: number, amount: number, fadeMs = 0): void {
    const voice = byId.get(id);
    if (!voice?.positioned || !voice.filter) return;
    voice.occlusion = Math.max(0, Math.min(1, amount));
    updateCutoff(voice, 0, false);
    const now = context.currentTime;
    rampParam(voice.filter.frequency, voice.cutoff, now, fadeMs);
    rampParam(voice.gain.gain, voice.volume * (1 - 0.4 * voice.occlusion), now, fadeMs);
  }

  return {
    stats() {
      let voices = 0;
      let reserved = 0;
      for (const voice of active) {
        if (voice.fading) continue;
        voices += 1;
        if (voice.reserved) reserved += 1;
      }
      return { voices, reserved, ...concurrency.stats() };
    },
    context,
    buses,
    music,
    setBusFx,
    setOcclusion,
    ended,
    decode,
    play,
    stop,
    setListener,
    setVolume,
    update,
    resume,
    dispose,
  };
}
