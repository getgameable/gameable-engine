import process from 'node:process';
import { performance } from 'node:perf_hooks';
import { afterEach, expect, it } from 'vitest';
import { createEngineRoomGame, createRoom } from 'gameable/net/server';
import { RigidBody, splineOf, circuitStandings } from 'gameable';
import type { EngineModule } from 'gameable/core';
import { createInputState as createPageInputState } from 'gameable/input';
import { createInputState } from 'gameable/test';
import { vehicleBridge } from '../../packages/wasm-host/src/adapter/VehicleBridge';
import { fakeInput } from '../../packages/net/src/client/predictTesting';
import { FakePorts } from '../../packages/net/src/server/room/roomTesting';
import {
  LoopbackRoomServer,
  flush,
  testClientAdapter,
} from '../../packages/net/src/client/clientTesting';
import { TestPage } from '../../packages/net/src/client/clientPage';
import { loopbackPair } from 'gameable/net/testing';
import type { Transport } from '../../packages/net/src/transport/Transport';
import { createRaceGame } from './game';
import { Costs, scriptDriver } from './harness';

class Ports extends FakePorts {
  ends = new Map<string, Transport>();
  override send(conn: string, data: string | Uint8Array) {
    this.ends.get(conn)?.send(data);
  }
  override drop(conn: string, reason: string) {
    super.drop(conn, reason);
    this.ends.get(conn)?.close(reason);
    this.ends.delete(conn);
  }
}
let server: LoopbackRoomServer | undefined;
const pages: TestPage[] = [];
const hudModels = new Map<TestPage, unknown>();
const rotations = new Map<TestPage, { entity: number; quaternion: number[] }[]>();
afterEach(async () => {
  for (const page of pages.splice(0)) await page.close();
  await server?.close();
  server = undefined;
  rotations.clear();
  hudModels.clear();
});

async function room() {
  const fixture = createRaceGame(2);
  const game = await createEngineRoomGame({
    definition: fixture.definition,
    manifest: { version: 1, assets: [] },
    seed: 7,
    physicsOptions: { maxBodies: 256 },
  });
  const costs = new Costs();
  const tick = game.sandbox.tick.bind(game.sandbox);
  game.sandbox.tick = (input) => {
    const now = performance.now();
    const out = tick(input);
    costs.guest.push(performance.now() - now);
    costs.record(out);
    return out;
  };
  const ports = new Ports();
  server = new LoopbackRoomServer(
    createRoom({ code: 'SLCE', game, ports, sendHz: 20 }),
    game,
    ports,
  );
  server.pair = loopbackPair;
  return { fixture, game, costs };
}
async function page(input: EngineModule = fakeInput()) {
  const adapter = testClientAdapter();
  const history: { entity: number; quaternion: number[] }[] = [];
  const write = adapter.setTransformFromHost.bind(adapter);
  adapter.setTransformFromHost = (entity, flags, position, rotation, scale) => {
    write(entity, flags, position, rotation, scale);
    history.push({ entity, quaternion: Array.from(rotation) });
  };
  const p = await TestPage.open(server!, null, adapter, [input], {
    predict: false,
    entityBase: 256,
  });
  const setHud = adapter.setHud.bind(adapter);
  adapter.setHud = (json) => {
    setHud(json);
    if (json !== undefined) hudModels.set(p, JSON.parse(json));
  };
  rotations.set(p, history);
  pages.push(p);
  await flush();
  return p;
}
async function step(frames: number, costs?: Costs) {
  for (let i = 0; i < frames; i++) {
    const before = costs?.guest.length ?? 0;
    const now = performance.now();
    server!.step();
    const elapsed = performance.now() - now;
    if (costs && costs.guest.length > before) {
      let guestMs = 0;
      for (let sample = before; sample < costs.guest.length; sample++)
        guestMs += costs.guest[sample];
      costs.host.push((elapsed - guestMs) / (costs.guest.length - before));
    }
    await flush();
    for (const p of pages) p.frame();
    await flush();
  }
}

