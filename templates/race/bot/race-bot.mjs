/** A live room player; the exported testing client owns Colyseus and its serializer. */
import { readFile } from 'node:fs/promises';
import { TestPlayer } from 'gameable/rooms/testing';
import { lookFromLink } from 'gameable/net/page';
import { gapJump } from './jump.mjs';
const [endpoint, code, look] = process.argv.slice(2);
if (!endpoint || !code)
  throw new Error('usage: node bot/race-bot.mjs <rooms-ws-url> <room-code> [look-link]');
// The page origin the room server must allow: RACE_BOT_ORIGIN, or the room server's own site.
const site = new URL(endpoint);
site.protocol = site.protocol === 'ws:' ? 'http:' : 'https:';
const origin = process.env.RACE_BOT_ORIGIN || site.origin;
// Read the plain numeric table: Node need not compile the guest's TypeScript.
const source = await readFile(new URL('../src/course.ts', import.meta.url), 'utf8');
const match = /GAP_EDGES = \[([^\]]+)\]/.exec(source);
if (!match) throw new Error('course has no gap table');
const lead = Number(/BOT_JUMP_LEAD = ([\d.]+)/.exec(source)?.[1]);
const edges = match[1].split(',').map(Number);
const player = await TestPlayer.joinById(
  endpoint,
  code,
  {
    game: 'template-race',
    name: 'Race bot',
    ...(look ? { look: lookFromLink(look) } : {}),
  },
  { origin },
);
let previousJump = false;
const timer = globalThis.setInterval(() => {
  const p = player.replica.entities.get(player.replica.entity);
  if (!p) return;
  // Aim for the centre after a shove or a checkpoint respawn.
  const keys = ['KeyW'];
  if (p[0] > 0.5) keys.push('KeyA');
  if (p[0] < -0.5) keys.push('KeyD');
  const jump = gapJump(p[2], edges, lead);
  if (jump && !previousJump) keys.push('Space');
  previousJump = jump;
  player.hold(keys);
  player.sendInput();
}, 1000 / 60);
async function stop() {
  globalThis.clearInterval(timer);
  await player.leave();
  process.exit(0);
}
process.on('SIGINT', () => {
  void stop();
});
process.on('SIGTERM', () => {
  void stop();
});
