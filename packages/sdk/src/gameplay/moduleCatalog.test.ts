import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import ts from 'typescript';
import * as sdk from '../index';
import { describeModule } from './moduleCatalog';

const names = [
  'createCircuitRace',
  'createCheckpointModule',
  'createPlacingModule',
  'createMatchModule',
  'createMatchHudModule',
  'createTimers',
  'createTriggers',
  'createAbilities',
  'createWaves',
];

it('catalogs all nine gameplay factories with descriptions and public imports', () => {
  const { modules } = sdk.moduleCatalog();
  expect(modules.map((entry) => entry.name).sort()).toEqual([...names].sort());
  for (const entry of modules) {
    expect(entry.description.trim().length, entry.name).toBeGreaterThan(0);
    expect(entry).toMatchObject({ kind: 'module', import: 'gameable' });
    expect(entry.aliases.length, entry.name).toBeGreaterThan(0);
    expect(Object.keys(entry.options).length, entry.name).toBeGreaterThan(0);
    expect(sdk[entry.name as keyof typeof sdk], entry.name).toBeTypeOf('function');
  }
});

it('compiles every usage example and resolves its imported identifiers as SDK exports', () => {
  const entries = sdk.moduleCatalog().modules;
  const sources = new Map(
    entries.map((entry) => [
      fileURLToPath(new URL(`./example-${entry.name}.ts`, import.meta.url)),
      entry.example,
    ]),
  );
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    customConditions: ['gameable-source'],
    paths: { gameable: [fileURLToPath(new URL('../index.ts', import.meta.url))] },
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    types: [],
  };
  const host = ts.createCompilerHost(options);
  const readSource = host.getSourceFile.bind(host);
  host.getSourceFile = (file, languageVersion, onError, shouldCreateNewSourceFile) => {
    const source = sources.get(file);
    return source === undefined
      ? readSource(file, languageVersion, onError, shouldCreateNewSourceFile)
      : ts.createSourceFile(file, source, languageVersion, true);
  };
  const program = ts.createProgram([...sources.keys()], options, host);
  const checker = program.getTypeChecker();
  for (const [file, text] of sources) {
    expect(text.split('\n').length, file).toBeGreaterThanOrEqual(3);
    expect(text.split('\n').length, file).toBeLessThanOrEqual(6);
    const source = program.getSourceFile(file)!;
    const imports = source.statements.filter(ts.isImportDeclaration);
    expect(imports.length, file).toBeGreaterThan(0);
    for (const statement of imports) {
      expect((statement.moduleSpecifier as ts.StringLiteral).text).toBe('gameable');
      const exports = checker.getExportsOfModule(
        checker.getSymbolAtLocation(statement.moduleSpecifier)!,
      );
      const bindings = statement.importClause!.namedBindings as ts.NamedImports;
      for (const binding of bindings.elements)
        expect(exports.map((symbol) => symbol.name)).toContain(
          (binding.propertyName ?? binding.name).text,
        );
    }
  }
  expect(
    ts
      .getPreEmitDiagnostics(program)
      .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')),
  ).toEqual([]);
}, 30_000); // Compiles a full TypeScript program; allow time on shared CI workers.

it('returns detached metadata and rejects duplicate factory registrations', () => {
  const first = sdk.moduleCatalog();
  const expected = sdk.moduleCatalog();
  first.modules[0].description = 'changed';
  first.modules[0].options = {};
  first.modules.pop();
  expect(sdk.moduleCatalog()).toEqual(expected);
  expect(() => {
    describeModule(expected.modules[0]);
  }).toThrow('Duplicate module metadata');
});
