#!/usr/bin/env node
// Usage: node tools/ci-time.mjs <label> -- <command> [args...]
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';

const [label, separator, command, ...args] = process.argv.slice(2);
if (!label || /[^A-Za-z0-9._-]/.test(label) || separator !== '--' || !command) {
  console.error('usage: node tools/ci-time.mjs <label> -- <command> [args...]');
  process.exit(2);
}

// Windows npm/npx launchers are .cmd files. Run their JS entry points directly
// so arguments stay literal and no shell is needed.
const npmCommand = process.platform === 'win32' && /^(npm|npx)(\.cmd)?$/i.test(command);
const executable = npmCommand ? process.execPath : command;
const commandArgs = npmCommand
  ? [
      join(
        dirname(process.execPath),
        'node_modules/npm/bin',
        `${command.slice(0, 3).toLowerCase()}-cli.js`,
      ),
      ...args,
    ]
  : args;

const started = process.hrtime.bigint();
let status;
let exitCode;
try {
  const child = spawnSync(executable, commandArgs, { stdio: 'inherit', shell: false });
  if (child.error) {
    status = 'spawn-error';
    exitCode = 127;
  } else if (child.signal) {
    status = child.signal;
    exitCode = 1;
  } else {
    status = child.status;
    exitCode = child.status;
  }
} catch {
  status = 'spawn-error';
  exitCode = 127;
}
const seconds = (Number(process.hrtime.bigint() - started) / 1e9).toFixed(1);
console.log(`ci-duration stage=${label} seconds=${seconds} status=${status}`);
process.exitCode = exitCode;
