import assert from 'node:assert/strict';
import { test } from 'vitest';

import { rootPathProblems } from './root-paths.mjs';

for (const [label, code, value] of [
  ['world', "world.load('/worlds/attic/')", '/worlds/attic/'],
  ['asset', 'loadSplat("/assets/arena.spz")', '/assets/arena.spz'],
  ['baseUrl', '"baseUrl": "/assets/"', '/assets/'],
  ['template literal', 'fetch(`/data/body.json`)', '/data/body.json'],
]) {
  test(`flags a fenced ${label} example with its source line`, () => {
    assert.deepEqual(rootPathProblems('guide.md', `# Guide\n\n\`\`\`ts\n${code}\n\`\`\``), [
      `guide.md:4: a game file address starting with '/' (${value}): write it relative (${value.slice(1)})`,
    ]);
  });
}

test('flags quoted addresses inside inline code', () => {
  assert.equal(rootPathProblems('guide.md', "Try `loadSplat('/assets/arena.spz')`.").length, 1);
});

test('allows SITE_ROOTS service prefixes', () => {
  for (const prefix of ['services', 'companion', 'api', 'local']) {
    assert.deepEqual(rootPathProblems('guide.md', `\`fetch('/${prefix}/assets/arena.spz')\``), []);
  }
});

test('allows relative addresses and a protocol-relative URL', () => {
  assert.deepEqual(
    rootPathProblems(
      'guide.md',
      '\n```ts\nfetch("worlds/attic/world.json");\nfetch("//assets/example.spz");\n```',
    ),
    [],
  );
});

test('allows an opt-out only on the preceding line', () => {
  const address = "`world.load('/worlds/attic/')`";
  const comment = '<!-- docs-lint: allow-root-path -->';
  assert.deepEqual(rootPathProblems('guide.md', `${comment}\n${address}`), []);
  assert.deepEqual(rootPathProblems('guide.md', `At the game root: ${comment}\n${address}`), []);
  assert.equal(rootPathProblems('guide.md', `${comment}\n\n${address}`).length, 1);
  assert.deepEqual(rootPathProblems('guide.md', `\`\`\`ts\n${comment}\n${address}\n\`\`\``), []);
});

test('ignores prose, navigation links and similarly named folders', () => {
  assert.deepEqual(
    rootPathProblems(
      'guide.md',
      '"/assets/prose.spz" [worlds](/worlds/)\n`fetch("/assets-other/file")`',
    ),
    [],
  );
});

test('checks indented tilde fences in list items', () => {
  assert.equal(
    rootPathProblems('guide.md', '   ~~~json\n   { "baseUrl": "/assets/" }\n   ~~~').length,
    1,
  );
});
