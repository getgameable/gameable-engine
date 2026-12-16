import { describeComponent } from '../../componentCatalog';
import { defineActor, markPremadeActor } from '../../registry';
import { scene } from '../../components';
import { actors } from '../../query';
import type { ActorComponent } from '../../components';
import type { ActorHandle } from '../../types';
import type { GameContext } from '../../../defineGame';
import { Transform } from '../../../ecs';
import { actorAsset } from './visual';
import { services } from './services';
import { activeRuntime } from '../../../runtime';
import { registerActorPart } from '../../state';
import type { GameplayPart } from '../../../gameplay/steps';

/**
 * Interaction tuning. Action is a keyboard/touch action name supported by the input facade; default E.
 *
 * @example const props: InteractableProps = {prompt: 'Open', range: 2, facingDegrees: 75, action: 'E', once: false, enabled: true, asset: ''};
 */
export interface InteractableProps {
  prompt: string;
  range: number;
  facingDegrees: number;
  action: string;
  once: boolean;
  enabled: boolean;
  asset?: string;
}
interface Interaction {
  used: boolean;
}
interface PromptState {
  frame: number;
  noticeUntil: number;
  model: { text: { prompt: string }; target: number };
  notice: { text: { prompt: string; message: string }; target: number };
}
const prompts = new WeakMap<object, (PromptState | undefined)[]>();
/**
 * Snapshot the per-seat notices and forget the once-per-frame guard, so a restored frame selects again.
 *
 * @param states This world's prompt states.
 * @returns Snapshot lifecycle for registerActorPart.
 */
function promptPart(states: PromptState[]): GameplayPart {
  return {
    reset() {
      for (const state of states) {
        state.frame = -1;
        state.noticeUntil = 0;
        state.notice.text.message = '';
      }
    },
    snapshot() {
      return states.map((state) => [state.noticeUntil, state.notice.text.message]);
    },
    restore(value) {
      this.reset();
      if (!Array.isArray(value)) return;
      for (let seat = 0; seat < states.length; seat++) {
        const saved = value[seat] as [number, string] | undefined;
        if (!saved) continue;
        states[seat].noticeUntil = saved[0];
        states[seat].notice.text.message = saved[1];
      }
    },
  };
}
/**
 * Select the nearest eligible actor in the camera's forward cone, once per player/frame.
 *
 * @param ctx Current guest context.
 * @param who Player entity id.
 * @param yaw Camera yaw in radians.
 * @param seat Player seat index.
 * @param input This player’s input facade.
 * @param hud This player’s HUD facade.
 */
function select(
  ctx: GameContext,
  who: number,
  yaw: number,
  seat: number,
  input: GameContext['input'],
  hud: GameContext['hud'],
): void {
  const states = prompts.get(ctx.world);
  const state = states?.[seat];
  if (!state) return;
  if (state.frame === ctx.frame) return;
  state.frame = ctx.frame;
  let nearest: ActorHandle<InteractableProps> | null = null,
    distance = Infinity,
    promptText = '';
  const all = actors.all(),
    fx = -Math.sin(yaw),
    fz = -Math.cos(yaw);
  for (let i = 0; i < all.length; i++) {
    const candidate = all[i];
    if (!candidate.state.interactable) continue;
    const self = candidate as ActorHandle<InteractableProps>,
      p = self.props,
      s = self.state.interactable as Interaction;
    if (!p.enabled || (p.once && s.used)) continue;
    const dx = self.position.x - Transform.x[who],
      dy = self.position.y - Transform.y[who],
      dz = self.position.z - Transform.z[who],
      planar = dx * dx + dz * dz;
    if (planar > p.range * p.range || planar >= distance || Math.abs(dy) > p.range) continue;
    const length = Math.sqrt(planar);
    if (length > 0 && (dx * fx + dz * fz) / length < Math.cos((p.facingDegrees * Math.PI) / 180))
      continue;
    const prompt = interactionPrompt(self, seat, ctx);
    if (prompt === null) continue;
    nearest = self;
    promptText = prompt;
    distance = planar;
  }
  state.model.target = nearest?.entity ?? 0;
  state.model.text.prompt = promptText;
  if (
    nearest &&
    ((activeRuntime().inputActions.map.has(nearest.props.action) &&
      input.action(nearest.props.action).pressed) ||
      input.pressed(nearest.props.action) ||
      (nearest.props.action === 'E' && input.pressed('Tap')))
  ) {
    nearest.class.spec.onInteract?.(nearest, who, ctx);
    (nearest.state.interactable as Interaction).used = true;
    // Interaction can change eligibility or prompt text in the same frame.
    const prompt = interactionPrompt(nearest, seat, ctx);
    state.model.text.prompt = prompt ?? '';
    if (prompt === null) state.model.target = 0;
  }
  if (ctx.frame < state.noticeUntil) {
    state.notice.text.prompt = state.model.text.prompt;
    state.notice.target = state.model.target;
    hud.set(state.notice);
  } else hud.set(state.model);
}
/**
 * Dynamic prompt override, used by Door without embedding a function in JSON props.
 *
 * @param self Actor instance.
 * @param seat Player seat index.
 * @param ctx Current guest context.
 * @returns The prompt to display.
 */