it('two clients drive in one authority room, receive both replica cars, and remain within fixture command budgets', async () => {
  const { fixture, game, costs } = await room();
  const inputs = [fakeInput(), fakeInput()];
  const a = await page(inputs[0]),
    b = await page(inputs[1]);
  await step(12, costs);
  expect(a.net.localEntity).toBe(fixture.cars[0].entity);
  expect(b.net.localEntity).toBe(fixture.cars[1].entity);
  const starts = fixture.cars.slice(0, 2).map((c) => ({ ...c.position }));
  inputs[0].hold('W');
  inputs[1].hold('W');
  const started = costs.guest.length;
  const response = [-1, -1],
    visible = [-1, -1];
  const original = game.sandbox.tick.bind(game.sandbox);
  const humanBodies = fixture.cars.slice(0, 2).map((c) => RigidBody.handle[c.entity]);
  game.sandbox.tick = (input) => {
    const out = original(input);
    for (let i = 0; i < 2; i++)
      if (
        response[i] < 0 &&
        out.commands.some(
          (c) =>
            c.tag === 'set-vehicle-input' &&
            c.val.body === humanBodies[i] &&
            c.val.controls.throttle > 0,
        )
      )
        response[i] = costs.guest.length - started;
    return out;
  };
  for (let frame = 1; frame <= 180; frame++) {
    await step(1, costs);
    for (let i = 0; i < 2; i++) {
      const rows = pages[i].adapter.rows.filter((r) => r.entity === fixture.cars[i].entity);
      const last = rows.at(-1);
      if (
        visible[i] < 0 &&
        last &&
        Math.hypot(last.position[0] - starts[i].x, last.position[2] - starts[i].z) > 0.05
      )
        visible[i] = frame;
    }
  }
  for (const p of [a, b]) {
    expect(p.deaths).toEqual([]);
    for (let i = 0; i < 2; i++) {
      const rows = p.adapter.rows.filter((r) => r.entity === fixture.cars[i].entity);
      expect(rows.length).toBeGreaterThan(20);
      expect(
        Math.hypot(
          rows.at(-1)!.position[0] - rows[0].position[0],
          rows.at(-1)!.position[2] - rows[0].position[2],
        ),
      ).toBeGreaterThan(3);
    }
    const wheel = fixture.cars[0].component('wheel0');
    const turns = rotations.get(p)!.filter((r) => r.entity === wheel);
    expect(
      new Set(turns.map((r) => r.quaternion.map((n) => n.toFixed(3)).join(','))).size,
    ).toBeGreaterThan(20);
    expect(p.adapter.cameras.length).toBeGreaterThan(20);
    // 20 Hz authority rows are interpolated at the page's 60 Hz fixed steps.
    const chassis = p.adapter.rows.filter((r) => r.entity === fixture.cars[0].entity);
    expect(
      new Set(chassis.map((r) => r.position.map((n) => n.toFixed(4)).join(','))).size,
    ).toBeGreaterThan(90);
    expect(p.net.stats.badFrames).toBe(0);
  }
  expect(response.every((f) => f >= 1 && f <= 2)).toBe(true);
  expect(visible.every((f) => f > 0 && f < 30)).toBe(true);
  // Explicit regression ceilings for this scene; the engine has no total-command cap.
  expect(costs.maxCommands).toBeLessThanOrEqual(256);
  expect(costs.maxVehicleInputs).toBe(7);
  process.stdout.write(
    'vehicle-race multiplayer ' +
      JSON.stringify({
        inputToAuthorityFrames: response,
        inputToVisibleMovementFrames: visible,
        sendHz: 20,
        tickHz: 60,
        transport: 'loopback, zero configured delay/loss',
        ...costs.report(),
      }) +
      '\n',
  );
}, 30000);

