import type { GameContext } from '../../../defineGame';
import type { AudioBus } from '../../../types';
import type { ActorComponent, ComponentOptions } from '../../components';
import { describeComponent } from '../../componentCatalog';
import type { ActorHandle } from '../../types';

/**
 * Playback settings for an entity-attached sound.
 *
 * @example const options: AudioComponentOptions = { autoPlay: true };
 */
export interface AudioComponentOptions extends ComponentOptions {
  autoPlay?: boolean;
  looping?: boolean;
  volume?: number;
  pitch?: number;
  bus?: AudioBus;
}
interface SoundState {
  audioComponent: true;
  asset: number;
  sound: number;
  started: boolean;
  autoPlay: boolean;
  entity: number;
  looping: boolean;
  volume: number;
  pitch: number;
  bus: AudioBus;
}

/**
 * Attach playback to this component's entity. Autoplay defaults to false and runs on the first step.
 *
 * @param asset Manifest audio id.
 * @param opts Playback and attachment settings.
 * @returns An entity-attached audio component.
 * @example const sound = audioComponent('wind', { autoPlay: true, looping: true });
 */
export function audioComponent(asset: string, opts: AudioComponentOptions = {}): ActorComponent {
  const volume = opts.volume ?? 1,
    pitch = opts.pitch ?? 1;
  if (!Number.isFinite(volume) || volume < 0 || volume > 1 || !Number.isFinite(pitch) || pitch <= 0)
    throw new Error('Invalid audio component volume or pitch');
  return {
    ...opts,
    kind: 'scene',
    create(self, ctx, name) {
      self.state[name] = {
        audioComponent: true,
        asset: ctx.assetId(asset),
        sound: 0,
        started: false,
        autoPlay: opts.autoPlay ?? false,
        entity: self.component(name),
        looping: opts.looping ?? false,
        volume,
        pitch,
        bus: opts.bus ?? 'sfx',
      } satisfies SoundState;
    },
    step(self, ctx, name) {
      const state = soundState(self, name);
      for (let i = 0; i < ctx.events.length; i++) {
        const event = ctx.events[i];
        if (event.tag === 'sound-ended' && event.val.sound === state.sound) state.sound = 0;
      }
      if (!state.started) {
        state.started = true;
        if (state.autoPlay) playSound(ctx, self, name);
      }
    },
    destroy(self, ctx, name) {
      stopSound(ctx, self, name);
    },
  };
}

/**
 * Restart a sound, selecting the first audio component by default.
 *
 * @param ctx Current context.
 * @param actor Owning actor.
 * @param component Audio component name.
 * @example playSound(ctx, actor);
 */
export function playSound(ctx: GameContext, actor: ActorHandle, component?: string): void {
  if (ctx.net.role === 'client' || !actor.alive) return;
  const state = soundState(actor, component);
  state.started = true;
  if (state.sound) ctx.audio.stop(state.sound);
  state.sound = ctx.audio.play(state.asset, state);
}

/**
 * Stop once, optionally fading out; also cancels pending autoplay.
 *
 * @param ctx Current context.
 * @param actor Owning actor.
 * @param component Audio component name.
 * @param fadeMs Fade duration in milliseconds.
 * @example stopSound(ctx, actor, 'sound', 100);
 */
export function stopSound(
  ctx: GameContext,
  actor: ActorHandle,
  component?: string,
  fadeMs = 0,
): void {
  if (ctx.net.role === 'client') return;
  const state = soundState(actor, component);
  state.started = true;
  if (state.sound) ctx.audio.stop(state.sound, fadeMs);
  state.sound = 0;
}

/**
 * Read playback status after the latest sound-ended events.
 *
 * @param actor Owning actor.
 * @param component Audio component name.
 * @returns Whether the sound remains live.
 * @example const playing = isSoundPlaying(actor);
 */
export function isSoundPlaying(actor: ActorHandle, component?: string): boolean {
  return actor.alive && soundState(actor, component).sound !== 0;
}

/**
 * @param actor Owning actor. @param component Optional component name. @returns Serialized playback state.
 * @param component
 */
function soundState(actor: ActorHandle, component?: string): SoundState {
  if (component !== undefined) {
    actor.component(component);
    const state = actor.state[component] as SoundState | undefined;
    if (!state?.audioComponent) throw new Error(`Not an audio component: ${component}`);
    return state;
  }
  for (let i = 0; i < actor.class.order.length; i++) {
    const state = actor.state[actor.class.order[i]] as SoundState | undefined;
    if (state?.audioComponent) return state;
  }
  throw new Error('Actor has no audio component');
}

describeComponent({
  name: 'audioComponent',
  description: 'Entity-attached sound with snapshot-safe playback and deterministic cleanup.',

  options: {
    asset: { description: 'Manifest audio id.', type: 'string' },
    attach: { description: 'Parent component name.', type: 'string' },
    offset: { description: 'Local translation.', type: 'vec3', unit: 'metres' },
    rotation: { description: 'Local quaternion.', type: 'object' },
    scale: { description: 'Local scale.', type: 'vec3' },
    autoPlay: { description: 'Start on the first actor step; defaults to false.', type: 'boolean' },
    looping: { description: 'Loop playback; defaults to false.', type: 'boolean' },
    volume: { description: 'Linear gain; defaults to one.', type: 'number', min: 0, max: 1 },
    pitch: { description: 'Positive playback rate; defaults to one.', type: 'number', min: 0 },
    bus: {
      description: 'Mixer bus; defaults to sfx.',
      type: 'enum',
      values: ['master', 'music', 'sfx', 'voice', 'ui'],
    },
  },
});
