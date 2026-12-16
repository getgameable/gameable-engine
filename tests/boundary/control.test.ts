import { describe, expect, it } from 'vitest';

import {
  BOUNDARY_ENABLED,
  createBoundaryHost,
  createDirect,
  createWasmSandbox,
} from './harness.ts';

describe.skipIf(!BOUNDARY_ENABLED)('client control reaches guest code', () => {
  it('preserves decoded control through room input and encoder in direct and wasm modes', async () => {
    const { createInputEncoder, createInputSnapshot } = await import('@gameable/wasm-host');
    const { createGameConfig } = await import('@gameable/test-harness');
    const { decodeInput, INPUT_FRAME_BYTES } = await import('@gameable/net');
    const { NeutralInput } = await import('../../packages/net/src/client/NeutralInput.js');
    const { RoomPlayer } = await import('../../packages/net/src/server/room/RoomPlayer.js');
    const { RoomInputs } = await import('../../packages/net/src/server/room/RoomInputs.js');
    const { blankInput, inputFrame } =
      await import('../../packages/net/src/server/room/roomTesting.js');
    const source = blankInput();
    Object.assign(source.control, { yaw: 1.25, pitch: -0.5, moveX: 1, moveY: -1, spawn: 321 });
    const wire = inputFrame(42, source);
    expect(wire.length).toBe(INPUT_FRAME_BYTES);
    const decoded = blankInput();
    const seq = decodeInput(wire, decoded)!.seq;
    const seat = new RoomPlayer(1, 'secret', 'Ana', 'a', 0);
    seat.absorb(seq, decoded);
    const inputs = new RoomInputs();
    inputs.add(1);
    inputs.absorb(1, seat.pendingSeq, seat.pending);
    const results: unknown[][] = [];
    for (const sandbox of [
      await createDirect(await createBoundaryHost(), 'control'),
      await createWasmSandbox(await createBoundaryHost(), 'control'),
    ]) {
      sandbox.init(createGameConfig({ options: '{"net":{"role":"authority","maxPlayers":2}}' }));
      const encoder = createInputEncoder();
      const huds: unknown[] = [];
      for (let frame = 0; frame < 3; frame += 1) {
        if (frame === 2) {
          const release = new NeutralInput();
          release.remember(42, source);
          const { encodeInput } = await import('@gameable/net');
          const out = new DataView(new ArrayBuffer(INPUT_FRAME_BYTES));
          encodeInput(out, release.seq, release.snapshot);
          decodeInput(new Uint8Array(out.buffer), decoded);
          inputs.absorb(1, 42, decoded);
        }
        const tick = encoder.encode({
          frame,
          dt: 1 / 60,
          elapsed: frame / 60,
          inputState: createInputSnapshot(),
          bodies: new Float32Array(0),
          bodyCount: 0,
          players: [{ player: 1, seq: inputs.seqFor(1), input: inputs.snapshotFor(1) }],
          events: frame === 0 ? [{ tag: 'player-joined', val: { player: 1, name: 'Ana' } }] : [],
        });
        expect(tick.players?.[0].seq).toBe(42);
        const result = sandbox.tick(tick);
        // HUD dirty flags omit unchanged data on the second tick.
        if (result.hud !== undefined) huds.push(JSON.parse(result.hud));
        inputs.consumed();
      }
      results.push(huds);
      sandbox.shutdown();
      // Restore state before exercising the other mode.
      inputs.absorb(1, 42, source);
    }
    expect(results[0][0]).toEqual(source.control);
    expect(results[0].at(-1)).toEqual({ ...source.control, moveX: 0, moveY: 0 });
    expect(results[1]).toEqual(results[0]);
  }, 600_000);
  it('returns the final local look after integration in direct and wasm modes', async () => {
    const { createInputEncoder, createInputSnapshot } = await import('@gameable/wasm-host');
    const { createGameConfig } = await import('@gameable/test-harness');
    const looks: unknown[][] = [];
    for (const mode of ['direct', 'wasm'] as const) {
      const host = await createBoundaryHost();
      const sandbox =
        mode === 'direct'
          ? await createDirect(host, 'control')
          : await createWasmSandbox(host, 'control');
      sandbox.init(
        createGameConfig({ options: '{"net":{"role":"client","localPlayer":1,"maxPlayers":2}}' }),
      );
      const encoder = createInputEncoder();
      const snapshot = createInputSnapshot();
      snapshot.mouse.locked = true;
      snapshot.control = { yaw: 2, pitch: 1, moveX: 0, moveY: 0, spawn: 0 };
      const input = {
        keys: { down: snapshot.down, pressed: snapshot.pressed, released: snapshot.released },
        mods: snapshot.mods,
        mouse: snapshot.mouse,
        gamepads: [],
        focused: true,
        control: snapshot.control,
      };
      const seen: unknown[] = [];
      for (let frame = 0; frame < 3; frame += 1) {
        snapshot.mouse.dx = frame === 0 ? 100 : 0;
        snapshot.mouse.dy = frame === 1 ? 10000 : frame === 2 ? -200 : 0;
        const output = sandbox.tick(
          encoder.encode({
            frame,
            dt: 1 / 60,
            elapsed: frame / 60,
            inputState: snapshot,
            bodies: new Float32Array(0),
            bodyCount: 0,
            players: [{ player: 1, seq: frame + 1, input }],
          }),
        );
        expect(sandbox.dead).toBe(false);
        seen.push({ ...output.look });
      }
      looks.push(seen);
      sandbox.shutdown();
    }
    expect(looks[1]).toEqual(looks[0]);
    expect(looks[0]).toEqual([
      { yaw: Math.fround(-0.25), pitch: 0 },
      { yaw: Math.fround(-0.25), pitch: Math.fround(-Math.PI / 2 + 0.001) },
      { yaw: Math.fround(-0.25), pitch: Math.fround(-Math.PI / 2 + 0.501) },
    ]);
  }, 600_000);
});
