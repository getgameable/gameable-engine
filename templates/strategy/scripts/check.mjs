/** Run the final strategy checks sequentially in the prepared check checkout. */
import { spawnSync } from 'node:child_process';
const checks = [
  ['npx', ['vitest', 'run', 'templates/strategy', '--pool=forks', '--maxWorkers=2']],
  ['npx', ['tsc', '-b', '--noEmit']],
  ['node', ['tools/typecheck-apps.mjs']],
  ['node', ['templates/strategy/scripts/build-guest.mjs']],
];
let failed = false;
for (const [command, args] of checks) {
  console.log(`CHECK: ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  console.log(`RESULT: ${result.status ?? 1}`);
  if (result.status !== 0) failed = true;
}
process.exitCode = failed ? 1 : 0;
