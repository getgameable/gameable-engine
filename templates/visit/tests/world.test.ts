/** Actor placements and hangout arrival, driven through the real guest with a mock host. */
import { actors, createGuest, pawnOf, playerControllerOf, type GameEvent } from 'gameable';
import { createFrameInput, createGameConfig, createMockHost } from 'gameable/test';
import { describe, expect, it } from 'vitest';

import { frameSpan, WHOLE_IN_HEADS } from '../src/camera';
import game, { rules } from '../src/game';
import { levels } from '../src/levels/index';

/** The page and XR hooks send conversation events to the first placed actor. */
const CHARACTER = 1;

function status(text: string): GameEvent {
  return { tag: 'conversation-event', val: { entity: CHARACTER, kind: 'status', text } };
}

/** Copy values while the guest is running; assertions never read live actor handles. */
function actorSnapshot(name: string) {
  const actor = actors.named(name);
  if (!actor) return null;
  return {
    entity: actor.entity,
    className: actor.class.name,
    source: actor.source ? { ...actor.source } : actor.source,
    position: { x: actor.position.x, y: actor.position.y, z: actor.position.z },
  };
}

function worldSnapshot() {
  const controller = playerControllerOf(0);
  return {
    visited: actorSnapshot('visited'),
    visitorStart: actorSnapshot('visitorStart'),
    visitMode: actorSnapshot('visitMode'),
    visitor: actorSnapshot('visitor'),
    controllerClass: controller?.class.name,
    pawn: controller && pawnOf(controller),
  };
}

function boot() {
  const host = createMockHost({
    seed: 1,
    nowMs: () => 0,
    assets: ['char.visit'],
    raycast: () => null,
  });
  let world: ReturnType<typeof worldSnapshot> | undefined;
  const guest = createGuest(host, {
    ...game,
    update(ctx) {
      game.update?.(ctx);
      world = worldSnapshot();
    },
  });
  guest.init(createGameConfig({ seed: 1n, fixedHz: 60 }));
  let frame = 0;
  function step(events: GameEvent[] = []) {
    return guest.tick(createFrameInput({ frame: frame++, events }));
  }
  return {
    guest,
    step,
    get world() {
      if (!world) throw new Error('Step the guest before reading the world snapshot');
      return world;
    },
  };
}

describe('the visit level', () => {
  it('loads validated placements and keeps the page character first, with no chat body', () => {
    const h = boot();
    const output = h.step();
    const visited = h.world.visited;
    expect(levels.main.actors[0].name).toBe('visited');
    expect(visited?.entity).toBe(CHARACTER);
    expect(visited?.source).toEqual({ level: 'main', entry: 0 });
    expect(visited?.position).toMatchObject({ x: 0, y: 0, z: 0 });
    expect(h.world.visitorStart?.className).toBe('PlayerStart');
    expect(h.world.visitMode?.className).toBe('GameMode');
    expect(h.world.visitor).toBeNull();
    expect(output.commands.filter((c) => c.tag === 'spawn-character')).toHaveLength(1);
    expect(output.commands.some((c) => c.tag === 'add-body')).toBe(false);
    expect(h.guest.state.player).toBe(0);
  });

  it('waits for a place, then spawns and possesses exactly one visitor at the framed start', () => {
    const h = boot();
    h.step();
    const waiting = h.step([status('setup:hangout,room,1')]);
    expect(waiting.commands.some((c) => c.tag === 'add-body')).toBe(false);
    expect(h.world.visitor).toBeNull();

    const output = h.step([status('room:-3,3,-2,3,3')]);
    const visitor = h.world.visitor;
    const start = h.world.visitorStart;
    expect(visitor?.className).toBe('Visitor');
    expect(visitor?.position.x).toBe(start?.position.x);
    expect(visitor?.position.y).toBeCloseTo(0.85);
    expect(visitor?.position.z).toBeCloseTo(3 - rules.wallMargin - 0.25);
    expect(h.guest.state.player).toBe(visitor?.entity);
    expect(h.world.controllerClass).toBe('PlayerController');
    expect(h.world.pawn).toBe(visitor?.entity);
    const bodies = output.commands.filter((c) => c.tag === 'add-body');
    expect(bodies).toHaveLength(1);
    expect(bodies[0].val).toMatchObject({
      entity: visitor?.entity,
      shape: { kind: 'capsule' },
      kind: 'character',
      mass: 70,
    });

    const repeated = h.step([status('room:-3,3,-2,3,3'), status('setup:hangout,room,1')]);
    expect(repeated.commands.some((c) => c.tag === 'add-body')).toBe(false);
    expect(h.world.visitor?.entity).toBe(visitor?.entity);
  });

  it('arrives without a place even when setup is in the first frame', () => {
    const h = boot();
    const output = h.step([status('setup:hangout,half,0')]);
    expect(output.commands.filter((c) => c.tag === 'add-body')).toHaveLength(1);
    h.step();
    const visitor = h.world.visitor;
    const view = rules.views.half;
    const distance = frameSpan(view, { bottom: 0, top: 1.6 * WHOLE_IN_HEADS }, 1).dist;
    expect(visitor?.position).toMatchObject({ x: 0 });
    expect(visitor?.position.y).toBeCloseTo(0.85);
    expect(visitor?.position.z).toBeCloseTo(distance);
    expect(h.guest.state.player).toBe(visitor?.entity);
    expect(h.world.pawn).toBe(visitor?.entity);
  });

  it('resets the level and possession when the guest starts again', () => {
    const first = boot();
    first.step([status('setup:hangout,room,0')]);
    first.step();
    expect(first.guest.state.player).not.toBe(0);

    const fresh = boot();
    const output = fresh.step();
    expect(fresh.world.visited?.entity).toBe(CHARACTER);
    expect(fresh.world.visitor).toBeNull();
    expect(fresh.guest.state.player).toBe(0);
    expect(output.commands.some((c) => c.tag === 'add-body')).toBe(false);
  });
});
