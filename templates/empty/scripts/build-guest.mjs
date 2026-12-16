#!/usr/bin/env node
/** Build the guest with the same pipeline as the gameable CLI. */
import { fileURLToPath } from 'node:url';
import { guestBuild } from 'gameable/cli/guest-build';

const gameDir = fileURLToPath(new URL('../', import.meta.url));
await guestBuild({
  gameDir,
  workDir: `${gameDir}/build`,
  guestDir: `${gameDir}/build/guest`,
  force: process.argv.includes('--force'),
  onLog: process.argv.includes('--quiet') ? () => {} : console.log,
});
