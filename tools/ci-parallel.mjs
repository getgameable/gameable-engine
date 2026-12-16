#!/usr/bin/env node
// Usage: node tools/ci-parallel.mjs <overall-label> <commands.json>
// Each entry is { label, command: [executable, ...args], after?: [labels] }.
// Dependencies wait for completion, including failure: every check still runs.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const validLabel = (value) => typeof value === 'string' && /^[A-Za-z0-9._-]+$/.test(value);
const elapsed = (start) => (Number(process.hrtime.bigint() - start) / 1e9).toFixed(1);

function validate(tasks, label, concurrency) {
  if (!validLabel(label)) throw new Error('Invalid overall label');
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw new Error('CI_PARALLEL must be a positive integer');
  }
  if (!Array.isArray(tasks) || tasks.length === 0) throw new Error('Expected labelled commands');
  const labels = new Set([label]);
  for (const task of tasks) {
    if (!validLabel(task.label) || labels.has(task.label)) {
      throw new Error('Invalid/duplicate label');
    }
    labels.add(task.label);
    if (
      !Array.isArray(task.command) ||
      !task.command.length ||
      !task.command.every((arg) => typeof arg === 'string') ||
      !task.command[0] ||
      !Array.isArray(task.after ?? [])
    ) {
      throw new Error(`Invalid command/dependencies: ${task.label}`);
    }
  }
  const pending = [...tasks];
  const visited = new Set();
  while (pending.length) {
    const index = pending.findIndex((task) => (task.after ?? []).every((dep) => visited.has(dep)));
    if (index < 0) throw new Error('Unknown or cyclic command dependency');
    visited.add(pending.splice(index, 1)[0].label);
  }
}

function execute(task, write) {
  const started = process.hrtime.bigint();
  const [command, ...args] = task.command;
  // Match ci-time.mjs: invoke Windows npm's JS launcher without a shell.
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
  return new Promise((resolveTask) => {
    const chunks = [];
    let spawnError;
    const finish = (status) => {
      const output = Buffer.concat(chunks).toString('utf8');
      write(
        `[${task.label}]\n${output}${output && !output.endsWith('\n') ? '\n' : ''}` +
        `ci-duration stage=${task.label} seconds=${elapsed(started)} status=${status}\n`,
      );
      resolveTask({ label: task.label, status });
    };
    let child;
    try {
      child = spawn(executable, commandArgs, { stdio: ['ignore', 'pipe', 'pipe'], shell: false });
    } catch (error) {
      chunks.push(Buffer.from(`${error.message}\n`));
      finish(127);
      return;
    }
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => chunks.push(chunk));
    child.on('error', (error) => {
      spawnError = error;
      chunks.push(Buffer.from(`${error.message}\n`));
    });
    // close waits for both output streams, unlike exit.
    child.on('close', (code, signal) => {
      if (signal) chunks.push(Buffer.from(`terminated by ${signal}\n`));
      finish(spawnError ? 127 : (code ?? 1));
    });
  });
}

/** Run labelled commands with bounded concurrency and completion dependencies. */
export async function runParallel(
  tasks,
  {
    label = 'check',
    concurrency = Number(process.env.CI_PARALLEL ?? 3),
    write = (block) => process.stdout.write(block),
  } = {},
) {
  validate(tasks, label, concurrency);
  const started = process.hrtime.bigint();
  const pending = [...tasks];
  const completed = new Set();
  const running = new Map();
  const failures = [];
  while (pending.length || running.size) {
    while (running.size < concurrency) {
      const index = pending.findIndex((task) =>
        (task.after ?? []).every((dep) => completed.has(dep)),
      );
      if (index < 0) break;
      const task = pending.splice(index, 1)[0];
      running.set(task.label, execute(task, write));
    }
    const result = await Promise.race(running.values());
    running.delete(result.label);
    completed.add(result.label);
    if (result.status !== 0) failures.push(result.label);
  }
  const status = failures.length ? 1 : 0;
  if (failures.length) write(`Failed commands: ${failures.join(', ')}\n`);
  write(`ci-duration stage=${label} seconds=${elapsed(started)} status=${status}\n`);
  return status;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [label, file, ...extra] = process.argv.slice(2);
    if (!label || !file || extra.length) {
      throw new Error('usage: node tools/ci-parallel.mjs <overall-label> <commands.json>');
    }
    process.exitCode = await runParallel(JSON.parse(readFileSync(file, 'utf8')), { label });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
