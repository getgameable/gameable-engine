#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const usage =
  'usage: node tools/ci-plan.mjs --base <rev> [--head <rev>] [--full] ' +
  '[--check tools/ci-check.json] --out <plan.json> [--summary <summary.json>]';

function options(args) {
  const result = { head: 'HEAD', check: 'tools/ci-check.json' };
  const seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const key = args[i].slice(2);
    if (
      !args[i].startsWith('--') ||
      !['base', 'head', 'full', 'check', 'out', 'summary'].includes(key) ||
      seen.has(key)
    ) {
      throw new Error(usage);
    }
    seen.add(key);
    if (key === 'full') result.full = true;
    else {
      const value = args[++i];
      if (!value || value.startsWith('--')) throw new Error(usage);
      result[key] = value;
    }
  }
  if (!result.base || !result.out) throw new Error(usage);
  return result;
}

function git(args) {
  const result = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`git ${args[0]} failed`);
  return result.stdout;
}

function changes(base, head) {
  let baseSha;
  let headSha;
  try {
    baseSha = git(['rev-parse', '--verify', '--end-of-options', `${base}^{commit}`]).trim();
  } catch {
    return { base: null, changed: [], reason: `base ${base} not found` };
  }
  try {
    headSha = git(['rev-parse', '--verify', '--end-of-options', `${head}^{commit}`]).trim();
  } catch {
    return { base: null, changed: [], reason: `head ${head} not found` };
  }
  let ancestor = null;
  try {
    ancestor = git(['merge-base', baseSha, headSha]).trim();
    // Disable rename detection so moves affect both the source and destination.
    const changed = git(['diff', '--name-only', '-z', '--no-renames', ancestor, headSha])
      .split('\0')
      .filter(Boolean)
      .sort();
    return { base: ancestor, changed };
  } catch (error) {
    return { base: ancestor, changed: [], reason: error.message };
  }
}

function workspaces() {
  const globs = readJson('package.json').workspaces;
  return [...new Set(globSync(globs).map((dir) => dir.replaceAll('\\', '/')))]
    .sort()
    .filter((dir) => existsSync(`${dir}/package.json`))
    .map((dir) => {
      const manifest = readJson(`${dir}/package.json`);
      const dependencies = new Set(
        ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].flatMap(
          (field) => Object.keys(manifest[field] ?? {}),
        ),
      );
      return { dir, name: manifest.name, dependencies };
    });
}

function classify(changed, members) {
  const affected = new Set();
  let docs = false;
  let docsTools = false;
  let core;
  for (const file of changed) {
    const member = members.find(({ dir }) => file.startsWith(`${dir}/`));
    if (member) affected.add(member.dir);
    else if (file.startsWith('tools/docs/')) docsTools = true;
    else if (
      /^(docs\/|adr\/|specs\/|\.changeset\/[^/]+\.md$|[^/]+\.md$|llms[^/]*\.txt$)/.test(file)
    ) docs = true;
    else core ??= file;
  }
  let added;
  do {
    added = false;
    const names = new Set(members.filter(({ dir }) => affected.has(dir)).map(({ name }) => name));
    for (const member of members) {
      if (!affected.has(member.dir) && [...names].some((name) => member.dependencies.has(name))) {
        affected.add(member.dir);
        added = true;
      }
    }
  } while (added);
  return { affected: [...affected].sort(), docs, docsTools, core };
}

/**
 * Tests that read the whole tree, not one workspace: every partial plan runs them, docs-only
 * changes included. The host test holds each template's imports to its host.json; the denylist
 * test keeps internal wording out of what a public snapshot carries.
 */
const WHOLE_TREE_TESTS = ['tools/games/host.test.mjs', 'tools/public/denylist.test.mjs'];

function narrow(tasks, affected, docs, docsTools) {
  const packages = affected.filter((dir) => dir.startsWith('packages/'));
  const configs = packages.filter((dir) => existsSync(`${dir}/tsconfig.json`));
  const apps = affected.filter(
    (dir) => /^(templates|examples)\//.test(dir) && existsSync(`${dir}/tsconfig.json`),
  );
  const tests = [
    ...affected.map((dir) => `${dir}/`),
    ...(packages.length ? ['tests/'] : []),
    ...(docsTools ? ['tools/docs/'] : []),
    ...WHOLE_TREE_TESTS.filter((file) => existsSync(file)),
  ].sort();
  const commands = {
    typecheck: configs.length
      ? [
          'node',
          'node_modules/typescript/bin/tsc',
          '-b',
          '--noEmit',
          ...configs.map((dir) => `${dir}/tsconfig.json`),
        ]
      : null,
    'typecheck-apps': apps.length ? ['node', 'tools/typecheck-apps.mjs', ...apps] : null,
    'sdk-report': affected.includes('packages/sdk'),
    // a workspace with nothing ESLint lints (fixtures/arena-game: no config block matches its files) is no error
    lint: affected.length
      ? ['node', 'node_modules/eslint/bin/eslint.js', '--no-error-on-unmatched-pattern', ...affected]
      : null,
    'docs-lint': docs || docsTools || packages.length > 0,
    vitest: tests.length
      ? ['node', 'node_modules/vitest/vitest.mjs', 'run', '--passWithNoTests', ...tests]
      : null,
  };
  const dropped = tasks
    .filter(({ label }) => Object.hasOwn(commands, label) && !commands[label])
    .map(({ label }) => label)
    .sort();
  const plan = tasks
    .filter(({ label }) => !dropped.includes(label))
    .map((task) => ({
      ...task,
      ...(Array.isArray(commands[task.label]) ? { command: commands[task.label] } : {}),
      ...(task.after ? { after: task.after.filter((label) => !dropped.includes(label)) } : {}),
    }));
  return { plan, dropped };
}

function main(args) {
  const opts = options(args);
  const source = readFileSync(opts.check, 'utf8');
  const tasks = JSON.parse(source);
  const diff = changes(opts.base, opts.head);
  const members = workspaces();
  const { affected, docs, docsTools, core } = classify(diff.changed, members);
  const reason = opts.full
    ? 'forced'
    : diff.reason ?? (core ? `core file ${core}` : undefined) ??
      (affected.length > 0 && affected.length >= members.length / 2
        ? `${affected.length} of ${members.length} workspaces affected`
        : undefined);
  const mode = reason ? 'full' : 'partial';
  const { plan, dropped } = reason
    ? { plan: tasks, dropped: [] }
    : narrow(tasks, affected, docs, docsTools);
  const summary = {
    mode,
    reason:
      reason ?? (diff.changed.length ? 'changed workspaces and dependents' : 'no changed files'),
    base: diff.base,
    changed: diff.changed,
    affected,
    dropped,
    boundary: mode === 'full' || affected.some((dir) => dir.startsWith('packages/')),
    raceOnline: mode === 'full' || affected.includes('examples/play'),
  };
  writeFileSync(opts.out, mode === 'full' ? source : `${JSON.stringify(plan, null, 2)}\n`);
  if (opts.summary) writeFileSync(opts.summary, `${JSON.stringify(summary, null, 2)}\n`);
  const affectedText =
    (affected.slice(0, 10).join(', ') || '(none)') +
    (affected.length > 10 ? ` (+${affected.length - 10} more)` : '');
  console.log(
    `${mode}: ${summary.reason}; ${diff.changed.length} changed files; ` +
      `affected: ${affectedText}; dropped: ${dropped.join(', ') || '(none)'}`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
