/** Room rules run in the guest. XR sends only discrete switch/restart events. */
import {
  actors,
  character,
  defineGame,
  hud,
  input,
  physics,
  prefab,
  Player,
  Transform,
  type GameContext,
} from 'gameable';
import { levels } from './levels/index';

/** First-person capsule; the host owns collisions and tracked head poses.
 * @example ctx.spawn(Visitor, { x: 0, y: 0.85, z: 2.5 });
 */
export const Visitor = prefab({
  name: 'visitor',
  body: {
    shape: 'capsule',
    dims: [0.25, 0.6],
    kind: 'character',
    mass: 70,
    layer: { player: true },
    mask: { defaultLayer: true, staticGeometry: true },
    flags: { lockRotation: true, noSleep: true },
  },
  components: [Player],
});
let greeted = false;
let initialHud = true;
let greeting = 'Welcome! Try the props, press the button, then pull the lever to open the door.';
let xrActive = false;
let buttonWasOn = false;
let shownDoor = false;
let presses = 0;
const propNames = ['prop1', 'prop2', 'prop3'];
const switches = ['button', 'lever'];
const model = { presses: 0, door: 0, greeting: '', props: [0, 0, 0], restarts: 0 };

function actorPlayerX(entity: number): number {
  return Transform.x[entity];
}
function actorPlayerZ(entity: number): number {
  return Transform.z[entity];
}
function activate(name: string, ctx: GameContext): void {
  const actor = actors.named(name);
  if (actor && ctx.player) actor.class.spec.onInteract?.(actor, ctx.player, ctx);
}
function signal(name: string): boolean {
  return (actors.named(name)?.state.signal as { on: boolean } | undefined)?.on === true;
}
function publish(): void {
  model.presses = presses;
  model.door = signal('lever') ? 1 : 0;
  model.greeting = greeted ? greeting : '';
  hud.set(model);
}
function restart(ctx: GameContext): void {
  model.restarts++;
  if (signal('lever')) activate('lever', ctx);
  if (signal('button')) activate('button', ctx);
  for (let i = 1; i <= 3; i++) {
    const prop = actors.named(propNames[i - 1]);
    if (prop) physics.teleport(prop.entity, -1 + i * 0.5, 0.9, 0.5);
  }
  presses = 0;
  buttonWasOn = false;
  shownDoor = false;
  if (ctx.player) physics.teleport(ctx.player, 0, 0.85, 2.5);
  publish();
}

export default defineGame({
  features: { characters: true },
  assets: ['char.visit'],
  world: { maxEntities: 128, gravity: -9.81 },
  levels,
  startLevel: 'main',
  player: {
    prefab: Visitor,
    spawn: { playerStart: 'visitorStart' },
    camera: 'firstPerson',
    eyeHeight: 0.75,
    sensitivity: 0.0022,
  },
  actions: {
    use: { keys: ['E'], gamepad: [0], touch: 'button:USE' },
    grab: { keys: ['G'], gamepad: [6], touch: 'button:GRAB' },
    restart: { keys: ['R'], gamepad: [3], touch: 'button:RESTART' },
  },
  init() {
    greeted = xrActive = buttonWasOn = shownDoor = false;
    greeting = 'Welcome! Try the props, press the button, then pull the lever to open the door.';
    presses = 0;
    model.restarts = 0;
    initialHud = true;
    for (let i = 0; i < 3; i++) model.props[i] = actors.named(propNames[i])?.entity ?? 0;
    publish();
  },
  update(ctx) {
    for (const event of ctx.events) {
      if (event.tag !== 'conversation-event' || event.val.entity !== 1) continue;
      const text = event.val.text;
      if (text.startsWith('greeting:')) greeting = text.slice(9);
      else if (text === 'ready' && !greeted) {
        greeted = true;
        character.say(1, greeting);
        publish();
      } else if (text === 'xr:on') {
        xrActive = true;
        if (ctx.player) {
          physics.moveCharacter(ctx.player, 0, 0, 0);
          physics.setEnabled(ctx.player, false);
        }
      } else if (text === 'xr:off') {
        xrActive = false;
        if (ctx.player) physics.setEnabled(ctx.player, true);
      } else if (ctx.started && text === 'press:button') activate('button', ctx);
      else if (ctx.started && text === 'pull:lever') activate('lever', ctx);
      else if (text === 'restart') restart(ctx);
    }
    if (initialHud) {
      publish();
      initialHud = false;
    }
    if (!ctx.started) return;
    if (input.action('restart').pressed) restart(ctx);
    if (!xrActive && ctx.player) {
      const move = input.axis2('A', 'D', 'S', 'W');
      const yaw = ctx.camera.look.yaw;
      physics.moveCharacter(
        ctx.player,
        (move.x * Math.cos(yaw) - move.y * Math.sin(yaw)) * 1.5,
        0,
        (-move.x * Math.sin(yaw) - move.y * Math.cos(yaw)) * 1.5,
        false,
      );
      // The premade interaction component handles E / Tap. Gamepad USE shares it.
      if (input.action('use').pressed && !input.pressed('E')) {
        for (const name of switches) {
          const actor = actors.named(name);
          if (
            actor &&
            Math.hypot(
              actor.position.x - (ctx.player ? actorPlayerX(ctx.player) : 0),
              actor.position.z - actorPlayerZ(ctx.player),
            ) < 2
          ) {
            activate(name, ctx);
            break;
          }
        }
      }
    }
    const on = signal('button');
    if (on && !buttonWasOn) {
      presses++;
      const prop = actors.named('prop2');
      if (prop) physics.applyImpulse(prop.entity, 0, 2, 0);
      publish();
    }
    buttonWasOn = on;
    if (signal('lever') !== shownDoor) {
      shownDoor = signal('lever');
      publish();
    }
  },
});
