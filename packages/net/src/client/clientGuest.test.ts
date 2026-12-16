/**
 * A client-role guest against a scripted room. A notification for this
 * player plays a sound on this page; another player's does not.
 * There is no authority guest in this realm, so nothing shares its ECS.
 */
import { createHeadlessEngine } from '@gameable/core/headless';
import { defineGame, prefab, type HostApi } from '@gameable/sdk';
import { createDirectSandbox, createGameSlot } from '@gameable/wasm-host';
import { describe, expect, it } from 'vitest';

import { AUTHORITY_SENDER } from '../protocol/constants.js';
import { createClientLoop } from './ClientLoop.js';
import { stubHost, testClientAdapter } from './clientTesting.js';
import { LOCAL_SOUND_BASE } from './LocalIds.js';
import { ScriptedNet } from './scriptedNet.js';

const game = defineGame({
  features: { multiplayer: { maxPlayers: 6 } },
  assets: ['sfx.notice'],
  spawns: [{ prefab: prefab({ name: 'shared-floor' }), position: [0, 0, 0] }],
  systems: [
    {
      on: 'client',
      run: (ctx) => {
        const notices = ctx.net.messages<{ player: number }>('notice');
        for (let i = 0; i < notices.length; i += 1) {
          if (notices[i].payload.player === ctx.net.localPlayer) ctx.audio.play('sfx.notice');
        }
      },
    },
  ],
});

/** @returns A host that knows the manifest's names, `sfx.notice` among them. */
function namedHost(): HostApi & { ids: Map<string, number> } {
  const ids = new Map<string, number>();
  return {
    ...stubHost(),
    ids,
    resolveId: (name: string) => {
      if (!ids.has(name)) ids.set(name, ids.size + 1);
      return ids.get(name);
    },
  };
}

describe('a client guest', () => {
  it("plays the notification sound on its own page, in the client's sound range", async () => {
    const host = namedHost();
    const sandbox = createDirectSandbox({ mode: 'direct', game, host });
    const net = new ScriptedNet();
    net.maxPlayers = 6;
    const adapter = testClientAdapter();
    const slot = createGameSlot();
    const engine = await createHeadlessEngine({ modules: [slot.module], fixedHz: 60 });
    await slot.attach(createClientLoop(engine, adapter, net, sandbox), engine.ctx);
    engine.step(0);
    net.welcome(2);
    engine.step(1000 / 60);
    expect(sandbox.dead).toBe(false);
    // Someone else is notified: no sound here. Then this player is.
    net.msg(AUTHORITY_SENDER, 'notice', '{"player":4}');
    engine.step(2000 / 60);
    expect(adapter.by('playSound')).toEqual([]);
    net.msg(AUTHORITY_SENDER, 'notice', '{"player":2}');
    engine.step(3000 / 60);
    const sounds = adapter.by('playSound');
    expect(sounds).toHaveLength(1);
    expect(sounds[0].args[0]).toBeGreaterThan(LOCAL_SOUND_BASE);
    expect(sounds[0].args[1]).toBe(host.ids.get('sfx.notice'));
    // A client guest makes no shared entity: shared spawns are the authority's.
    expect(adapter.by('spawn')).toEqual([]);
    await engine.dispose();
  }, 60_000);
});
