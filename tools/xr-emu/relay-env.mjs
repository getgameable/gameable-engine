/**
 * The visit page's conversation relay for a test container: the engine's own relay (`gameable/conversation/relay`),
 * the service keys read from this process's environment alone (never a file in the tree, never printed), the
 * characters by the ids the pages pass. For the emulator rig's talk proof where no desk relay can be reached.
 *
 *   RELAY_CHARACTERS=vesper=Vesper,ari=gameable-ari RELAY_FACE=isaac-gnm \
 *   CONVORCHER_URL=... CONVORCHER_KEY=... PARLAY_URL=wss://.../ws PARLAY_KEY=... \n *   RELAY_ORIGINS=http://127.0.0.1:5399 node relay-env.mjs [port]
 *
 * `RELAY_CHARACTERS` is `<page id>=<brain name>[:<story>][@<face>]`, comma-separated; `@none` asks the service for no
 * lip-sync model (the 52 standard face weights, as the companion's published relay does). The older single form works:
 * `RELAY_CHARACTER=vesper RELAY_BRAIN=Vesper [RELAY_STORY=...]`. No story unless one is named: the plain brain, as the
 * studio's own chat opens it (the character's persona and voice); a story the service does not hold made Vesper
 * answer as a generic assistant.
 *
 * Run it from the tree's root (its `node_modules` resolve `gameable`). Answers on 127.0.0.1 only.
 */
import { createConversationRelay } from 'gameable/conversation/relay';

const port = Number(process.argv[2] || process.env.RELAY_PORT || 8788);
const missing = ['CONVORCHER_URL', 'CONVORCHER_KEY', 'PARLAY_URL', 'PARLAY_KEY'].filter((k) => !process.env[k]);
if (missing.length > 0) {
  console.error(`relay-env: ${missing.join(', ')} not set; nothing started.`);
  process.exit(2);
}
const face = process.env.RELAY_FACE || 'isaac-gnm';
/** @type {Record<string, { character: string; story?: string; a2f: string }>} */
const characters = {};
if (process.env.RELAY_CHARACTERS) {
  for (const entry of process.env.RELAY_CHARACTERS.split(',')) {
    const [id, rest] = entry.trim().split('=');
    if (!id || !rest) continue;
    const [named, ownFace] = rest.split('@');
    const [brain, story] = named.split(':');
    const a2f = ownFace === 'none' ? undefined : ownFace || face;
    characters[id] = { character: brain, ...(story ? { story } : {}), ...(a2f ? { a2f } : {}) };
  }
} else {
  const id = process.env.RELAY_CHARACTER || 'vesper';
  characters[id] = {
    // Vesper's brain named "Vesper" (the brain's name is what she introduces herself by).
    character: process.env.RELAY_BRAIN || 'Vesper',
    ...(process.env.RELAY_STORY ? { story: process.env.RELAY_STORY } : {}),
    a2f: face,
  };
}
const server = createConversationRelay({
  convorcherUrl: process.env.CONVORCHER_URL,
  convorcherKey: process.env.CONVORCHER_KEY,
  parlayUrl: process.env.PARLAY_URL,
  parlayKey: process.env.PARLAY_KEY,
  origins: (process.env.RELAY_ORIGINS || 'http://127.0.0.1:5399,http://localhost:5399')
    .split(',')
    .map((s) => s.trim()),
  characters,
});
server.listen(port, '127.0.0.1', () => {
  console.log(`relay-env: ${Object.keys(characters).join(', ')} ready on 127.0.0.1:${String(port)}`);
});
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => server.close(() => process.exit(0)));
