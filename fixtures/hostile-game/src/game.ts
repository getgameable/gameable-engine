/**
 * Deliberately unsafe resource-limit fixture. Never run on a host without
 * containment. Select init failure with config.options.hostileInit; otherwise
 * send hostile:loop, hostile:memory or hostile:frames after joining.
 */
import { defineGame } from 'gameable';

const retained: Uint8Array[] = [];
let allocateEachFrame = false;

export default defineGame({
  features: { multiplayer: { maxPlayers: 2, sendHz: 20 } },
  init(ctx) {
    retained.length = 0;
    allocateEachFrame = false;
    if (ctx.config.seed === 0xdead || ctx.config.options?.includes('"hostileInit":true'))
      throw new Error('hostile-game: init failed');
  },
  systems: [
    (ctx) => {
      if (ctx.net.messages('hostile:loop').length > 0) {
        // Intentional infinite loop: only an execution boundary may stop it.
        for (;;) {
          /* hostile */
        }
      }
      if (ctx.net.messages('hostile:memory').length > 0) {
        // Retain and touch every page: this must hit the wasm memory maximum.
        for (;;) {
          const block = new Uint8Array(16 * 1024 * 1024);
          block.fill(1);
          retained.push(block);
        }
      }
      if (ctx.net.messages('hostile:frames').length > 0) allocateEachFrame = true;
      if (allocateEachFrame) {
        const block = new Uint8Array(16 * 1024 * 1024);
        block.fill(2);
        retained.push(block);
      }
      if (ctx.net.messages('ping').length > 0) ctx.net.send('pong', { frame: ctx.frame });
    },
  ],
});
