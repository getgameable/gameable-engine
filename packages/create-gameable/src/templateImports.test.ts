/** Templates must still resolve their imports after being copied into a standalone game. */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { expect, it } from 'vitest';

const templatesDir = fileURLToPath(new URL('../../../templates', import.meta.url));
const ignored = new Set(['node_modules', 'dist', 'build', '.gameable', '.git']);

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (ignored.has(entry.name)) return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return /\.(?:[cm]?[jt]sx?|html|vue|svelte)$/.test(entry.name) ? [path] : [];
  });
}

function importPaths(source: ts.SourceFile): ts.StringLiteralLike[] {
  const paths: ts.StringLiteralLike[] = [];
  const add = (node: ts.Node | undefined): void => {
    if (node && ts.isStringLiteralLike(node)) paths.push(node);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
      add(node.moduleSpecifier);
    if (ts.isExternalModuleReference(node)) add(node.expression);
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
      add(node.argument.literal);
    if (ts.isCallExpression(node)) {
      const target = node.expression;
      if (
        target.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(target) && target.text === 'require') ||
        (ts.isPropertyAccessExpression(target) &&
          /^(?:mock|doMock|unmock|doUnmock|importActual|importMock|glob)$/.test(target.name.text))
      )
        add(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return paths;
}

function escapingImports(file: string, text: string, templateDir: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  return importPaths(source).flatMap((node) => {
    const specifier = node.text;
    if (!specifier.startsWith('./') && !specifier.startsWith('../')) return [];
    const target = relative(templateDir, resolve(dirname(file), specifier));
    if (target !== '..' && !target.startsWith(`..${sep}`) && !isAbsolute(target)) return [];
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    return [`${relative(templatesDir, file).split(sep).join('/')}:${String(line + 1)}: ${specifier}`];
  });
}

it('keeps every template import inside its own folder or a public package', () => {
  const templates = readdirSync(templatesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !ignored.has(entry.name));
  expect(templates.length).toBeGreaterThan(10);
  const offenders = templates.flatMap((entry) => {
    const templateDir = join(templatesDir, entry.name);
    return files(templateDir).flatMap((file) =>
      escapingImports(file, readFileSync(file, 'utf8'), templateDir),
    );
  });
  expect(offenders.sort(), 'Template imports must survive copying into a game').toEqual([]);
}, 30_000);

it('detects imports, re-exports, type imports, dynamic imports and mock module paths', () => {
  const templateDir = join(templatesDir, 'fixture');
  const file = join(templateDir, 'tests', 'imports.ts');
  const source = [
    "import { value } from '../../../packages/private';",
    "import '../../../packages/side-effect';",
    "export { value } from '../../other-template/src/game';",
    "type Private = import('../../../packages/private').Private;",
    "void import('../../../packages/dynamic');",
    "vi.mock('../../../packages/mock');",
    "vi.doMock('../../../packages/do-mock');",
    "void vi.importActual('../../../packages/actual');",
    "void vi.importMock('../../../packages/import-mock');",
    "const local = require('../../../packages/require');",
    "const modules = import.meta.glob('../../*/template.json');",
    "import '../src/game';",
    "import { startGame } from 'gameable/host';",
    "vi.mock('../src/sfx');",
    "// import '../../../packages/comment';",
  ].join('\n');
  expect(escapingImports(file, source, templateDir)).toHaveLength(11);
});
