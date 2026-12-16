/** Deliberately hostile. Only execute inside a disposable, bounded wasm worker. */
import { defineGame } from 'gameable';

const retained: Uint8Array[] = [];
export default defineGame({
  features: { multiplayer: { maxPlayers: 2, sendHz: 20 } },
  systems: [
    (ctx) => {
      if (ctx.net.messages('attack:loop').length) {
        for (;;) {
          /* deliberately never returns from tick */
        }
      }
      if (ctx.net.messages('attack:memory').length) {
        for (;;) {
          const block = new Uint8Array(16 * 1024 * 1024);
          block.fill(1);
          retained.push(block);
        }
      }
      if (ctx.net.messages('attack:flood').length) {
        const payload = 'x'.repeat(1800);
        for (let i = 0; i < 6000; i++) ctx.net.send('flood', payload);
      }
      if (ctx.net.messages('attack:oversized').length) {
        ctx.net.send('oversized', '💣'.repeat(1024));
        ctx.net.send('proof', { sent: true });
      }
    },
  ],
});
