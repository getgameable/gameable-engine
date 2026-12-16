import { requireRuntime, setActiveRuntime, type RuntimeState } from '../../../state';
import { afterEach, expect, it, vi } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import type { ActorHandle } from '../../types';
import { boot } from '../gameplay/testUtils';
import { gridMovement } from './gridMovement';
import { requestGridMove, gridStateOf, teleportToTile, faceTile } from './gridMovementRuntime';
import { gridInputFromKeys } from './gridMovementInput';
import type { GridMovementOptions } from './gridMovementTypes';

let sequence = 0;
afterEach(() => {
  vi.restoreAllMocks();
  setActiveRuntime(null);
});
function setup(options: GridMovementOptions = {}, second = false) {
  let hero!: ActorHandle, npc!: ActorHandle;
  let runtime!: RuntimeState;
  const root = gridMovement(options);
  const cls = defineActor(`GridTest${String(sequence++)}`, { components: { root } });
  const env = boot(
    {
      init(ctx) {
        runtime = requireRuntime();
        hero = spawnActor(ctx, cls, { position: { x: 0.1, y: 0.9, z: 0.1 } });
        if (second) npc = spawnActor(ctx, cls, { position: { x: 2, y: 0.9, z: 0 } });
      },
    },
    { player: false },
  );
  setActiveRuntime(runtime);
  const overlap = vi.spyOn(env.ctx.physics, 'overlapBox').mockReturnValue([]);
  let frame = 0;
  return {
    env,
    hero,
    get npc() {
      return npc;
    },
    overlap,
    tick(dt: number) {
      env.guest.tick(createFrameInput({ frame: frame++, dt }));
    },
  };
}

it('snaps on spawn and a tap only turns', () => {
  const t = setup();
  expect(t.hero.position.x).toBe(0);
  requestGridMove(t.hero.entity, 'east');
  t.tick(0.03);
  t.tick(0.03);
  t.tick(0.03);
  expect(t.hero.position.x).toBe(0);
  expect(gridStateOf(t.hero.entity)).toMatchObject({ facing: 'east', moving: false });
});

it('held input walks exactly N tiles in N step durations without pauses', () => {
  const onStepStart = vi.fn(),
    onStepEnd = vi.fn();
  const t = setup({ turnInPlaceSeconds: 0, stepSeconds: 0.22, onStepStart, onStepEnd });
  for (let i = 0; i < 66; i++) {
    requestGridMove(t.hero.entity, 'east');
    t.tick(0.01);
  }
  expect(t.hero.position.x).toBeCloseTo(3, 5);
  expect(gridStateOf(t.hero.entity).tile).toEqual({ x: 3, z: 0 });
  expect(onStepStart).toHaveBeenCalledTimes(4);
  expect(gridStateOf(t.hero.entity).moving).toBe(true);
  expect(onStepEnd).toHaveBeenCalledTimes(3);
});

it('reserves a shared target so exactly one walker enters', () => {
  const t = setup({ turnInPlaceSeconds: 0 }, true);
  requestGridMove(t.hero.entity, 'east');
  requestGridMove(t.npc.entity, 'west');
  t.tick(0.11);
  expect(gridStateOf(t.hero.entity).moving).toBe(true);
  expect(gridStateOf(t.npc.entity).bumped).toBe(true);
  requestGridMove(t.hero.entity, 'east');
  requestGridMove(t.npc.entity, 'west');
  t.tick(0.11);
  expect(t.hero.position.x).toBeCloseTo(1);
  expect(t.npc.position.x).toBe(2);
});

it('running shortens each step by runMultiplier', () => {
  const t = setup({ turnInPlaceSeconds: 0, runMultiplier: 2 });
  requestGridMove(t.hero.entity, 'east', true);
  t.tick(0.11);
  expect(t.hero.position.x).toBeCloseTo(1);
  expect(gridStateOf(t.hero.entity).moving).toBe(true);
});

it('teleport and destruction release in-flight reservations', () => {
  const t = setup({ turnInPlaceSeconds: 0 }, true);
  requestGridMove(t.hero.entity, 'east');
  t.tick(0.1);
  teleportToTile(t.hero.entity, { x: 4, z: 0 });
  requestGridMove(t.npc.entity, 'west');
  t.tick(0.1);
  expect(gridStateOf(t.npc.entity).moving).toBe(true);
  destroyActor(t.env.ctx, t.npc);
  teleportToTile(t.hero.entity, { x: 0, z: 0 });
  requestGridMove(t.hero.entity, 'east');
  t.tick(0.1);
  expect(gridStateOf(t.hero.entity).moving).toBe(true);
});

it('supports eight directions, custom tile centres and smoothstep', () => {
  const t = setup({
    directions: 8,
    turnInPlaceSeconds: 0,
    origin: { x: 0.5, z: 0.5 },
    tileSize: 2,
    interpolation: 'smoothstep',
  });
  requestGridMove(t.hero.entity, 'northeast');
  t.tick(0.11);
  expect(t.hero.position.x).toBeCloseTo(1.5);
  expect(t.hero.position.z).toBeCloseTo(-0.5);
  t.tick(0.11);
  expect(gridStateOf(t.hero.entity).tile).toEqual({ x: 1, z: -1 });
  faceTile(t.hero.entity, { x: 1, z: 3 });
  expect(gridStateOf(t.hero.entity).facing).toBe('south');
});

it('rejects invalid timing, dimensions and directions', () => {
  for (const options of [
    { stepSeconds: 0 },
    { tileSize: NaN },
    { runMultiplier: -1 },
    { turnInPlaceSeconds: -1 },
  ])
    expect(() => gridMovement(options)).toThrow();
  const t = setup();
  expect(() => {
    requestGridMove(t.hero.entity, 'northeast');
  }).toThrow();
  expect(() => {
    teleportToTile(t.hero.entity, { x: 0.5, z: 0 });
  }).toThrow();
});

it('uses the newest key, falls back on release, and allows optional diagonals', () => {
  const t = setup();
  const down = new Set<string>(['W']);
  const pressed = new Set<string>(['W']);
  vi.spyOn(t.env.ctx.input, 'isDown').mockImplementation((key) => down.has(key));
  vi.spyOn(t.env.ctx.input, 'pressed').mockImplementation((key) => pressed.has(key));
  expect(gridInputFromKeys(t.env.ctx)).toBe('north');
  t.tick(0.01);
  t.tick(0.01);
  pressed.clear();
  down.add('D');
  pressed.add('D');
  expect(gridInputFromKeys(t.env.ctx)).toBe('east');
  expect(gridInputFromKeys(t.env.ctx, 8)).toBe('northeast');
  down.delete('D');
  expect(gridInputFromKeys(t.env.ctx)).toBe('north');
  down.clear();
  expect(gridInputFromKeys(t.env.ctx)).toBeUndefined();
});
