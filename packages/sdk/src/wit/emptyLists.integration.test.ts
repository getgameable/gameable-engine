/** Real QuickJS regression; opt in with GAMEABLE_BOUNDARY=1 like tests/boundary. */
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, it, vi } from 'vitest';
import { createSandbox, type Sandbox } from '@gameable/wasm-host';
import { createMockHost, createGameConfig, createFrameInput } from '@gameable/test-harness';

it.runIf(process.env.GAMEABLE_BOUNDARY === '1')(
  'lifts empty nested command lists through the action template toolchain',
  async () => {
    const root = fileURLToPath(new URL('../../../../', import.meta.url));
    const scratch = await mkdtemp(join(tmpdir(), 'qjs-empty-lists-'));
    let sandbox: Sandbox | undefined;
    try {
      await cp(join(root, 'templates/action/scripts'), join(scratch, 'scripts'), {
        recursive: true,
      });
      await cp(join(root, 'templates/action/package.json'), join(scratch, 'package.json'));
      await symlink(join(root, 'node_modules'), join(scratch, 'node_modules'), 'junction');
      await mkdir(join(scratch, 'src'));
      await writeFile(
        join(scratch, 'src/game.ts'),
        `import { defineGame, character, physics, music } from 'gameable';
const clips = ['attack'];
const weights = new Float32Array([1]);
const empty = [];
const expression = new Float32Array(52);
function clearWeights() { character.setClipWeights(1, empty, empty, 1); }
export default defineGame({
  update(ctx) {
    if (ctx.frame === 1) character.setClipWeights(1, clips, weights, 1);
    if (ctx.frame === 2) clearWeights();
    if (ctx.frame === 3) character.setExpression(1, 'arkit52', expression);
    if (ctx.frame === 4) physics.raycastBatch(empty);
    if (ctx.frame === 5) music.play(1);
    if (ctx.frame === 6) character.setClipWeights(1, clips, weights, 1);
    if (ctx.frame === 7) ctx.net.local(clearWeights);
  },
});`,
      );
      // Keep the template's own build:guest entry and the CLI's exact jco flags.
      await promisify(execFile)(process.execPath, ['scripts/build-guest.mjs', '--quiet'], {
        cwd: scratch,
        timeout: 600_000,
      });
      const guest = join(scratch, 'build/guest');
      const host = createMockHost();
      const batch = vi.spyOn(host, 'raycastBatch');
      sandbox = await createSandbox({
        mode: 'wasm',
        host,
        guestModuleUrl: pathToFileURL(join(guest, 'game.js')).href,
        getCoreModule: async (path) => WebAssembly.compile(await readFile(join(guest, path))),
      });
      sandbox.init(createGameConfig());
      for (let frame = 0; frame <= 7; frame++) {
        const output = sandbox.tick(createFrameInput({ frame }));
        expect(host.warnings(), `frame ${String(frame)}`).toEqual([]);
        expect(sandbox.dead, `frame ${String(frame)}`).toBe(false);
        if (frame === 1 || frame === 6)
          expect(output.commands).toContainEqual({
            tag: 'set-clip-weights',
            val: { entity: 1, clips: ['attack'], weights: new Float32Array([1]), timeScale: 1 },
          });
        if (frame === 2 || frame === 3 || frame === 7) {
          const commands = frame === 7 ? output.localCommands : output.commands;
          const command = commands.find(
            (cmd) => cmd.tag === (frame === 3 ? 'set-expression' : 'set-clip-weights'),
          );
          expect(command).toBeDefined();
          expect((command?.val as { weights: ArrayLike<number> }).weights.length).toBe(
            frame === 3 ? 52 : 0,
          );
        }
      }
      expect(batch).toHaveBeenCalledTimes(1);
      expect(batch).toHaveBeenCalledWith([]);
    } finally {
      sandbox?.shutdown();
      await rm(scratch, { recursive: true, force: true });
    }
  },
  600_000,
);
