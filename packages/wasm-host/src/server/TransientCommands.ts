/**
 * `TransientCommands` — this tick's one-shot commands, copied into a pool.
 *
 * Lines, sounds, the listener and asset preloads change no entity's lasting
 * state, so the world record does not keep them; the replicator forwards them
 * for the tick they were sent on. Material parameters, expressions, look-at
 * and clip weights do last, and live on the record's `visual` instead. The
 * guest reuses its command objects between ticks, so every field is copied
 * into a pooled object rather than referenced.
 */
import type {
  PlayMusicCmd,
  SetMusicLayerCmd,
  PlaySoundOnBeatCmd,
  SetBusFxCmd,
  SetSoundOcclusionCmd,
  EffectCmd,
  PostCmd,
  AssetId,
  AudioBus,
  Command,
  Entity,
  Quat,
  SoundId,
  Vec3,
} from '@gameable/sdk';

import { copyQuat, copyVec } from './copies';
import { Slab } from './Slab';
import * as slots from './transientSlots';

/**
 * The pool and the ordered list of this tick's transient commands.
 *
 * @example
 * ```ts
 * import { TransientCommands } from 'gameable/host/server';
 *
 * const transient = new TransientCommands();
 * transient.say(5, 'hello', undefined, undefined);
 * console.log(transient.list[0].tag); // 'say'
 * transient.rewind();
 * ```
 */
export class TransientCommands {
  /** This tick's copies, in the order the guest sent them. */
  readonly list: Command[] = [];

  private readonly says = new Slab(slots.say);
  private readonly sounds = new Slab(slots.playSound);
  private readonly stops = new Slab(slots.stopSound);
  private readonly listeners = new Slab(slots.setListener);
  private readonly playMusicPool = new Slab(slots.playMusic);
  private readonly stopMusicPool = new Slab(slots.stopMusic);
  private readonly setMusicLayerPool = new Slab(slots.setMusicLayer);
  private readonly playSoundOnBeatPool = new Slab(slots.playSoundOnBeat);
  private readonly setBusFxPool = new Slab(slots.setBusFx);
  private readonly setSoundOcclusionPool = new Slab(slots.setSoundOcclusion);
  private readonly effects = new Slab(slots.effect);
  private readonly posts = new Slab(slots.setPost);
  private readonly loads = new Slab(slots.loadAsset);

  /** Empty the list and make every pooled copy free again. */
  rewind(): void {
    this.list.length = 0;
    this.says.rewind();
    this.sounds.rewind();
    this.stops.rewind();
    this.listeners.rewind();
    this.loads.rewind();
    this.playMusicPool.rewind();
    this.stopMusicPool.rewind();
    this.setMusicLayerPool.rewind();
    this.playSoundOnBeatPool.rewind();
    this.setBusFxPool.rewind();
    this.setSoundOcclusionPool.rewind();
    this.effects.rewind();
    this.posts.rewind();
  }

  /**
   * Copy a `say`.
   *
   * @param entity Speaker.
   * @param text Line.
   * @param audio Clip.
   * @param visemes Track.
   */
  say(entity: Entity, text: string, audio: AssetId | undefined, visemes: string | undefined): void {
    const c = this.says.take();
    c.val.entity = entity;
    c.val.text = text;
    c.val.audio = audio;
    c.val.visemes = visemes;
    this.list.push(c);
  }

  /**
   * Copy a `play-sound`.
   *
   * @param sound Sound handle.
   * @param asset Audio asset.
   * @param entity Emitter, or `undefined`.
   * @param position World position, or `undefined`.
   * @param volume Gain.
   * @param pitch Playback rate.
   * @param looping Whether it loops.
   * @param bus Mixer bus.
   */
  playSound(
    sound: SoundId,
    asset: AssetId,
    entity: Entity | undefined,
    position: Vec3 | undefined,
    volume: number,
    pitch: number,
    looping: boolean,
    bus: AudioBus,
  ): void {
    const slot = this.sounds.take();
    const v = slot.cmd.val;
    v.sound = sound;
    v.asset = asset;
    v.entity = entity;
    v.position = position === undefined ? undefined : copyVec(slot.vec, position);
    v.volume = volume;
    v.pitch = pitch;
    v.looping = looping;
    v.bus = bus;
    this.list.push(slot.cmd);
  }

  /**
   * Copy an effect, including all vectors.
   *
   * @param command Borrowed guest payload.
   */
  effect(command: EffectCmd): void {
    const slot = this.effects.take();
    const c = slot.cmd.val;
    c.action = command.action;
    c.effect = command.effect;
    c.preset = command.preset;
    copyVec(c.position, command.position);
    copyVec(c.direction, command.direction);
    c.entity = command.entity;
    c.scale = command.scale;
    c.intensity = command.intensity;
    c.tint = command.tint === undefined ? undefined : copyVec(slot.vec, command.tint);
    this.list.push(slot.cmd);
  }

