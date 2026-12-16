import type { GameContext } from '../../../defineGame';
import type { Vec3, VfxPreset } from '../../../types';
import type { StartOptions } from '../../../vfx';
import type { ActorComponent, ComponentOptions } from '../../components';
import { describeComponent } from '../../componentCatalog';
import type { ActorHandle } from '../../types';

/**
 * Emitter overrides; scale controls particles rather than the component transform.
 *
 * @example const options: ParticleEffectOptions = { autoActivate: false };
 */
export type ParticleEffectOptions = Omit<ComponentOptions, 'scale'> & {
  autoActivate?: boolean;
  scale?: number;
  intensity?: number;
  tint?: readonly [number, number, number];
};
interface EffectState {
  particleEffect: true;
  preset: VfxPreset;
  active: boolean;
  handle: number;
  options: StartOptions;
}
const burstOptions = { scale: 1, intensity: 1, tint: { x: 1, y: 1, z: 1 } };

/**
 * Attach a persistent built-in preset to this component's entity on its first step.
 * The game must declare features: { vfx: true }.
 *
 * @param preset Built-in particle preset.
 * @param opts Emitter and attachment overrides.
 * @returns Scene component owning the emitter handle.
 * @example const flame = particleEffect('fire', { offset: [0, 1, 0] });
 */
export function particleEffect(
  preset: VfxPreset,
  opts: ParticleEffectOptions = {},
): ActorComponent {
  return {
    kind: 'scene',
    attach: opts.attach,
    offset: opts.offset,
    rotation: opts.rotation,
    create(self, _ctx, name) {
      self.state[name] = {
        particleEffect: true,
        preset,
        active: opts.autoActivate ?? true,
        handle: 0,
        options: {
          entity: self.component(name),
          scale: opts.scale ?? 1,
          intensity: opts.intensity ?? 1,
          tint: { x: opts.tint?.[0] ?? 1, y: opts.tint?.[1] ?? 1, z: opts.tint?.[2] ?? 1 },
        },
      } satisfies EffectState;
    },
    step(self, ctx, name) {
      const state = effectState(self, name);
      if (state.active && !state.handle) activateEffect(ctx, self, name);
    },
    destroy(self, ctx, name) {
      deactivateEffect(ctx, self, name);
    },
  };
}

/**
 * Activate once; omitting the name selects the first ParticleEffect component.
 *
 * @param ctx Current context.
 * @param actor Owning actor.
 * @param component Component name.
 * @example activateEffect(ctx, torch, 'flame');
 */
export function activateEffect(ctx: GameContext, actor: ActorHandle, component?: string): void {
  if (ctx.net.role === 'client' || !actor.alive) return;
  const state = effectState(actor, component);
  state.active = true;
  if (!state.handle) state.handle = ctx.vfx.start(state.preset, state.options);
}

/**
 * Stop the held emitter exactly once, including component destruction.
 *
 * @param ctx Current context.
 * @param actor Owning actor.
 * @param component Component name.
 * @example deactivateEffect(ctx, torch);
 */
export function deactivateEffect(ctx: GameContext, actor: ActorHandle, component?: string): void {
  if (ctx.net.role === 'client') return;
  const state = effectState(actor, component);
  state.active = false;
  if (state.handle) {
    const handle = state.handle;
    state.handle = 0;
    ctx.vfx.stop(handle);
  }
}

/**
 * SpawnEmitterAtLocation: emit a one-shot preset without acquiring a handle.
 *
 * @param ctx Current context.
 * @param preset Built-in preset.
 * @param at World position in metres.
 * @param opts Particle overrides.
 * @param opts.scale Particle size multiplier.
 * @param opts.intensity Particle count and brightness multiplier.
 * @param opts.tint Linear RGB particle color.
 * @example spawnEmitterAtLocation(ctx, 'explosion', self.position);
 */
export function spawnEmitterAtLocation(
  ctx: GameContext,
  preset: VfxPreset,
  at: Vec3,
  opts?: { scale?: number; intensity?: number; tint?: readonly [number, number, number] },
): void {
  if (ctx.net.role === 'client') return;
  burstOptions.scale = opts?.scale ?? 1;
  burstOptions.intensity = opts?.intensity ?? 1;
  burstOptions.tint.x = opts?.tint?.[0] ?? 1;
  burstOptions.tint.y = opts?.tint?.[1] ?? 1;
  burstOptions.tint.z = opts?.tint?.[2] ?? 1;
  ctx.vfx.burst(preset, at, burstOptions);
}

/**
 * Resolve serialized component state without caching references across restore.
 *
 * @param actor Owning actor.
 * @param name Optional component name.
 * @returns ParticleEffect state.
 */
function effectState(actor: ActorHandle, name?: string): EffectState {
  if (name === undefined) {
    for (let i = 0; i < actor.class.order.length; i++) {
      const key = actor.class.order[i];
      if ((actor.state[key] as EffectState | undefined)?.particleEffect)
        return effectState(actor, key);
    }
    throw new Error('Actor has no ParticleEffect component');
  }
  actor.component(name);
  const state = actor.state[name] as EffectState | undefined;
  if (!state?.particleEffect) throw new Error(`Not a ParticleEffect component: ${name}`);
  return state;
}

describeComponent({
  name: 'particleEffect',
  description:
    'Entity-attached persistent built-in particle preset; requires features: { vfx: true }.',

  options: {
    preset: {
      description: 'Built-in particle preset.',
      type: 'enum',
      values: ['hit-sparks', 'explosion', 'smoke', 'fire', 'magic', 'dust', 'trail'],
    },
    autoActivate: { description: 'Activate on the first step.', type: 'boolean' },
    scale: { description: 'Particle size multiplier.', type: 'number', min: 0 },
    intensity: { description: 'Particle count and brightness multiplier.', type: 'number', min: 0 },
    tint: { description: 'Linear RGB; values above one glow.', type: 'vec3', min: 0 },
    attach: { description: 'Parent component name.', type: 'string' },
    offset: { description: 'Local translation.', type: 'vec3', unit: 'metres' },
    rotation: { description: 'Local quaternion.', type: 'object' },
  },
});
