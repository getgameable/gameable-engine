/** Real guest + real Jolt queries, driven with mouse/touch/gamepad input. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  actors as guestActors,
  createGuest,
  moveState as guestMoveState,
  worldToScreen,
  type GameContext,
  type GameEvent,
  type ScreenPoint,
  type ActorHandle,
} from 'gameable';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  endFrame,
  press,
  release,
} from 'gameable/test';
import { createPhysicsWorld, loadJolt, type PhysicsService } from 'gameable/physics';
import { createAssetRegistry, parseManifest } from 'gameable/assets';
import { applyOutput, createServerAdapter, createServerHost } from 'gameable/host/server';
import { createMockHost } from 'gameable/test';
import type { FrameOutput } from 'gameable';

/** Public production query bridge; the copied starter tests need no repository-private imports. */
async function characterTestHost() {
  const world = createPhysicsWorld(await loadJolt());
  const adapter = createServerAdapter(world as PhysicsService, { warn: () => {} });
  const assets = createAssetRegistry({
    manifest: parseManifest({ version: 1, assets: [] }),
    loaders: {},
  });
  const queries = createServerHost(world as PhysicsService, assets, adapter);
  const host = createMockHost({
    assets: manifest.assets.map((entry) => entry.id),
    raycast: queries.raycast.bind(queries),
    shapeCast: queries.shapeCast.bind(queries),
    overlapShape: queries.overlapShape.bind(queries),
  });
  return {
    world,
    host,
    apply(out: FrameOutput) {
      adapter.beginTick();
      applyOutput(adapter, out);
    },
  };
}
import game, { run } from '../src/game';
import level from '../src/level.json';
import manifest from '../src/assets.json';

let bridge: Awaited<ReturnType<typeof characterTestHost>>;
beforeEach(async () => {
  bridge = await characterTestHost();
});
afterEach(() => {
  bridge.world.dispose();
});

// SDK actor queries run only inside the guest; tests retain the handles collected at frame end.
const actorCache = new Map<string, ActorHandle>();
let orderStatus: ReturnType<typeof guestMoveState> = 'idle';
const actors = {
  named(name: string) {
    return actorCache.get(name) ?? null;
  },
  all() {
    return [...actorCache.values()];
  },
  of(entity: number) {
    return [...actorCache.values()].find((a) => a.entity === entity) ?? null;
  },
};
function moveState(): typeof orderStatus {
  return orderStatus;
}

function boot(started = true) {
  let ctx!: GameContext;
  let queued: (() => void) | undefined;
  let camera!: GameContext['camera']['state'];
  actorCache.clear();
  const input = createInputState();
  input.mouse.locked = false;
  const commands: { tag: string; val: unknown }[] = [];
  let hud = '';
  const guest = createGuest(bridge.host, {
    ...game,
    systems: [
      ...game.systems!,
      (c) => {
        ctx = c;
        camera = structuredClone(c.camera.state);
        queued?.();
        queued = undefined;
        actorCache.clear();
        const all = guestActors.all();
        for (let i = 0; i < all.length; i++) actorCache.set(all[i].name, all[i]);
        orderStatus = guestMoveState(c.player);
      },
    ],
  });
  guest.init(createGameConfig({ viewportWidth: 1280, viewportHeight: 720 }));
  let frame = 0;
  function tick(count = 1, extra: GameEvent[] = []) {
    for (let i = 0; i < count; i++) {
      const events: GameEvent[] =
        frame === 0
          ? [
              { tag: 'resized', val: { width: 1280, height: 720, devicePixelRatio: 1 } },
              ...(started ? [{ tag: 'start', val: { reason: 'playtest' } } as const] : []),
            ]
          : i === 0
            ? extra
            : [];
      const out = guest.tick(createFrameInput({ frame: frame++, input, events }));
      commands.push(...structuredClone(out.commands));
      if (out.hud !== undefined) hud = out.hud;
      bridge.apply(out);
      endFrame(input);
    }
  }
  tick(3);
  const point: ScreenPoint = { x: 0, y: 0, depth: 0, visible: false };
  function aim(x: number, y: number, z: number) {
    queued = () => {
      expect(worldToScreen(ctx, { x, y, z }, point)).toBe(true);
      input.mouse.x = point.x;
      input.mouse.y = point.y;
    };
    tick();
  }
  function click(x: number, y: number, z: number) {
    aim(x, y, z);
    input.mouse.buttons = 1;
    input.mouse.pressed = 1;
    tick();
    input.mouse.buttons = 0;
    input.mouse.released = 1;
    tick();
  }
  function place(x: number, z: number) {
    queued = () => guestActors.of(guest.state.player)!.setPosition(ctx, { x, y: 0.922, z });
    tick();
  }
  return {
    guest,
    input,
    tick,
    aim,
    click,
    place,
    commands,
    get camera() {
      return camera;
    },
    get hud(): HudView {
      return JSON.parse(hud) as HudView;
    },
  };
}