function interactionPrompt(
  self: ActorHandle<InteractableProps>,
  seat: number,
  ctx: GameContext,
): string | null {
  if (self.class.spec.interactPrompt) return self.class.spec.interactPrompt(self, seat, ctx);
  const lock = (self.props as InteractableProps & { lockedBy?: string }).lockedBy;
  if (lock && !services(ctx).inventory?.has(seat, lock)) return 'Locked';
  return self.props.prompt;
}
/**
 * Add interaction to any actor; its props include InteractableProps and its spec supplies onInteract.
 * The actor runtime's optional onInteract hook keeps callbacks out of level JSON.
 *
 * @example const Terminal = defineActor('Terminal', {components: {root: scene(), use: interactable()}, props: {prompt: 'Use',range: 2,facingDegrees: 75,action: 'E',once: false,enabled: true}, onInteract(self, who, ctx) { console.log(who); }});
 * @returns The reusable component declaration.
 */
export function interactable(): ActorComponent {
  return {
    kind: 'scene',
    destroy(self, ctx) {
      const states = prompts.get(ctx.world);
      if (!states) return;
      for (let seat = 0; seat < states.length; seat++) {
        const state = states[seat];
        if (state?.model.target !== self.entity) continue;
        state.model.target = 0;
        state.model.text.prompt = '';
        if (ctx.player && seat === 0) ctx.hud.set(state.model);
        else ctx.players.get(seat)?.hud.set(state.model);
      }
    },
    create(self, ctx) {
      self.state.interactable = { used: false } satisfies Interaction;
      // Allocate prompt models during construction, rather than in the selection loop.
      if (!prompts.has(ctx.world)) {
        const states: PromptState[] = [];
        for (let seat = 0; seat <= activeRuntime().net.maxPlayers; seat++)
          states.push({
            frame: -1,
            noticeUntil: 0,
            model: { text: { prompt: '' }, target: 0 },
            notice: { text: { prompt: '', message: '' }, target: 0 },
          });
        prompts.set(ctx.world, states);
        registerActorPart('interaction-prompts', promptPart(states));
      }
    },
    step(_self, ctx) {
      if (ctx.player) select(ctx, ctx.player, ctx.camera.look.yaw, 0, ctx.input, ctx.hud);
      const players = ctx.players.list;
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        if (p.entity) select(ctx, p.entity, p.camera.look.yaw, p.id, p.input, p.hud);
      }
    },
  };
}
/**
 * Ready interaction point; derive a class with onInteract for game-specific behavior.
 *
 * @example const Switch = defineActor('Switch', {...Interactable.spec, onInteract(self, who, ctx) { self.props.enabled = false; }});
 */
export const Interactable = defineActor<InteractableProps>('Interactable', {
  description:
    'Ready interaction point; derive a class with onInteract for game-specific behavior.',
  category: 'Gameplay',

  propsMeta: {
    prompt: {
      description: 'HUD prompt for the nearest eligible interaction.',
    },
    range: {
      description: 'Planar reach and maximum vertical separation in metres.',
      unit: 'metres',
      min: 0,
    },
    facingDegrees: {
      description: 'Maximum angle from camera forward, degrees.',
      unit: 'degrees',
      min: 0,
      max: 180,
    },
    action: {
      description: 'Input action/key; E also accepts Tap.',
    },
    once: {
      description: 'Allow use once per player.',
    },
    enabled: {
      description: 'Whether the actor can apply its behaviour.',
    },
    asset: {
      description: 'Manifest mesh id; empty means no mesh.',
    },
  },
  events: [
    {
      name: 'onInteract',
      description: 'Called when an eligible player activates the interaction.',
    },
  ],

  components: { root: scene(), interaction: interactable() },
  props: {
    prompt: 'E: interact',
    range: 2,
    facingDegrees: 75,
    action: 'E',
    once: false,
    enabled: true,
    asset: '',
  },
  construct(self, ctx) {
    actorAsset(self, ctx, self.props.asset ?? '');
  },
});

markPremadeActor(Interactable);

describeComponent({
  name: 'interactable',
  description:
    'Select the nearest eligible actor in the camera cone and invoke its interaction hook.',

  options: {
    prompt: {
      description: 'Actor prop: HUD prompt.',
      type: 'string',
    },
    range: {
      description: 'Actor prop: planar reach and maximum vertical separation.',
      type: 'number',
      min: 0,
      unit: 'metres',
    },
    facingDegrees: {
      description: 'Actor prop: maximum camera cone angle.',
      type: 'number',
      min: 0,
      max: 180,
      unit: 'degrees',
    },
    action: {
      description: 'Actor prop: input action; E also accepts Tap.',
      type: 'string',
    },
    once: {
      description: 'Actor prop: allow use once per player.',
      type: 'boolean',
    },
    enabled: {
      description: 'Actor prop: whether interaction is enabled.',
      type: 'boolean',
    },
  },
  events: [
    {
      name: 'onInteract',
      description: 'Calls the actor spec hook when a player activates interaction.',
    },
  ],
});

/**
 * Publish a short notice to one player using the preallocated interaction model.
 *
 * @param ctx Current guest context.
 * @param seat Player seat index.
 * @param message Notice text.
 * @example interactionNotice(ctx, 0, 'Find the key');
 */
export function interactionNotice(ctx: GameContext, seat: number, message: string): void {
  const state = prompts.get(ctx.world)?.[seat];
  if (!state || !message) return;
  state.notice.text.prompt = state.model.text.prompt;
  state.notice.text.message = message;
  state.notice.target = state.model.target;
  state.noticeUntil = ctx.frame + Math.max(1, Math.round(2 / ctx.dt));
  if (ctx.player && seat === 0) ctx.hud.set(state.notice);
  else ctx.players.get(seat)?.hud.set(state.notice);
}
