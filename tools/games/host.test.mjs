import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// Match the other template convention tests: npm test and node --test both work.
const { it } = await import(process.env.VITEST ? 'vitest' : 'node:test');
const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (path) => readFileSync(`${root}${path}`, 'utf8');
const baseline = JSON.parse(read('tools/games/host-baseline.json'));
const templates = readdirSync(`${root}templates`, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

function validate(manifest) {
  assert.ok(manifest && typeof manifest === 'object' && !Array.isArray(manifest));
  assert.deepEqual(Object.keys(manifest).sort(), ['owned', 'retired']);
  const all = new Set();
  for (const key of ['owned', 'retired']) {
    assert.ok(Array.isArray(manifest[key]), `${key} must be an array`);
    for (const path of manifest[key]) {
      assert.equal(typeof path, 'string');
      assert.ok(path.startsWith('src/') && path !== 'src/', path);
      assert.equal(posix.normalize(path), path, path);
      assert.ok(!path.includes('\\') && !path.endsWith('/'), path);
      assert.ok(!all.has(path), `duplicate or overlapping path: ${path}`);
      all.add(path);
      if (key === 'owned') {
        assert.ok(
          !/^src\/(?:game\.ts$|systems\/|actors\/|prefabs(?:[/.])|levels(?:[/.]))/.test(path),
          path,
        );
        assert.ok(!/(?:^|\/)(?:assets|level)\.json$/.test(path), path);
      }
    }
  }
}

function imports(source) {
  const result = [];
  const ast = ts.createSourceFile('host.ts', source, ts.ScriptTarget.Latest, true);
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) result.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      assert.ok(
        node.arguments.length === 1 && ts.isStringLiteralLike(node.arguments[0]),
        'host dynamic imports must have a literal path',
      );
      result.push(node.arguments[0].text);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      result.push(node.argument.literal.text);
    } else if (ts.isImportEqualsDeclaration(node)) {
      assert.fail('host modules must use ESM imports');
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return result;
}

// Frozen game-owned dependencies were selected from git ls-tree -r --name-only
// 00809a62 templates, after reviewing 00809a62..d310a91d. They include authored
// presentation/configuration as well as guest code. A new local dependency must
// be owned; silently treating every current non-owned file as gameplay would let
// a newly extracted host helper escape the atomic replacement group. This checks
// path availability, not API compatibility; typecheck/build cover that separately.
// Keep this snapshot fixed: it must never be rebuilt from the current template.
for (const template of templates) {
  it(`${template}: declares a complete, safe host replacement group`, () => {
    const prefix = `templates/${template}/`;
    const manifest = JSON.parse(read(`${prefix}host.json`));
    validate(manifest);
    const owned = new Set(manifest.owned);
    for (const path of owned) assert.ok(statSync(`${root}${prefix}${path}`).isFile(), path);
    for (const path of manifest.retired) assert.ok(!existsSync(`${root}${prefix}${path}`), path);
    if (existsSync(`${root}${prefix}src/main.ts`)) {
      assert.ok(owned.has('src/main.ts'), 'main.ts must upgrade with its instance');
      if (existsSync(`${root}${prefix}src/instance.ts`)) assert.ok(owned.has('src/instance.ts'));
    } else {
      assert.deepEqual(manifest, { owned: [], retired: [] }, 'shared-player template has no host');
    }
    for (const path of owned) {
      if (!path.endsWith('.ts')) continue;
      for (const specifier of imports(read(`${prefix}${path}`))) {
        if (!specifier.startsWith('.')) continue; // Package exports belong to the engine build.
        const target = posix.normalize(posix.join(posix.dirname(path), specifier));
        const resolved = [target, `${target}.ts`, `${target}/index.ts`].find(
          (candidate) =>
            existsSync(`${root}${prefix}${candidate}`) &&
            statSync(`${root}${prefix}${candidate}`).isFile(),
        );
        assert.ok(resolved, `${path}: missing ${specifier}`);
        assert.ok(
          owned.has(resolved) || baseline.gameFiles[template]?.includes(resolved),
          `${path} -> ${resolved}: neither owned nor a pre-stage-B game file`,
        );
      }
    }
  });
}

it('rejects malformed, escaping, duplicate and gameplay ownership paths', () => {
  for (const manifest of [
    null,
    [],
    {},
    { owned: [], retired: [], extra: true },
    { owned: 'src/main.ts', retired: [] },
    ...[
      '../game.ts',
      'src/../game.ts',
      'src/',
      'src/a\\b.ts',
      'src/game.ts',
      'src/systems/walk.ts',
      'src/actors/Hero.ts',
      'src/level.json',
      'src/assets.json',
      'src/prefabs.ts',
      'src/levels/main.ts',
    ].map((path) => ({ owned: [path], retired: [] })),
    { owned: ['src/main.ts', 'src/main.ts'], retired: [] },
    { owned: ['src/main.ts'], retired: ['src/main.ts'] },
  ])
    assert.throws(() => validate(manifest));
});

it('finds static, side-effect, re-export, type and dynamic imports without matching comments', () => {
  assert.deepEqual(
    imports(`
    // import './fake';
    import './style.css';
    import type { Game } from './types';
    export { x } from './shared';
    type T = import('./typed').T;
    const game = () => import('./game');
  `),
    ['./style.css', './types', './shared', './typed', './game'],
  );
  assert.throws(() => imports('import(path)'));
});