/** The parts of the HUD model these tests read. */
interface HudView {
  text: Record<string, string>;
  message: string;
}

describe('top-down click starter', () => {
  it('boots one cast hero, four sensing melee guardians and visible dungeon assets', () => {
    const h = boot(false);
    expect(h.guest.state.player).toBe(actors.named('hero')!.entity);
    expect((actors.named('hero')!.props as { character: string }).character).toBe('char.hero');
    expect(actors.all().filter((a) => a.class.name === 'ClickGuardian')).toHaveLength(4);
    expect(game.player?.camera).toBeUndefined();
    expect(h.commands.some((c) => c.tag === 'spawn-character')).toBe(true);
    const ids = manifest.assets.map((a) => a.id);
    for (const a of level.actors)
      if (a.class === 'MeshActor') expect(ids).toContain(a.props!.asset);
    expect(h.hud.text.help).toContain('gamepad');
  });

  it('ignores orders until Play, then click walks and leaves a visible destination marker', () => {
    const h = boot(false);
    h.click(-7, 0, 5);
    expect(moveState()).toBe('idle');
    h.tick(1, [{ tag: 'start', val: { reason: 'playtest' } }]);
    const active = h;
    active.click(-7, 0, 5);
    expect(moveState()).toBe('moving');
    expect(actors.named('destination')!.position.y).toBeGreaterThan(0);
    active.tick(150);
    const p = actors.of(active.guest.state.player)!.position;
    expect(p.x).toBeCloseTo(-7, 0);
    expect(p.z).toBeCloseTo(5, 0);
    expect(moveState()).toBe('arrived');
    expect(actors.named('destination')!.position.y).toBe(-20);
  });

  it('updates a held destination and routes around the visible centre divider', () => {
    const h = boot();
    h.click(-6, 0, 6);
    h.aim(-7, 0, 4);
    h.input.mouse.buttons = 1;
    h.tick();
    h.aim(5, 0, 3);
    h.tick();
    h.input.mouse.buttons = 0;
    let crossedAt = 0;
    for (let i = 0; i < 360; i++) {
      h.tick();
      const p = actors.of(h.guest.state.player)!.position;
      if (Math.abs(p.x) < 0.9) crossedAt = Math.max(crossedAt, Math.abs(p.z));
    }
    expect(crossedAt).toBeGreaterThan(4.4);
    expect(actors.of(h.guest.state.player)!.position.x).toBeGreaterThan(4.5);
  });

  it('hovers enemies and interactables, approaches a clicked enemy and attacks on cooldown', () => {
    const h = boot();
    const e = actors.named('guardian1')!;
    h.aim(e.position.x, e.position.y, e.position.z);
    h.tick();
    expect(run.hover).toBe(e.entity);
    expect(actors.named('hover')!.position.y).toBeGreaterThan(0);
    h.click(e.position.x, e.position.y, e.position.z);
    expect(run.target).toBe(e.entity);
    h.tick(230);
    expect(e.alive).toBe(false);
    expect(run.kills).toBe(1);
    expect(h.commands.some((c) => c.tag === 'move-character')).toBe(true);
  });

  it('lands only one hero hit per cooldown and replaces pursuit with a ground order', () => {
    const h = boot();
    const e = actors.named('guardian1')!;
    h.place(e.position.x + 1.4, e.position.z);
    h.click(e.position.x, e.position.y, e.position.z);
    expect(e.state.hp).toBe(2);
    h.tick(10);
    expect(e.state.hp).toBe(2);
    h.click(-7, 0, 5);
    expect(run.target).toBe(0);
    h.tick(60);
    expect(e.state.hp).toBe(2);
    expect(h.commands.some((c) => c.tag === 'hit-character')).toBe(true);
  });

  it('requires all guardians and the chest before the exit completes the run', () => {
    const h = boot();
    h.place(8, 9);
    h.click(9, 0.2, 9);
    h.tick(40);
    expect(run.won).toBe(false);
    for (let i = 1; i <= 4; i++) {
      const e = actors.named(`guardian${i}`)!;
      h.place(e.position.x + 1.4, e.position.z);
      h.click(e.position.x, e.position.y, e.position.z);
      h.tick(100);
    }
    expect(run.kills).toBe(4);
    h.place(8, -7.6);
    h.click(8, 0.6, -9);
    h.tick(50);
    expect(actors.named('chest')!.state.opened).toBe(true);
    h.place(8, 9);
    h.click(9, 0.2, 9);
    h.tick(40);
    expect(run.won).toBe(true);
    expect(h.hud.message).toContain('cleared');
  });

  it('enemy senses start pursuit, enemies attack at a cadence, and defeat stops orders', () => {
    const h = boot();
    h.place(-6, 2.4);
    h.tick(35);
    expect(actors.named('guardian1')!.state.target).toBe(h.guest.state.player);
    expect(run.hp).toBe(92);
    h.tick(10);
    expect(run.hp).toBe(92);
    h.tick(1000);
    expect(run.hp).toBe(0);
    h.click(-8, 0, 5);
    expect(moveState()).toBe('idle');
    expect(h.hud.message).toContain('Defeated');
  });

  it('rotates, zooms, pans, and resumes hero follow with R', () => {
    const h = boot();
    const before = { ...h.camera.position };
    press(h.input, 'E');
    h.tick(20);
    release(h.input, 'E');
    expect(h.camera.position.x).not.toBeCloseTo(before.x);
    h.input.mouse.wheel = -2;
    h.tick();
    expect(h.camera.position.y).toBeLessThan(before.y);
    press(h.input, 'D');
    h.tick(10);
    release(h.input, 'D');
    h.tick();
    expect(h.camera.target!.x).not.toBeCloseTo(actors.named('hero')!.position.x);
    press(h.input, 'R');
    h.tick();
    release(h.input, 'R');
    expect(h.camera.target!.x).toBeCloseTo(actors.named('hero')!.position.x);
  });

  it('touch tap orders while drag pans and pinch zooms without ordering', () => {
    const h = boot();
    h.aim(-7, 0, 5);
    press(h.input, 'Tap');
    h.tick();
    release(h.input, 'Tap');
    expect(moveState()).toBe('moving');
    const target = (actors.named('hero')!.state.commandMove as { target: { x: number } }).target.x;
    h.input.gamepads = [
      {
        index: 255,
        connected: true,
        buttons: 0,
        pressed: 0,
        released: 0,
        axes: new Float32Array([0, 0, 0, 0, 1, 0]),
      },
    ];
    const before = h.camera.position.y;
    h.input.mouse.buttons = 1;
    h.input.mouse.dx = 40;
    h.tick();
    expect((actors.named('hero')!.state.commandMove as { target: { x: number } }).target.x).toBe(
      target,
    );
    expect(h.camera.position.y).toBeLessThan(before);
  });

  it('gamepad left stick cancels an order and A selects a nearby enemy', () => {
    const h = boot();
    h.click(-6, 0, 6);
    h.tick(60);
    const x = actors.named('hero')!.position.x;
    const pad = {
      index: 0,
      connected: true,
      buttons: 0,
      pressed: 0,
      released: 0,
      axes: new Float32Array([1, 0, 0, 0]),
    };
    h.input.gamepads = [pad];
    h.tick(40);
    expect(moveState()).toBe('idle');
    expect(actors.named('hero')!.position.x).toBeGreaterThan(x + 1);
    pad.axes[0] = 0;
    h.tick();
    h.place(-4.5, 1);
    pad.pressed = 1;
    h.tick();
    expect(run.target).toBe(actors.named('guardian1')!.entity);
  });
});
