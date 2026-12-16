import { describe, expect, it, vi } from 'vitest';

vi.mock('../../character/src/characters', () => ({
  createCharacterBridge: vi.fn((o: unknown) => ({ bridge: true, o })),
}));

import { createHeadlessEngine, FeatureError } from '@gameable/core';

import { clientFeatures } from 'gameable/host/features';

describe('clientFeatures', () => {
  it('lists characters, multiplayer and vfx', () => {
    expect(Object.keys(clientFeatures())).toEqual(['characters', 'multiplayer', 'vfx']);
  });
  it('multiplayer: no page address and no url (Node), a clear FeatureError', async () => {
    const loading = clientFeatures().multiplayer({ maxPlayers: 6 });
    await expect(loading).rejects.toThrow(FeatureError);
    await expect(clientFeatures().multiplayer({})).rejects.toThrow(
      /no room server\. Pass \{ url \}/,
    );
  }, 30_000); // the first import of the rooms client: 2.5 to 3.9 s alone, over 5 s under load
  it('multiplayer: by default a ColyseusConnection to <page origin>/services/rooms/', async () => {
    const { ColyseusConnection } = await import('@gameable/rooms/client');
    const loaded = await clientFeatures({
      multiplayer: { location: { href: 'https://play.example/m/?room=KQTX' }, game: 'party' },
    }).multiplayer({ maxPlayers: 6 });
    const net = (await loaded.bind!({} as never)) as { connection: unknown };
    expect(net.connection).toBeInstanceOf(ColyseusConnection);
    const options = (net.connection as { options: { url: string; game: string } }).options;
    expect(options).toMatchObject({ url: 'wss://play.example/services/rooms/', game: 'party' });
  });
  it("multiplayer: the page's connection and name ride along; the game's seats come from its options", async () => {
    const { createLoopbackConnection } = await import('@gameable/net/client');
    const { loopbackPair } = await import('@gameable/net/testing');
    const connection = createLoopbackConnection({ connect: () => loopbackPair()[0] });
    const loaded = await clientFeatures({ multiplayer: { connection, name: 'Ana' } }).multiplayer({
      maxPlayers: 6,
    });
    expect(loaded.name).toBe('multiplayer');
    expect(loaded.modules.map((m) => m.id)).toEqual(['net']);
    const net = (await loaded.bind!({} as never)) as { maxPlayers: number };
    expect(net.maxPlayers).toBe(6);
  });
  it('characters: no modules, a bind that builds the bridge from the engine', async () => {
    const loaded = await clientFeatures().characters({});
    expect(loaded.modules).toEqual([]);
    const engine = { renderer: 'R', scene: 'S' } as never;
    const bound = (await loaded.bind!(engine)) as { bridge: boolean; o: { renderer: string } };
    expect(bound.bridge).toBe(true);
    expect(bound.o.renderer).toBe('R');
  });
  it("characters: the page's own bridge options ride along, the engine is never overridden", async () => {
    const warn = (): void => undefined;
    const srcOf = (): string => 'https://example.com/character.json';
    const loaded = await clientFeatures({
      characters: { warn, srcOf, headOffset: [0, 1, 0] },
    }).characters({});
    const engine = { renderer: 'R', scene: 'S' } as never;
    const bound = (await loaded.bind!(engine)) as {
      o: { warn: unknown; srcOf: unknown; headOffset: number[]; engine: unknown };
    };
    expect(bound.o.warn).toBe(warn);
    expect(bound.o.srcOf).toBe(srcOf);
    expect(bound.o.headOffset).toEqual([0, 1, 0]);
    expect(bound.o.engine).toBe(engine);
  });
  it("characters: the game's own word on the movement system reaches the bridge", async () => {
    const engine = { renderer: 'R', scene: 'S' } as never;
    const bound = async (declared: Record<string, unknown>, page?: object): Promise<unknown> => {
      const loaded = await clientFeatures(page ? { characters: page } : {}).characters(declared);
      return ((await loaded.bind!(engine)) as { o: { motion?: unknown } }).o.motion;
    };
    // nothing said: nothing passed (the bridge's own default: on)
    expect(await bound({})).toBeUndefined();
    // the one switch
    expect(await bound({ motion: false })).toBe(false);
    // the page may switch it off too, whatever the game says
    expect(await bound({ motion: { carry: true } }, { motion: false })).toBe(false);
    // the game's dials over the page's own setting
    expect(
      await bound(
        { motion: { responsiveness: 0.9 } },
        { motion: { shared: '/x.bin', carry: false } },
      ),
    ).toEqual({ shared: '/x.bin', carry: false, responsiveness: 0.9 });
    // the actions, off by default, by the game's own word
    expect(await bound({ motion: { actions: true } })).toEqual({ actions: true });
    // the shared set alone, and the pace of a turn on the spot, by the game's own word
    expect(await bound({ motion: { set: 'shared', turn: 'easy' } })).toEqual({
      set: 'shared',
      turn: 'easy',
    });
  });
  it('characters: binding to a headless engine throws a FeatureError', async () => {
    const loaded = await clientFeatures().characters({});
    const engine = await createHeadlessEngine();
    await expect(loaded.bind!(engine)).rejects.toThrow(FeatureError);
    await expect(loaded.bind!(engine)).rejects.toThrow(/cannot run headless/);
    await engine.dispose();
  });
});