it('late join receives existing cars; a held-seat reconnect keeps the entity and circuit progress', async () => {
  const { fixture, game } = await room();
  const tape = createInputState();
  const state = createPageInputState();
  state.keysDown = tape.keys.down;
  const pad = state.gamepads[0];
  pad.connected = true;
  const a = await page({ id: 'input', init: () => ({ state }), dispose() {} });
  const body = RigidBody.handle[fixture.cars[0].entity];
  const drive = scriptDriver(fixture.cars[0], tape, 10, splineOf(fixture.track, 'line'), () => {
    const rows = vehicleBridge(game.engine.modules.get('physics')).read();
    for (let k = 2; k < rows.length; k += rows[1]) if (rows[k] === body) return rows[k + 1];
    return 0;
  });
  await step(240);
  for (let frame = 0; frame < 3000 && fixture.race.progress(1)!.completedLaps < 1; frame++) {
    const controls = drive();
    const length = Math.hypot(controls.steer, controls.throttle);
    // Encode the SDK policy as a physical stick, including its radial deadzone.
    const magnitude = length > 0 ? (0.15 + 0.85 * Math.min(1, length)) / length : 0;
    pad.axes[0] = controls.steer * magnitude;
    pad.axes[1] = -controls.throttle * magnitude;
    await step(1);
  }
  expect(fixture.race.progress(1)!.completedLaps).toBeGreaterThanOrEqual(1);
  pad.axes[0] = pad.axes[1] = 0;
  const own = a.net.localEntity;
  const b = await page();
  await step(15);
  expect(b.adapter.rows.some((r) => r.entity === own)).toBe(true);
  const standings = circuitStandings(hudModels.get(a), 'slice');
  expect(circuitStandings(hudModels.get(b), 'slice')).toEqual(standings);
  expect(standings!.rows.find((row) => row.racer === 1)!.completedLaps).toBeGreaterThanOrEqual(1);
  const saved = { ...fixture.race.progress(1)! };
  const welcomes = a.net.welcomes;
  server!.cut('c1');
  await flush(20);
  await step(30);
  expect(a.net.welcomes).toBeGreaterThan(welcomes);
  expect(a.net.localEntity).toBe(own);
  expect(fixture.race.progress(1)).toMatchObject({
    completedLaps: saved.completedLaps,
    lastGate: saved.lastGate,
    entity: own,
  });
  expect(a.deaths).toEqual([]);
  process.stdout.write(
    'vehicle-race reconnect ' +
      JSON.stringify({
        completedLaps: saved.completedLaps,
        lastGate: saved.lastGate,
        entity: own,
        welcomes: a.net.welcomes,
      }) +
      '\n',
  );
}, 60000);

it('premade standings publisher: both clients and a late join receive identical full circuit revisions', async () => {
  const { fixture } = await room();
  const input = fakeInput();
  const a = await page(input);
  await step(12);
  const first = circuitStandings(hudModels.get(a), 'slice');
  expect(first?.rows).toHaveLength(6);
  expect(first!.revision).toBeGreaterThan(0);
  input.hold('W');
  await step(180);
  // Freeze public progress so a late join must receive full unchanged state.
  for (const id of fixture.race.standings.map((row) => row.racer)) fixture.race.spectate(id, true);
  await step(12);
  const settled = circuitStandings(hudModels.get(a), 'slice');
  const b = await page();
  await step(15);
  const current = circuitStandings(hudModels.get(a), 'slice');
  expect(circuitStandings(hudModels.get(b), 'slice')).toEqual(current);
  expect(current).toEqual(settled);
  expect(current!.revision).toBeGreaterThan(first!.revision);
  expect(current!.rows.map((row) => row.racer)).toEqual(
    fixture.race.standings.map((row) => row.racer),
  );
  const saved = current!.rows.find((row) => row.racer === 1)!;
  expect(saved.entity).toBe(fixture.cars[0].entity);
});
