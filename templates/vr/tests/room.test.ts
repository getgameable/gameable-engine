import {
  actors,
  createGuest,
  doorState,
  Transform,
  type ActorHandle,
  type DoorCoreProps,
  type GameEvent,
} from 'gameable';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  createMockHost,
  endFrame,
  press,
} from 'gameable/test';
import { describe, expect, it } from 'vitest';
import game from '../src/game';
import level from '../src/level.json';

const event = (text: string): GameEvent => ({
  tag: 'conversation-event',
  val: { entity: 1, kind: 'status', text },
});
function boot() {
  let player = 0;
  let button = false;
  let lever = false;
  let door = '';
  const placed = new Map<string, ActorHandle>();
  const host = createMockHost({ assets: ['char.visit'], raycast: () => null });
  const guest = createGuest(host, {
    ...game,
    update(ctx) {
      game.update?.(ctx);
      player = ctx.player;
      if (placed.size === 0) {
        for (const entry of level.actors) {
          const actor = actors.named(entry.name);
          if (actor) placed.set(entry.name, actor);
        }
      }
      button = (actors.named('button')?.state.signal as { on: boolean }).on;
      lever = (actors.named('lever')?.state.signal as { on: boolean }).on;
      door = doorState(actors.named('door')! as ActorHandle<DoorCoreProps>).phase;
    },
  });
  guest.init(createGameConfig({ seed: 1n }));
  const input = createInputState();
  let frame = 0;
  function step(events: GameEvent[] = []) {
    const out = guest.tick(createFrameInput({ frame: frame++, input, events }));
    endFrame(input);
    return out;
  }
  const initial = step([{ tag: 'start', val: { reason: 'playtest' } }]);
  return {
    guest,
    initial,
    placed,
    input,
    step,
    get player() {
      return player;
    },
    get button() {
      return button;
    },
    get lever() {
      return lever;
    },
    get door() {
      return door;
    },
  };
}
describe('VR room', () => {
  it.each(['RoomSolid', 'RoomProp', 'RoomButton', 'SlidingDoor', 'Lever', 'Visited'])(
    '%s has drawn parts for every level instance',
    (className) => {
      const h = boot();
      const instances = level.actors.filter((entry) => entry.class === className);
      expect(instances.length).toBeGreaterThan(0);
      for (const entry of instances) {
        const actor = h.placed.get(entry.name)!;
        const cls = actor.class;
        const configured = cls.spec.configureComponents?.(actor.props);
        const drawn = cls.order.filter((key) => {
          const part = { ...cls.prefabs[key], ...configured?.[key] };
          // A character bundle is the cast actor's visual asset.
          return (
            part.asset !== undefined ||
            part.character !== undefined ||
            part.placeholder !== undefined
          );
        });
        expect(drawn, entry.name).not.toHaveLength(0);
      }
    },
  );
  it('draws and paints each dynamic prop on the same root entity', () => {
    const h = boot();
    for (const name of ['prop1', 'prop2', 'prop3']) {
      const actor = h.placed.get(name)!;
      const root = {
        ...actor.class.prefabs.root,
        ...actor.class.spec.configureComponents?.(actor.props)?.root,
      };
      expect(root.placeholder).toEqual({ shape: 'box', dims: [0.12, 0.12, 0.12] });
      expect(root.body).toMatchObject({
        shape: 'box',
        kind: 'dynamic',
        dims: [0.12, 0.12, 0.12],
        mass: 0.4,
        flags: { ccd: true },
      });
      const bodyIndex = h.initial.commands.findIndex(
        (c) => c.tag === 'add-body' && c.val.entity === actor.entity,
      );
      const paintIndex = h.initial.commands.findIndex(
        (c) =>
          c.tag === 'set-material-param' && c.val.entity === actor.entity && c.val.name === 'color',
      );
      expect(bodyIndex).toBeGreaterThanOrEqual(0);
      expect(paintIndex).toBeGreaterThan(bodyIndex);
      expect(h.initial.commands[paintIndex]).toMatchObject({
        val: {
          value: {
            tag: 'color',
            val: {
              r: expect.closeTo(0.455) as number,
              g: expect.closeTo(0.925) as number,
              b: expect.closeTo(0.776) as number,
              a: 1,
            },
          },
        },
      });
    }
  });
  it('boots the cast character first and has a first-person visitor', () => {
    const h = boot();
    expect(h.player).toBeGreaterThan(1);
    const out = h.step([event('ready')]);
    expect(out.commands.some((c) => c.tag === 'say' && c.val.entity === 1)).toBe(true);
    expect(h.step([event('ready')]).commands.some((c) => c.tag === 'say')).toBe(false);
  });
  it('presses the large button through keyboard input and launches a physics prop', () => {
    const h = boot();
    Transform.x[h.player] = -1.4;
    Transform.z[h.player] = 0.4;
    press(h.input, 'E');
    const out = h.step();
    expect(h.button).toBe(true);
    expect(out.commands.some((c) => c.tag === 'apply-impulse')).toBe(true);
    for (let i = 0; i < 40; i++) h.step();
    expect(h.button).toBe(false);
  });
  it('disables the desktop capsule in XR and restores desktop movement on exit', () => {
    const h = boot();
    press(h.input, 'W');
    h.step();
    const entering = h.step([event('xr:on')]);
    expect(entering.commands.some((c) => c.tag === 'set-body-enabled' && !c.val.enabled)).toBe(
      true,
    );
    expect(h.step().commands.some((c) => c.tag === 'move-character')).toBe(false);
    const leaving = h.step([event('xr:off')]);
    expect(leaving.commands.some((c) => c.tag === 'set-body-enabled' && c.val.enabled)).toBe(true);
    expect(leaving.commands.some((c) => c.tag === 'move-character')).toBe(true);
  });
  it('uses the touch USE action to press the button', () => {
    const h = boot();
    Transform.x[h.player] = -1.4;
    Transform.z[h.player] = 0.4;
    press(h.input, 'TouchButton0');
    h.step();
    expect(h.button).toBe(true);
  });
  it('pulls the lever through XR events, opens its linked door, and restarts', () => {
    const h = boot();
    h.step([event('pull:lever')]);
    expect(h.lever).toBe(true);
    for (let i = 0; i < 50; i++) h.step();
    expect(h.door).toBe('open');
    const out = h.step([event('restart')]);
    expect(h.lever).toBe(false);
    expect(
      out.commands.filter((c) => c.tag === 'set-body-transform').length,
    ).toBeGreaterThanOrEqual(3);
  });
});
