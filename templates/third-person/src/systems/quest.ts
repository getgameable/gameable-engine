/** Quest notices and HUD composition; selection and movement belong to the SDK actors. */
import {
  activeRuntime,
  actors,
  configureGameplayActors,
  createInventory,
  createTimers,
  playtest,
  type GameContext,
} from 'gameable';
import { dialogueFor } from './dialogue';
import { eachPlayer, type PlayerView } from './players';

interface QuestSeat {
  id: number;
  entity: number;
  target: number;
  prompt: string;
  message: string;
  notice: ReturnType<typeof createTimers>;
  hud: GameContext['hud'] | null;
  send: GameContext['hud']['set'] | null;
  capture: GameContext['hud']['set'];
}
const seats: QuestSeat[] = [];
export const questState = { chestsOpened: 0, escaped: false };
export let inventory = createInventory({ owners: 1, slots: 1, items: [{ id: 'key' }] });

/** Allocate each seat's HUD adapter once in init, before actor hooks run. */
export function resetQuest(ctx: GameContext): void {
  for (const seat of seats) {
    seat.notice.reset();
    if (seat.hud && seat.send) seat.hud.set = seat.send;
  }
  seats.length = 0;
  questState.chestsOpened = 0;
  questState.escaped = false;
  const owners = activeRuntime().net.maxPlayers + 1;
  inventory = createInventory({ owners, slots: 1, items: [{ id: 'key' }] });
  configureGameplayActors(ctx, { inventory });
  for (let id = 0; id < owners; id += 1) {
    const seat: QuestSeat = {
      id,
      entity: 0,
      target: 0,
      prompt: '',
      message: '',
      // Separate clocks keep a seat without a hero paused, as eachPlayer does.
      notice: createTimers({
        capacity: 1,
        onFire() {
          seat.message = '';
        },
      }),
      hud: null,
      send: null,
      capture(model) {
        // Premade Interactable supplies target + text.prompt. Compose that intent
        // with the adventure HUD, retaining its selection rather than searching again.
        if (typeof model.target === 'number') {
          seat.target = model.target;
          const text = model.text as { prompt?: string } | undefined;
          seat.prompt = text?.prompt ?? '';
          const target = actors.of(seat.target);
          const input = ctx.player ? ctx.input : ctx.players.get(id)?.input;
          if (
            target?.class.name === 'Door' &&
            'lockedBy' in target.props &&
            'enabled' in target.props &&
            (input?.pressed('E') || input?.pressed('Tap'))
          ) {
            const lock = target.props.lockedBy;
            // Reserve a successful use before the next room seat selects: the
            // premade hook still opens it, and two simultaneous presses cannot toggle it shut.
            if (typeof lock === 'string' && (!lock || inventory.has(id, lock)))
              target.props.enabled = false;
          }
          return true;
        }
        return seat.send?.(model) ?? false;
      },
    };
    seats.push(seat);
  }
}

/** Resolve a player entity to its preallocated quest seat. */
export function questForEntity(ctx: GameContext, entity: number): QuestSeat {
  if (entity === ctx.player && entity !== 0) return seats[0];
  for (let i = 0; i < ctx.players.list.length; i += 1) {
    const player = ctx.players.list[i];
    if (player.entity === entity) return seats[player.id];
  }
  throw new Error('Interaction requires a player');
}

/** The Adventure actor runs first so new room seats compose prompts on their first frame. */
export function composePrompts(ctx: GameContext): void {
  eachPlayer(ctx, prepare);
}
function prepare(_ctx: GameContext, who: PlayerView): void {
  const seat = seats[who.id];
  if (seat.entity !== who.entity) {
    if (seat.entity !== 0) inventory.clear(who.id);
    seat.entity = who.entity;
    seat.target = 0;
    seat.prompt = seat.message = '';
    seat.notice.cancel(0);
  }
  if (seat.hud === who.hud) return;
  seat.hud = who.hud;
  // SDK HUD facades close over their target; set never reads this.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  seat.send = who.hud.set;
  who.hud.set = seat.capture;
}

/** A transient notice for the player who acted. */
export function notify(ctx: GameContext, seat: QuestSeat, text: string): void {
  seat.message = text;
  const frames = Math.round(Number(ctx.rules.messageSeconds ?? 2.5) / ctx.dt);
  seat.notice.cancel(0);
  // A nonpositive or nonfinite frame count never expired the original notice.
  if (frames > 0 && Number.isFinite(frames)) seat.notice.start(ctx, 0, frames * ctx.dt);
}

/** HUD-facing quest seat; prompt selection is populated by Interactable. */
export function questFor(who: Pick<PlayerView, 'id'>): QuestSeat {
  return seats[who.id];
}

/** Track completion by the exit's actual transform, and expire player notices. */
export function questSystem(ctx: GameContext): void {
  const door = actors.named('exit');
  const finish = actors.named('exitOpen');
  if (door && finish && door.position.x >= finish.position.x - 0.001) {
    questState.escaped = true;
  }
  eachPlayer(ctx, updateSeat);
}
function updateSeat(ctx: GameContext, who: PlayerView): void {
  const seat = seats[who.id];
  seat.notice.step(ctx);
  const target = actors.of(seat.target);
  if (target?.class.name === 'Door') {
    if (seat.prompt === 'Locked') {
      seat.prompt = 'E: door is locked';
      if (who.input.pressed('E') || who.input.pressed('Tap'))
        notify(ctx, seat, 'Locked. One of the chests has the key.');
    } else if ((who.input.pressed('E') || who.input.pressed('Tap')) && !questState.escaped) {
      ctx.audio.play('sfx.door', { entity: target.entity, volume: 0.8 });
      notify(ctx, seat, 'The door grinds sideways.');
      playtest.win('door opened');
    }
  }
  if (dialogueFor(who).active) seat.prompt = '';
}
