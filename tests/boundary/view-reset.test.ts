import { describe, expect, it } from 'vitest';

import { BOUNDARY_ENABLED, createBoundaryHost, createDirect, createWasmSandbox } from './harness';

describe.skipIf(!BOUNDARY_ENABLED)('acknowledged view resets across the component', () => {
  it('preserves generation commands and page/room resets in direct and wasm modes', async () => {
    const { createInputEncoder, createInputSnapshot } = await import('@gameable/wasm-host');
    const { createGameConfig } = await import('@gameable/test-harness');
    const results: unknown[][] = [];
    for (const mode of ['direct', 'wasm'] as const) {
      const seen: unknown[] = [];
      for (const role of ['authority', 'client'] as const) {
        const host = await createBoundaryHost();
        const sandbox =
          mode === 'direct'
            ? await createDirect(host, 'view-reset')
            : await createWasmSandbox(host, 'view-reset');
        sandbox.init(
          createGameConfig({
            options: JSON.stringify({ net: { role, localPlayer: 1, maxPlayers: 2 } }),
          }),
        );
        const encoder = createInputEncoder();
        const snapshot = createInputSnapshot();
        snapshot.mouse.locked = true;
        snapshot.mouse.dx = 100;
        snapshot.control = { yaw: 1.25, pitch: -0.5, moveX: 0, moveY: 0, spawn: 0 };
        const generations = role === 'authority' ? [0, 1, 1, 2, 2, 3] : [1, 1, 2, 2, 3, 3];
        for (let frame = 0; frame < generations.length; frame += 1) {
          snapshot.control.spawn = generations[frame];
          const input = {
            keys: { down: snapshot.down, pressed: snapshot.pressed, released: snapshot.released },
            mods: snapshot.mods,
            mouse: snapshot.mouse,
            focused: true,
            gamepads: [],
            control: snapshot.control,
          };
          const output = sandbox.tick(
            encoder.encode({
              frame,
              dt: 1 / 60,
              elapsed: frame / 60,
              inputState: snapshot,
              bodies: new Float32Array(0),
              bodyCount: 0,
              events:
                frame === 0 ? [{ tag: 'player-joined', val: { player: 1, name: 'Ana' } }] : [],
              players: [{ player: 1, seq: frame + 1, input }],
            }),
          );
          expect(sandbox.dead).toBe(false);
          const json =
            output.hud ?? output.commands.find((c) => c.tag === 'set-player-hud')?.val.hud;
          expect(json).toBeDefined();
          const hud = JSON.parse(json!) as { yaw: number; pitch: number; spawn: number };
          const expectedYaw =
            role === 'authority' ? (frame % 2 === 0 ? 0 : 1.25) : frame % 2 === 0 ? -0.25 : -0.5;
          expect(hud.yaw).toBe(expectedYaw);
          expect(hud.pitch).toBe(role === 'authority' && frame % 2 === 1 ? -0.5 : -0.3);
          expect(hud.spawn).toBe(Math.floor(frame / 2) + 1);
          const commands = output.commands.filter((c) => c.tag === 'set-player-entity');
          expect(commands).toHaveLength(role === 'authority' && frame % 2 === 0 ? 1 : 0);
          // Direct output commands are pooled; copy before the next tick reuses them.
          seen.push({ hud, commands: commands.map((c) => ({ tag: c.tag, val: { ...c.val } })) });
        }
        sandbox.shutdown();
      }
      results.push(seen);
    }
    expect(results[1]).toEqual(results[0]);
  }, 600_000);
});
