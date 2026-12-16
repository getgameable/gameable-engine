/**
 * The pooled objects `TransientCommands` copies into, one factory per command.
 *
 * A slot is a command object plus whatever it owns for its optional or list
 * fields, so a copy never has to allocate once the slot exists.
 */
import type { EffectCmd, PostCmd, Command, PlaySoundCmd, Quat, SayCmd, Vec3 } from '@gameable/sdk';

/** The command variant with tag `T`. */
type Cmd<T extends Command['tag']> = Extract<Command, { tag: T }>;

/** A pooled command with the vector it owns for an optional field. */
export interface WithVec<C> {
  /** The command handed out. */
  readonly cmd: C;
  /** The owned vector its optional field points at when present. */
  readonly vec: Vec3;
}

const vec = (): Vec3 => ({ x: 0, y: 0, z: 0 });
const quat = (): Quat => ({ x: 0, y: 0, z: 0, w: 1 });

/** @returns A fresh `say` slot. */
export const say = (): { tag: 'say'; val: SayCmd } => ({
  tag: 'say',
  val: { entity: 0, text: '', audio: undefined, visemes: undefined },
});

/** @returns A fresh `play-sound` slot. */
export const playSound = (): WithVec<{ tag: 'play-sound'; val: PlaySoundCmd }> => ({
  cmd: {
    tag: 'play-sound',
    val: { sound: 0, asset: 0, volume: 1, pitch: 1, looping: false, bus: 'sfx' },
  },
  vec: vec(),
});

/** @returns A fresh `stop-sound` slot. */
export const stopSound = (): Cmd<'stop-sound'> => ({
  tag: 'stop-sound',
  val: { sound: 0, fadeMs: 0 },
});

/** @returns A fresh `set-listener` slot. */
export const setListener = (): Cmd<'set-listener'> => ({
  tag: 'set-listener',
  val: { position: vec(), rotation: quat(), velocity: vec() },
});

/** @returns A fresh `load-asset` slot. */
export const loadAsset = (): Cmd<'load-asset'> => ({
  tag: 'load-asset',
  val: { asset: 0, priority: 0 },
});

/** @returns A fresh play-music slot. */
export const playMusic = (): Cmd<'play-music'> => ({
  tag: 'play-music',
  val: {
    tracks: [],
    stems: [],
    stemGains: [],
    bpm: 0,
    beatsPerBar: 4,
    firstBeat: 0,
    fadeMs: 0,
    start: 'now',
    looping: false,
    volume: 1,
  },
});

/** @returns A fresh stop-music slot. */
export const stopMusic = (): Cmd<'stop-music'> => ({ tag: 'stop-music', val: 0 });

/** @returns A fresh set-music-layer slot. */
export const setMusicLayer = (): Cmd<'set-music-layer'> => ({
  tag: 'set-music-layer',
  val: { layer: 0, gain: 1, fadeMs: 0 },
});

/** @returns A fresh play-sound-on-beat slot. */
export const playSoundOnBeat = (): Cmd<'play-sound-on-beat'> => ({
  tag: 'play-sound-on-beat',
  val: { sound: 0, asset: 0, quantize: 'beat', subdivision: 1, volume: 1, bus: 'sfx' },
});

/** @returns A fresh set-bus-fx slot. */
export const setBusFx = (): Cmd<'set-bus-fx'> => ({
  tag: 'set-bus-fx',
  val: {
    bus: 'sfx',
    preset: 'dry',
    reverb: undefined,
    lowpassHz: undefined,
    highpassHz: undefined,
    compressor: undefined,
    fadeMs: 0,
  },
});

/** @returns A fresh set-sound-occlusion slot. */
export const setSoundOcclusion = (): Cmd<'set-sound-occlusion'> => ({
  tag: 'set-sound-occlusion',
  val: { sound: 0, amount: 0, fadeMs: 0 },
});

/** @returns A fresh effect slot with an owned optional tint. */
export const effect = (): WithVec<Cmd<'effect'>> => ({
  cmd: {
    tag: 'effect',
    val: {
      action: 'play',
      effect: 0,
      preset: '',
      position: vec(),
      direction: vec(),
      entity: undefined,
      scale: 1,
      intensity: 1,
      tint: undefined,
    } satisfies EffectCmd,
  },
  vec: vec(),
});

/** @returns A fresh post slot with owned optional vectors. */
export const setPost = (): { cmd: Cmd<'set-post'>; tint: Vec3; fogColor: Vec3 } => ({
  cmd: {
    tag: 'set-post',
    val: {
      reset: false,
      bloom: undefined,
      bloomThreshold: undefined,
      bloomRadius: undefined,
      exposure: undefined,
      toneMapping: undefined,
      contrast: undefined,
      saturation: undefined,
      tint: undefined,
      vignette: undefined,
      fogColor: undefined,
      fogDensity: undefined,
    } satisfies PostCmd,
  },
  tint: vec(),
  fogColor: vec(),
});
