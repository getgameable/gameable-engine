// A measurement, not a check: a real world package opened on the authority. Runs only with
// RK_WORLD_PACKAGE set to the package's folder (its world.json and files), and reports what it built.
// (The world package has no Node types: the file system and the environment are reached by hand.)
import { describe, expect, it } from 'vitest';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

import { readWorld } from '../format.js';

interface NodeFiles {
  readFile(path: string): Promise<{ buffer: ArrayBuffer; byteOffset: number; byteLength: number }>;
}

const env =
  (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const folder = env.RK_WORLD_PACKAGE;
/** Where the drops' files are served from on the page (`/env/...`): their folder on disk. */
const envDrop = env.RK_ENV_DROP;
/** The package the override stands in for: a file not in the override's folder is read from here (as the page serves it). */
const fallback = env.RK_WORLD_FALLBACK;
/** The race's grid on the page, `x,z,headingDegrees`: the machine is driven from there too. */
const grid = env.RK_GRID?.split(',').map(Number) ?? null;
/** A rider's exported character folder (its `skeleton.json`): the rider is thrown off at the grid drive's end. */
const riderFolder = env.RK_RIDER;
/** The throw: the page's blow as `lab.blow(0, 'left', 600, 1)` carries it (0.45 of 600 N s sideways, at 0.6 m over the seat). */
const blowNs = Number(env.RK_BLOW ?? 600);
/** The speed the machine is thrown from at the grid, metres a second (the page's blow came at 22.4); the cap by default. */
const throwSpeed = env.RK_THROW_SPEED === undefined ? null : Number(env.RK_THROW_SPEED);

/**
 * Read a file of the package.
 *
 * @param path The file's path.
 * @returns Its bytes.
 */
async function bytesOf(path: string): Promise<ArrayBuffer> {
  const name = 'node:fs/promises';
  const fs = (await import(/* @vite-ignore */ name)) as unknown as NodeFiles;
  const got = await fs.readFile(path);
  return got.buffer.slice(got.byteOffset, got.byteOffset + got.byteLength);
}

describe.skipIf(folder === undefined)('a world package on the authority', () => {
  it("builds the package's collision round its start and lets a crate rest on it", async () => {
    const base = (folder ?? '.').replace(/[\\/]+$/, '');
    const record = readWorld(
      JSON.parse(new TextDecoder().decode(await bytesOf(`${base}/world.json`))),
    );
    const { openHeadlessWorld } = await import('./index.js');
    const { loadJolt, physics } = await import('@gameable/physics-jolt');
    const { createHeadlessEngine } = await import('@gameable/core/headless');
    const engine = await createHeadlessEngine({
      modules: [physics({ gravity: [0, -9.81, 0], maxBodies: 8192 })],
    });
    const world = engine.modules.get('physics');
    const t0 = performance.now();
    const opened = await openHeadlessWorld({
      record,
      base: 'pkg://world/',
      file: async (url) => {
        if (url.startsWith('/env/') && envDrop !== undefined) {
          return bytesOf(`${envDrop.replace(/\/+$/, '')}/${url.slice('/env/'.length)}`);
        }
        const path = url.replace('pkg://world/', '');
        try {
          return await bytesOf(`${base}/${path}`);
        } catch (error) {
          if (fallback === undefined) throw error;
          return bytesOf(`${fallback.replace(/\/+$/, '')}/${path}`);
        }
      },
      physics: world,
      jolt: await loadJolt(),
      decoder: MeshoptDecoder,
    });
    const openedMs = Math.round(performance.now() - t0);
    const start = record.place.spawn.position;
    const crate = 999_000;
    world.addBody({
      id: crate,
      shape: 'box',
      dims: [0.5, 0.5, 0.5],
      position: [start[0], start[1] + 4, start[2]],
      rotation: [0, 0, 0, 1],
      mass: 5,
      kind: 'dynamic',
      layer: 1,
      mask: 0xffff,
      friction: 0.5,
      restitution: 0,
    });
    engine.step(0);
    let built = 0;
    const t1 = performance.now();
    for (let i = 1; i <= 300; i += 1) {
      built += opened.step(i * (1000 / 60));
      engine.step(i * (1000 / 60));
    }
    const steppedMs = Math.round(performance.now() - t1);
    const rows = new Float32Array(512 * 15);
    const at = (id: number): [number, number, number] => {
      const count = world.readBodies(rows);
      for (let i = 0; i < count; i += 1) {
        if (rows[i * 15] === id) {
          return [rows[i * 15 + 1] ?? NaN, rows[i * 15 + 2] ?? NaN, rows[i * 15 + 3] ?? NaN];
        }
      }
      return [NaN, NaN, NaN];
    };
    const crateY = at(crate)[1];
    // The first thing that drives: full throttle, straight, for five seconds, from where the package placed it (its home).
    const rider = record.things.findIndex(
      (t, i) => t.vehicle !== null && opened.machineOf(i) !== null,
    );
    let drove: { id: string; from: number[]; to: number[]; metres: number; speed: number } | null =
      null;
    if (rider >= 0) {
      const id = opened.things[rider] ?? 0;
      opened.balance(rider, true);
      const from = at(id);
      const trace: string[] = [];
      for (let i = 301; i <= 600; i += 1) {
        opened.thing('drive', rider, 0, 0, 1);
        opened.step(i * (1000 / 60));
        engine.step(i * (1000 / 60));
        if (i % 60 === 0) {
          const p = at(id);
          trace.push(
            `${String((i - 300) / 60)}s ${p.map((v) => v.toFixed(2)).join(',')} v=${opened.speedOf(rider).toFixed(2)} awake=${String(opened.machineOf(rider)?.awake ?? false)} pieces=${String(opened.state().pieces?.built ?? 0)}/${String(opened.state().pieces?.removed ?? 0)} held=${String(opened.state().pieces?.held ?? 0)}/${String(opened.state().pieces?.holds ?? 0)}`,
          );
        }
      }
      const wheels = new Float32Array(8);
      opened.machineOf(rider)?.read(wheels);
      console.log(
        `drive from home: ${trace.join(' | ')} wheels(rise,steer,turn,ground x2)=${Array.from(
          wheels,
        )
          .map((v) => v.toFixed(2))
          .join(',')}`,
      );
      const to = at(id);
      const dx = to[0] - from[0];
      const dz = to[2] - from[2];
      drove = {
        id: record.things[rider]?.id ?? '',
        from: from.map((v) => Number(v.toFixed(2))),
        to: to.map((v) => Number(v.toFixed(2))),
        metres: Number(Math.hypot(dx, dz).toFixed(2)),
        speed: Number(opened.speedOf(rider).toFixed(2)),
      };
    }
    // The same machine on the start (where the race puts the grid): moved there, then full throttle for five seconds.
    let fromStart: { metres: number; speed: number; trace: string[] } | null = null;
    if (rider >= 0) {
      const id = opened.things[rider] ?? 0;
      opened.thing('move', rider, start[0], start[1] + 0.2, start[2]);
      for (let i = 601; i <= 660; i += 1) {
        opened.step(i * (1000 / 60));
        engine.step(i * (1000 / 60));
      }
      const from = at(id);
      const trace: string[] = [];
      for (let i = 661; i <= 960; i += 1) {
        opened.thing('drive', rider, 0, 0, 1);
        opened.step(i * (1000 / 60));
        engine.step(i * (1000 / 60));
        if (i % 60 === 0) {
          const p = at(id);
          trace.push(
            `${p.map((v) => v.toFixed(2)).join(',')} v=${opened.speedOf(rider).toFixed(2)} pieces=${String(opened.state().pieces?.built ?? 0)}/${String(opened.state().pieces?.removed ?? 0)} held=${String(opened.state().pieces?.held ?? 0)}/${String(opened.state().pieces?.holds ?? 0)}`,
          );
        }
      }
      const to = at(id);
      fromStart = {
        metres: Number(Math.hypot(to[0] - from[0], to[2] - from[2]).toFixed(2)),
        speed: Number(opened.speedOf(rider).toFixed(2)),
        trace,
      };
    }
    // ... and from the race's grid (where the page starts the machines), facing the race's way.
    // The grid drive's last step (the throw starts from it).
    let last = 1320;
    let fromGrid: {
      metres: number;
      speed: number;
      trace: string[];
      seat: { base: number[]; underBody: number[]; yawOff: number; snaps: number } | null;
    } | null = null;
    if (rider >= 0 && grid !== null && grid.length === 3) {
      const id = opened.things[rider] ?? 0;
      // A rider's entity (1) on its seat: where the seat carries it, set against the machine's body at the end.
      const seated = opened.ride(rider, 1);
      let snaps = 0;
      let seatAt: number[] = [];
      let seatTurn: number[] = [];
      const write = (
        entity: number,
        x: number,
        y: number,
        z: number,
        qx: number,
        qy: number,
        qz: number,
        qw: number,
        snap: boolean,
      ): void => {
        if (entity !== 1) return;
        if (snap) snaps += 1;
        seatAt = [x, y, z];
        seatTurn = [qx, qy, qz, qw];
      };
      const h = ((grid[2] ?? 0) * Math.PI) / 180;
      const half = (record.things[rider]?.size[1] ?? 1) / 2;
      world.setTransform(
        id,
        [grid[0] ?? 0, 0.2 + half, grid[1] ?? 0],
        [0, Math.sin(h / 2), 0, Math.cos(h / 2)],
        true,
      );
      world.setVelocity(id, [0, 0, 0], [0, 0, 0]);
      for (let i = 961; i <= 1020; i += 1) {
        opened.step(i * (1000 / 60));
        engine.step(i * (1000 / 60));
      }
      const from = at(id);
      const trace: string[] = [];
      for (let i = 1021; i <= 1320; i += 1) {
        last = i;
        opened.thing('drive', rider, 0, 0, 1);
        opened.step(i * (1000 / 60));
        engine.step(i * (1000 / 60));
        opened.riders(write);
        if (i % 60 === 0) {
          const p = at(id);
          trace.push(
            `${p.map((v) => v.toFixed(2)).join(',')} v=${opened.speedOf(rider).toFixed(2)}`,
          );
        }
      }
      const to = at(id);
      opened.riders(write);
      const yaw = (q: number[]): number =>
        (Math.atan2(
          2 * ((q[3] ?? 1) * (q[1] ?? 0) + (q[0] ?? 0) * (q[2] ?? 0)),
          1 - 2 * ((q[1] ?? 0) ** 2 + (q[0] ?? 0) ** 2),
        ) *
          180) /
        Math.PI;
      const bodyPose = new Float32Array(7);
      world.readBodyPose(id, bodyPose, 0);
      fromGrid = {
        metres: Number(Math.hypot(to[0] - from[0], to[2] - from[2]).toFixed(2)),
        speed: Number(opened.speedOf(rider).toFixed(2)),
        trace,
        seat: seated
          ? {
              base: seatAt.map((v) => Number(v.toFixed(3))),
              underBody: [
                to[0] - (seatAt[0] ?? 0),
                to[1] - (seatAt[1] ?? 0),
                to[2] - (seatAt[2] ?? 0),
              ].map((v) => Number(v.toFixed(3))),
              yawOff: Number((yaw(seatTurn) - yaw(Array.from(bodyPose.subarray(3, 7)))).toFixed(2)),
              snaps,
            }
          : null,
      };
    }
    // The rider thrown off at the grid drive's end, as the page's blow throws it: off the seat at the machine's
    // motion, then the blow's carry on the body; where its hips come to rest, and when.
    let thrown: {
      speed: number;
      from: number[];
      hips: string[];
      rest: number[];
      lying: number[];
      lyingAt: number | null;
      metres: number;
      aside: number;
      fellAt: number | null;
      stood: number[];
    } | null = null;
    if (rider >= 0 && grid !== null && riderFolder !== undefined) {
      const { createRiderBodies, createRiderDoor, riderPlanOf } =
        await import('@gameable/character/server');
      const skeleton = JSON.parse(
        new TextDecoder().decode(
          await bytesOf(`${riderFolder.replace(/[/\\]+$/, '')}/skeleton.json`),
        ),
      ) as unknown;
      const plan = riderPlanOf(skeleton);
      const bodies = createRiderBodies({ physics: world });
      const door = createRiderDoor({ bodies, seats: opened, planOf: () => plan });
      const id = opened.things[rider] ?? 0;
      const bodyPose = new Float32Array(7);
      world.readBodyPose(id, bodyPose, 0);
      const from = [bodyPose[0], bodyPose[1], bodyPose[2]];
      const heading = Math.atan2(
        2 * (bodyPose[6] * bodyPose[4] + bodyPose[3] * bodyPose[5]),
        1 - 2 * (bodyPose[4] ** 2 + bodyPose[3] ** 2),
      );
      const fwd = [Math.sin(heading), 0, Math.cos(heading)];
      // The speed the page's blow came at, put on the machine for the throw (the run-up is not what is compared).
      if (throwSpeed !== null) {
        world.setVelocity(id, [fwd[0] * throwSpeed, 0, fwd[2] * throwSpeed], [0, 0, 0]);
      }
      const speed = throwSpeed ?? opened.speedOf(rider);
      const left = [Math.cos(heading), 0, -Math.sin(heading)];
      const linear: [number, number, number] = [fwd[0] * speed, 0, fwd[2] * speed];
      const seat = new Float32Array(7);
      opened.seatFrame(1, seat);
      const ejected = door.eject(1, linear, [0, 0, 0], [from[0], from[1], from[2]], undefined);
      // The blow from the left: the carry (0.45 of it) along the machine's right, at 0.6 m over the seat.
      const carry = 0.45 * blowNs;
      const at: [number, number, number] = [
        seat[0] + left[0] * -0.3,
        seat[1] + 0.8 + 0.6,
        seat[2] + left[2] * -0.3,
      ];
      const hitOk = ejected && door.hit(1, at, [-left[0], 0.1, -left[2]], carry);
      const hips: string[] = [];
      let fellAt: number | null = null;
      let rest = [0, 0, 0];
      let lying: number[] | null = null;
      let lyingAt: number | null = null;
      let prev = [0, 0, 0];
      const t0 = last;
      for (let i = t0 + 1; i <= t0 + 360; i += 1) {
        opened.step(i * (1000 / 60));
        engine.step(i * (1000 / 60));
        door.thrown(
          (entity, x, y, z) => {
            if (entity === 1) rest = [x, y, z];
          },
          () => {
            if (fellAt === null) fellAt = Number(((i - t0) / 60).toFixed(2));
          },
        );
        // (lying: the hips first still for a step, a quarter second in)
        if (
          lying === null &&
          i > t0 + 15 &&
          Math.hypot(rest[0] - prev[0], rest[2] - prev[2]) < 0.002
        ) {
          lying = [...rest];
          lyingAt = Number(((i - t0) / 60).toFixed(2));
        }
        prev = [...rest];
        if ((i - t0) % 30 === 0)
          hips.push(`${String((i - t0) / 60)}s ${rest.map((v) => v.toFixed(2)).join(',')}`);
      }
      const lay = lying ?? rest;
      const dx = lay[0] - from[0];
      const dz = lay[2] - from[2];
      const stood = door.recover(1);
      thrown = {
        speed: Number(speed.toFixed(2)),
        from: from.map((v) => Number(v.toFixed(2))),
        hips,
        rest: rest.map((v) => Number(v.toFixed(2))),
        lying: lay.map((v) => Number(v.toFixed(2))),
        lyingAt,
        metres: Number((dx * fwd[0] + dz * fwd[2]).toFixed(2)),
        aside: Number((dx * left[0] + dz * left[2]).toFixed(2)),
        fellAt,
        stood: stood === null ? [] : stood.position.map((v) => Number(v.toFixed(2))),
      };
      console.log(`thrown: ejected ${String(ejected)} hit ${String(hitOk)}`);
      bodies.dispose();
    }
    const state = opened.state();
    const report = {
      thrown,
      fromGrid,
      fromStart,
      package: record.id,
      things: state.things,
      shapes: state.shapes,
      machines: state.machines,
      drove,
      grounds: state.grounds,
      placed: state.placed,
      skipped: state.skipped.slice(0, 6),
      skippedCount: state.skipped.length,
      pieces: state.pieces,
      openedMs,
      steppedMs,
      builtDuringSteps: built,
      crateRestsAt: Number(crateY.toFixed(3)),
      start,
    };
    console.log(`world on the authority: ${JSON.stringify(report)}`);
    expect(state.things).toBeGreaterThan(0);
    expect(crateY).toBeGreaterThan(start[1] - 2);
    expect(crateY).toBeLessThan(start[1] + 4);
    // (the paddock at the machines' home is measured and reported; the page never drives from there)
    if (fromStart !== null) expect(fromStart.metres).toBeGreaterThan(20);
    if (fromGrid !== null) expect(fromGrid.metres).toBeGreaterThan(20);
    opened.dispose();
    await engine.dispose();
  }, 120_000);
});