  /**
   * Copy partial post settings.
   *
   * @param command Borrowed guest payload.
   */
  setPost(command: PostCmd): void {
    const slot = this.posts.take();
    const c = slot.cmd.val;
    c.reset = command.reset;
    c.bloom = command.bloom;
    c.bloomThreshold = command.bloomThreshold;
    c.bloomRadius = command.bloomRadius;
    c.exposure = command.exposure;
    c.toneMapping = command.toneMapping;
    c.contrast = command.contrast;
    c.saturation = command.saturation;
    c.vignette = command.vignette;
    c.fogDensity = command.fogDensity;
    c.tint = command.tint === undefined ? undefined : copyVec(slot.tint, command.tint);
    c.fogColor =
      command.fogColor === undefined ? undefined : copyVec(slot.fogColor, command.fogColor);
    this.list.push(slot.cmd);
  }

  /**
   * Copy a `stop-sound`.
   *
   * @param sound Sound handle.
   * @param fadeMs Fade-out.
   */
  stopSound(sound: SoundId, fadeMs: number): void {
    const c = this.stops.take();
    c.val.sound = sound;
    c.val.fadeMs = fadeMs;
    this.list.push(c);
  }

  /**
   * Copy a `set-listener`.
   *
   * @param position Where.
   * @param rotation Facing.
   * @param velocity Doppler.
   */
  setListener(position: Vec3, rotation: Quat, velocity: Vec3): void {
    const c = this.listeners.take();
    copyVec(c.val.position, position);
    copyQuat(c.val.rotation, rotation);
    copyVec(c.val.velocity, velocity);
    this.list.push(c);
  }

  /** Copy play-music.
   *
   * @param command Guest payload.
   */
  playMusic(command: PlayMusicCmd): void {
    const c = this.playMusicPool.take();
    c.val.tracks.length = command.tracks.length;
    for (let i = 0; i < command.tracks.length; i += 1) c.val.tracks[i] = command.tracks[i];
    c.val.stems.length = command.stems.length;
    for (let i = 0; i < command.stems.length; i += 1) c.val.stems[i] = command.stems[i];
    c.val.stemGains.length = command.stemGains.length;
    for (let i = 0; i < command.stemGains.length; i += 1) c.val.stemGains[i] = command.stemGains[i];
    c.val.bpm = command.bpm;
    c.val.beatsPerBar = command.beatsPerBar;
    c.val.firstBeat = command.firstBeat;
    c.val.fadeMs = command.fadeMs;
    c.val.start = command.start;
    c.val.looping = command.looping;
    c.val.volume = command.volume;
    this.list.push(c);
  }
  /** Copy stop-music.
   *
   * @param command Guest payload.
   */
  stopMusic(command: number): void {
    const c = this.stopMusicPool.take();
    c.val = command;
    this.list.push(c);
  }
  /** Copy set-music-layer.
   *
   * @param command Guest payload.
   */
  setMusicLayer(command: SetMusicLayerCmd): void {
    const c = this.setMusicLayerPool.take();
    c.val.layer = command.layer;
    c.val.gain = command.gain;
    c.val.fadeMs = command.fadeMs;
    this.list.push(c);
  }
  /** Copy play-sound-on-beat.
   *
   * @param command Guest payload.
   */
  playSoundOnBeat(command: PlaySoundOnBeatCmd): void {
    const c = this.playSoundOnBeatPool.take();
    c.val.sound = command.sound;
    c.val.asset = command.asset;
    c.val.quantize = command.quantize;
    c.val.subdivision = command.subdivision;
    c.val.volume = command.volume;
    c.val.bus = command.bus;
    this.list.push(c);
  }
  /** Copy set-bus-fx.
   *
   * @param command Guest payload.
   */
  setBusFx(command: SetBusFxCmd): void {
    const c = this.setBusFxPool.take();
    c.val.bus = command.bus;
    c.val.preset = command.preset;
    c.val.reverb = command.reverb;
    c.val.lowpassHz = command.lowpassHz;
    c.val.highpassHz = command.highpassHz;
    c.val.compressor = command.compressor;
    c.val.fadeMs = command.fadeMs;
    this.list.push(c);
  }
  /** Copy set-sound-occlusion.
   *
   * @param command Guest payload.
   */
  setSoundOcclusion(command: SetSoundOcclusionCmd): void {
    const c = this.setSoundOcclusionPool.take();
    c.val.sound = command.sound;
    c.val.amount = command.amount;
    c.val.fadeMs = command.fadeMs;
    this.list.push(c);
  }
  /**
   * Copy a `load-asset`.
   *
   * @param asset Asset handle.
   * @param priority Load priority.
   */
  loadAsset(asset: AssetId, priority: number): void {
    const c = this.loads.take();
    c.val.asset = asset;
    c.val.priority = priority;
    this.list.push(c);
  }
}
