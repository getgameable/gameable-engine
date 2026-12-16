import '../../save';
import type { GameContext } from '../../../defineGame';
import type { PostSettings } from '../../../vfx';
import { registerGameplayPart } from '../../../gameplay/registry';
import { requireRuntime } from '../../../state';
import { actorState } from '../../state';
import { actorContains } from '../../overlaps';
import { afterAttachmentSteps } from '../../stepHooks';
import type { ActorHandle } from '../../types';

const scalarKeys = [
  'bloom',
  'bloomThreshold',
  'bloomRadius',
  'exposure',
  'contrast',
  'saturation',
  'vignette',
  'fogDensity',
] as const;
const vectorKeys = ['tint', 'fogColor'] as const;
type CompletePost = Required<PostSettings>;
type PostOverrides = {
  [K in keyof PostSettings]:
    | PostSettings[K]
    | (K extends 'tint' | 'fogColor' ? readonly [number, number, number] : never)
    | null;
};
interface Composer {
  sent: boolean;
  current: CompletePost;
  last: CompletePost;
  volumes: ActorHandle[];
}
const states = new WeakMap<object, Composer>();

/**
 * Create neutral, complete post settings outside steady-state composition.
 *
 * @returns Neutral post settings.
 */
function neutral(): CompletePost {
  return {
    reset: true,
    bloom: 0,
    bloomThreshold: 1,
    bloomRadius: 0.4,
    exposure: 1,
    toneMapping: 'none',
    contrast: 1,
    saturation: 1,
    tint: { x: 1, y: 1, z: 1 },
    vignette: 0,
    fogColor: { x: 0.5, y: 0.55, z: 0.6 },
    fogDensity: 0,
  };
}
const defaults = neutral();

/**
 * Warm the per-guest composer when a volume or fog is created.
 *
 * @example preparePostComposer();
 */
export function preparePostComposer(): void {
  const rt = requireRuntime();
  if (!states.has(rt))
    states.set(rt, { sent: false, current: neutral(), last: neutral(), volumes: [] });
}

/**
 * Copy partial settings, preserving vector objects and unspecified fields.
 *
 * @param target Reused composition object.
 * @param source Optional overrides.
 */
function apply(target: CompletePost, source: PostOverrides): void {
  for (let i = 0; i < scalarKeys.length; i++) {
    const key = scalarKeys[i];
    const value = source[key];
    if (value !== undefined && value !== null) target[key] = value;
  }
  if (source.toneMapping !== undefined && source.toneMapping !== null)
    target.toneMapping = source.toneMapping;
  for (let i = 0; i < vectorKeys.length; i++) {
    const key = vectorKeys[i];
    const value = source[key];
    if (value) {
      target[key].x = 'x' in value ? value.x : value[0];
      target[key].y = 'y' in value ? value.y : value[1];
      target[key].z = 'z' in value ? value.z : value[2];
    }
  }
}

/**
 * Compare fields without temporary arrays or serialization.
 *
 * @param a Composed settings.
 * @param b Last emitted settings.
 * @returns Whether all settings match.
 */
function equal(a: CompletePost, b: CompletePost): boolean {
  if (a.toneMapping !== b.toneMapping) return false;
  for (let i = 0; i < scalarKeys.length; i++) {
    const key = scalarKeys[i];
    if (a[key] !== b[key]) return false;
  }
  for (let i = 0; i < vectorKeys.length; i++) {
    const key = vectorKeys[i];
    if (a[key].x !== b[key].x || a[key].y !== b[key].y || a[key].z !== b[key].z) return false;
  }
  return true;
}

/**
 * Compose after attachments: neutral, fog, then volumes in ascending priority.
 * Room authorities have no local view and must never broadcast one player's look.
 * Games using these volumes/fog give this composer ownership of post and should not
 * also call ctx.vfx.post. Without these actors, it never sends anything.
 *
 * @param ctx Fixed-step context.
 * @example composePost(ctx);
 */
export function composePost(ctx: GameContext): void {
  if (ctx.net.role !== 'solo') return;
  const state = states.get(requireRuntime());
  if (!state) return;
  const list = actorState(false)?.list;
  const out = state.current;
  const volumes = state.volumes;
  volumes.length = 0;
  apply(out, defaults);
  let contributors = false;
  if (list)
    for (let i = 0; i < list.length; i++) {
      const actor = list[i];
      if (!actor.alive || actor.pending) continue;
      if (actor.state.postFog) {
        const fog = actor.props as {
          fogDensity: number;
          fogColor: readonly [number, number, number];
        };
        out.fogDensity = fog.fogDensity;
        out.fogColor.x = fog.fogColor[0];
        out.fogColor.y = fog.fogColor[1];
        out.fogColor.z = fog.fogColor[2];
        contributors = true;
      }
      if (!actor.state.postVolume) continue;
      const props = actor.props as PostOverrides & { unbound: boolean; priority: number };
      if (!props.unbound && (!ctx.player || !actorContains(actor, ctx.player))) continue;
      contributors = true;
      // Stable insertion preserves spawn order at equal priorities, without sort callbacks.
      let at = volumes.length;
      while (at > 0 && (volumes[at - 1].props as { priority: number }).priority > props.priority) {
        volumes[at] = volumes[at - 1];
        at--;
      }
      volumes[at] = actor;
    }
  for (let i = 0; i < volumes.length; i++) apply(out, volumes[i].props);
  if ((!state.sent && !contributors) || (state.sent && equal(out, state.last))) return;
  ctx.vfx.post(out);
  apply(state.last, out);
  state.sent = true;
}

afterAttachmentSteps.push(composePost);
registerGameplayPart('postComposer', {
  reset() {
    states.delete(requireRuntime());
  },
  snapshot() {
    const state = states.get(requireRuntime());
    return state ? { sent: state.sent, last: structuredCopy(state.last) } : null;
  },
  restore(value) {
    states.delete(requireRuntime());
    if (value === null || value === undefined) return;
    preparePostComposer();
    const state = states.get(requireRuntime());
    const saved = value as { sent: boolean; last: CompletePost };
    if (state) {
      state.sent = saved.sent;
      apply(state.last, saved.last);
    }
  },
});

/**
 * Detach snapshot vectors; snapshots are outside the frame loop.
 *
 * @param post Last emitted state.
 * @returns Detached post state.
 */
function structuredCopy(post: CompletePost): CompletePost {
  return { ...post, tint: { ...post.tint }, fogColor: { ...post.fogColor } };
}
