import { createHeadlessEngine } from '@gameable/core/headless';
import { createGameSlot } from '@gameable/wasm-host';
import { expect, it } from 'vitest';

import { createClientLoop } from './ClientLoop.js';
import { testClientAdapter } from './clientTesting.js';
import { ScriptedNet } from './scriptedNet.js';

it('clamps a ten-minute frame gap and carries no input backlog into subsequent frames', async () => {
  const net = new ScriptedNet();
  net.welcome(0);
  const slot = createGameSlot();
  const engine = await createHeadlessEngine({ modules: [slot.module], fixedHz: 60 });
  try {
    await slot.attach(createClientLoop(engine, testClientAdapter(), net, null), engine.ctx);
    engine.step(0);
    const timing = engine.step(600_000);
    expect(timing.clamped).toBe(true);
    expect(timing.substeps).toBe(5);
    expect(net.inputs).toEqual([1, 2, 3, 4, 5]);
    expect(engine.loop.accumulator).toBeLessThan(engine.loop.fixedDt);
    for (let frame = 1; frame <= 60; frame += 1) {
      expect(engine.step(600_000 + (frame * 1000) / 60).substeps).toBe(1);
    }
    expect(net.inputs).toHaveLength(65);
  } finally {
    await engine.dispose();
  }
});
