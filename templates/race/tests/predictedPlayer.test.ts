/** Exercise the real browser adapter, not just Predictor's recorded position writes. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Mesh, Vector3, type Object3D } from 'three/webgpu';
import { PlayerRowFlag, RowFlag } from 'gameable/net';
import { installPlayerVisuals } from '../src/playerVisuals';
import type { RaceModel } from '../src/hudModel';
import { LOCAL_ENTITY, REMOTE_ENTITY, predictedClient } from './predictedClient';

let client: Awaited<ReturnType<typeof predictedClient>> | undefined;
afterEach(async () => {
  await client?.close();
  client = undefined;
  vi.unstubAllGlobals();
});

function visibleMeshes(root: Object3D): number {
  let count = 0;
  root.traverseVisible((node) => {
    if (node instanceof Mesh) count += 1;
  });
  return count;
}

describe('race predicted player rendering', () => {
  it.each([0, 1])(
    'seat %i draws one character at the predicted move/jump pose and hides both capsules',
    async (seat) => {
      client = await predictedClient(seat, true, true);
      const render = client.rendered!;
      const local = render.graph.get(LOCAL_ENTITY)!;
      const own = render.graph.get(client.ownEntity)!;
      const remote = render.graph.get(REMOTE_ENTITY)!;
      expect(own.visible).toBe(false);
      expect(visibleMeshes(own)).toBe(0);
      // While the character is loading (or fails), the local stand-in stays hidden.
      expect(local.getObjectByName('aos:placeholder')?.visible).toBe(false);
      expect(visibleMeshes(local)).toBe(0);
      expect(remote.getObjectByName('aos:placeholder')?.visible).toBe(true);
      render.attach(LOCAL_ENTITY);
      render.attach(REMOTE_ENTITY);
      expect(visibleMeshes(local)).toBe(1);
      expect(render.entries.size).toBe(2);
      expect(render.entries.get(LOCAL_ENTITY)).toMatchObject({ on: true, carry: false });
      expect(render.entries.get(REMOTE_ENTITY)).toMatchObject({ on: true, carry: true });
      expect(render.motionRequests).toEqual([
        { entity: LOCAL_ENTITY, how: { on: true, carry: false } },
      ]);
      client.adapter.update?.(0, 1);
      const before = local.position.clone();
      client.press('W');
      client.press('Space');
      // A stale authority row must not move the local character back to its old pose.
      client.net.pushRows(30, [
        { entity: LOCAL_ENTITY, flags: RowFlag.POSITION, position: before.toArray() },
      ]);
      client.frame();
      const body = new Float32Array(7);
      client.world.readBodyPose(client.body, body, 0);
      expect(body[1]).toBeGreaterThan(before.y);
      expect(body[2]).toBeLessThan(before.z);
      expect(client.adapter.rows.at(-1)?.flags).toBe(RowFlag.POSITION);
      const tickDistance = before.distanceTo(new Vector3(body[0], body[1], body[2]));
      for (const alpha of [0, 0.5, 0.99]) {
        client.adapter.update?.(1 / 138, alpha);
        const expected = before.toArray().map((v, i) => v + (body[i] - v) * alpha);
        local.position
          .toArray()
          .forEach((v, i) => expect(Math.abs(v - expected[i])).toBeLessThan(1e-3));
        expect(
          local.position.distanceTo(new Vector3(body[0], body[1], body[2])),
        ).toBeLessThanOrEqual(tickDistance + 1e-6);
        const drawn = render.entries.get(LOCAL_ENTITY)!.holder.getWorldPosition(new Vector3());
        // Character origins are at their feet, 1.15 m below the capsule centre.
        drawn.y += 1.15;
        drawn.toArray().forEach((v, i) => expect(Math.abs(v - expected[i])).toBeLessThan(1e-3));
      }
      expect(client.shown.at(-1)?.follow).toBe(client.ownEntity);
      expect(visibleMeshes(local)).toBe(1);
      expect(visibleMeshes(own)).toBe(0);
      const snap = [body[0] + 2, before.y, body[2]];
      const beforeTeleport = client.adapter.rows.length;
      client.trailer(snap, PlayerRowFlag.TELEPORT);
      client.frame();
      for (const alpha of [0, 0.5, 0.99]) {
        client.adapter.update?.(1 / 138, alpha);
        expect(local.position.x).toBeCloseTo(snap[0], 3);
      }
      expect(
        client.adapter.rows
          .slice(beforeTeleport)
          .some((row) => row.entity === LOCAL_ENTITY && (row.flags & RowFlag.TELEPORT) !== 0),
      ).toBe(true);
      expect(client.net.stats.corrections).toBe(0);
    },
    60_000,
  );

  it('keeps remote characters interpolated from authority rows', async () => {
    client = await predictedClient(0, true, true);
    const render = client.rendered!;
    render.attach(LOCAL_ENTITY);
    render.attach(REMOTE_ENTITY);
    client.net.pushRows(30, [
      { entity: REMOTE_ENTITY, flags: RowFlag.POSITION, position: [0, 3.15, 2] },
    ]);
    client.frame();
    client.net.pushRows(33, [
      { entity: REMOTE_ENTITY, flags: RowFlag.POSITION, position: [0, 3.15, -1] },
    ]);
    client.frame();
    for (let i = 0; i < 3; i += 1) client.frame();
    const remote = render.graph.get(REMOTE_ENTITY)!;
    expect(remote.position.z).toBeGreaterThan(-1);
    expect(remote.position.z).toBeLessThan(2);
    expect(render.entries.get(REMOTE_ENTITY)?.on).toBe(true);
    expect(render.entries.get(LOCAL_ENTITY)).toMatchObject({ on: true, carry: false });
    expect(visibleMeshes(remote)).toBe(1);
  }, 60_000);

  it('restores the old seat when the local entity changes and handles a late seat', async () => {
    client = await predictedClient(0, true, true);
    const render = client.rendered!;
    const local = render.graph.get(LOCAL_ENTITY)!;
    const remote = render.graph.get(REMOTE_ENTITY)!;
    // Restoring carry must not override another caller's movement-system setting.
    render.characters.setMotion?.(LOCAL_ENTITY, { on: false });
    client.net.localEntity = 0;
    client.adapter.update?.(1 / 60, 0);
    expect(render.entries.get(LOCAL_ENTITY)).toMatchObject({ on: false, carry: true });
    expect(render.motionRequests.at(-1)).toEqual({ entity: LOCAL_ENTITY, how: { carry: true } });
    expect(local.getObjectByName('aos:placeholder')?.visible).toBe(true);
    client.net.localEntity = REMOTE_ENTITY;
    client.adapter.update?.(1 / 60, 0);
    expect(render.entries.get(REMOTE_ENTITY)).toMatchObject({ on: true, carry: false });
    expect(remote.getObjectByName('aos:placeholder')?.visible).toBe(false);
    expect(local.getObjectByName('aos:placeholder')?.visible).toBe(true);
  }, 60_000);

  it.each([120, 138, 144])(
    'interpolates the latest two predicted ticks at %i Hz',
    async (hz) => {
      client = await predictedClient(0, true, true);
      const render = client.rendered!;
      render.attach(LOCAL_ENTITY);
      const local = render.graph.get(LOCAL_ENTITY)!;
      const previous = new Vector3().fromArray(client.drawn());
      const current = previous.clone();
      const body = new Float32Array(7);
      let between = 0;
      client.press('W');
      for (let frame = 0; frame < hz / 2; frame += 1) {
        const timing = client.frame(1 / hz);
        if (timing.substeps > 0) {
          expect(timing.substeps).toBe(1);
          previous.copy(current);
          client.world.readBodyPose(client.body, body, 0);
          current.fromArray(body);
        }
        const expected = previous.clone().lerp(current, timing.alpha);
        expect(local.position.distanceTo(expected)).toBeLessThan(1e-4);
        expect(local.position.distanceTo(current)).toBeLessThanOrEqual(
          previous.distanceTo(current) + 1e-4,
        );
        if (timing.alpha > 0.01 && timing.alpha < 0.99 && previous.distanceTo(current) > 1e-4) {
          expect(local.position.distanceTo(previous)).toBeGreaterThan(0);
          expect(local.position.distanceTo(current)).toBeGreaterThan(0);
          between += 1;
        }
      }
      expect(between).toBeGreaterThan(10);
    },
    60_000,
  );

  it('snaps TELEPORT rows and resumes interpolation on the following tick', async () => {
    client = await predictedClient(0, true, true);
    const local = client.rendered!.graph.get(LOCAL_ENTITY)!;
    const remote = client.rendered!.graph.get(REMOTE_ENTITY)!;
    const respawn: [number, number, number] = [1, 3.15, 2];
    client.net.pushRows(30, [
      { entity: LOCAL_ENTITY, flags: RowFlag.POSITION | RowFlag.TELEPORT, position: respawn },
      { entity: REMOTE_ENTITY, flags: RowFlag.POSITION | RowFlag.TELEPORT, position: respawn },
    ]);
    client.trailer(respawn, PlayerRowFlag.TELEPORT);
    client.frame();
    for (const alpha of [0, 0.5, 0.99]) {
      client.adapter.update?.(1 / 138, alpha);
      expect(local.position.x).toBeCloseTo(respawn[0], 4);
      expect(local.position.z).toBeCloseTo(respawn[2], 4);
      expect(remote.position.toArray()).toEqual(respawn.map(Math.fround));
    }
    const before = client.drawn();
    client.press('W');
    client.frame();
    client.adapter.update?.(1 / 138, 0.5);
    const after = client.drawn();
    expect(local.position.z).toBeCloseTo((before[2] + after[2]) / 2, 4);
    expect(local.position.z).toBeGreaterThan(after[2]);
    expect(client.net.stats.corrections).toBe(0);
  }, 60_000);

  it('puts the local name tag and shadow on the predicted character after input', async () => {
    const labels: {
      hidden: boolean;
      textContent: string;
      style: { transform: string };
      remove: () => void;
    }[] = [];
    vi.stubGlobal('innerWidth', 800);
    vi.stubGlobal('innerHeight', 600);
    vi.stubGlobal('document', {
      body: { append: () => undefined },
      createElement(tag: string) {
        if (tag === 'canvas')
          return {
            getContext: () => ({
              createRadialGradient: () => ({ addColorStop: () => undefined }),
              fillRect: () => undefined,
            }),
          };
        const label = {
          hidden: true,
          textContent: '',
          style: { transform: '' },
          remove: () => undefined,
        };
        labels.push(label);
        return label;
      },
    });
    client = await predictedClient(0, true, true);
    const render = client.rendered!;
    render.attach(LOCAL_ENTITY);
    const model: RaceModel = {
      phase: 'racing',
      round: 1,
      revision: 1,
      seconds: 30,
      me: 0,
      grounded: true,
      roster: [
        {
          seat: 0,
          entity: LOCAL_ENTITY,
          name: 'You',
          ready: true,
          loaded: true,
          place: 0,
          spectator: false,
        },
      ],
      sfx: { sequence: 0, events: [] },
    };
    const stop = installPlayerVisuals(render.page, render.characters, () => model);
    try {
      client.press('W');
      client.press('Space');
      client.frame();
      const root = render.graph.get(LOCAL_ENTITY)!;
      const point = root.getWorldPosition(new Vector3());
      point.y += 1.5;
      point.project(render.page.camera);
      expect(labels[0].textContent).toBe('You');
      expect(labels[0].style.transform).toBe(
        `translate(${((point.x + 1) * 800) / 2}px, ${((1 - point.y) * 600) / 2}px) translate(-50%, -100%)`,
      );
      const shadow = client.scene.children.find((node) => node instanceof Mesh)!;
      expect(shadow.visible).toBe(true);
      expect(shadow.position.x).toBeCloseTo(root.position.x, 4);
      expect(shadow.position.z).toBeCloseTo(root.position.z, 4);
    } finally {
      stop();
    }
  }, 60_000);
});
