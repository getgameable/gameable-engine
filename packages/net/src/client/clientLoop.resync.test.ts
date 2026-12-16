/**
 * A page that comes back from hidden: its queues overflowed, it asked for a
 * resync, and a fresh welcome rebuilt its world. The welcome keeps an entity
 * with the same id, asset and character bundle (no reload), but the room
 * then sends rows only for what moves after the welcome
 * (`PlayerView.takeRows`), so the welcome's pose is the only word the page
 * gets about an entity standing still: a racer who finished while the page
 * was hidden.
 */
import { createHeadlessEngine } from '@gameable/core/headless';
import type { Command, Vec3 } from '@gameable/sdk';
import { createGameSlot } from '@gameable/wasm-host';
import { describe, expect, it } from 'vitest';

import { RowFlag } from '../protocol/constants.js';
import { createClientLoop } from './ClientLoop.js';
import { testClientAdapter, type TestClientAdapter } from './clientTesting.js';
import { ScriptedNet } from './scriptedNet.js';

const ONE = { x: 1, y: 1, z: 1 };
const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };
const START = { x: -2.25, y: 3.15, z: 2 };
const FINISH = { x: 0, y: 3.15, z: -68 };
const RACER = 7;

/**
 * @param at Where the welcome says the racer is.
 * @returns The welcome's commands for one racer with a character.
 */
function racer(at: Vec3): Command[] {
  return [
    {
      tag: 'spawn',
      val: { entity: RACER, position: at, rotation: IDENTITY, scale: ONE, visible: true },
    },
    { tag: 'spawn-character', val: { entity: RACER, bundle: 3, position: at, rotation: IDENTITY } },
  ];
}

/**
 * @param adapter The recording adapter.
 * @param entity An entity.
 * @returns The last row the page wrote for it, rounded to the centimetre.
 */
function lastRow(adapter: TestClientAdapter, entity: number) {
  const row = adapter.rows.filter((r) => r.entity === entity).at(-1);
  return row && { flags: row.flags, at: row.position.map((v) => Math.round(v * 100) / 100) };
}

describe('a fresh welcome (resync) and an entity it keeps', () => {
  it("draws a kept entity at the welcome's pose even when no row follows", async () => {
    const net = new ScriptedNet();
    net.welcome(1, racer(START));
    const adapter = testClientAdapter();
    const slot = createGameSlot();
    const engine = await createHeadlessEngine({ modules: [slot.module], fixedHz: 60 });
    await slot.attach(createClientLoop(engine, adapter, net, null), engine.ctx);
    let t = 0;
    const steps = (n: number): void => {
      for (let i = 0; i < n; i += 1) engine.step((t += 1000 / 60));
    };
    engine.step(0);
    steps(2);
    // The racer sets off; the page sees a few rows, then is hidden.
    net.pushRows(10, [{ entity: RACER, flags: RowFlag.POSITION, position: [-2.25, 3.15, 1] }]);
    steps(5);
    expect(lastRow(adapter, RACER)?.at).toEqual([-2.25, 3.15, 1]);
    // Back from hidden: the resync's welcome has the racer at the finish,
    // standing still, so the room sends no row for it after the welcome.
    net.welcome(1, racer(FINISH));
    steps(30);
    expect(adapter.by('spawnCharacter')).toHaveLength(1); // kept: not reloaded
    const drawn = lastRow(adapter, RACER);
    expect(drawn?.at).toEqual([FINISH.x, FINISH.y, FINISH.z]);
    // Snapped there (the page was away), and shown.
    expect((drawn?.flags ?? 0) & RowFlag.TELEPORT).toBe(RowFlag.TELEPORT);
    expect((drawn?.flags ?? 0) & RowFlag.VISIBLE).toBe(RowFlag.VISIBLE);
  });
});
