#!/usr/bin/env node
// Emit fresh declarations with the repository compiler, then let API Extractor
// normalize the reachable public contract. No dist files or build are required.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Extractor, ExtractorConfig } from '@microsoft/api-extractor';
import { createTwoFilesPatch } from 'diff';
import ts from 'typescript';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const slash = (path) => path.replaceAll('\\', '/');

function diagnostics(errors) {
  if (errors.length) {
    throw new Error(
      ts.formatDiagnosticsWithColorAndContext(errors, {
        getCanonicalFileName: (path) => path,
        getCurrentDirectory: () => process.cwd(),
        getNewLine: () => '\n',
      }),
    );
  }
}

// API Extractor's excerpts flatten some `export type` aliases into value-looking
// declarations. Keep the entrypoint's type/value bindings as a separate contract.
function bindings(source, checker) {
  const module = checker.getSymbolAtLocation(source);
  const exported = checker.getExportsOfModule(module);
  const typeOnly = new Set();
  const explicit = new Set();
  for (const statement of source.statements) {
    if (!ts.isExportDeclaration(statement) || !statement.exportClause) continue;
    if (ts.isNamedExports(statement.exportClause)) {
      for (const specifier of statement.exportClause.elements) {
        explicit.add(specifier.name.text);
        if (ts.isTypeOnlyExportDeclaration(specifier)) typeOnly.add(specifier.name.text);
      }
    } else {
      explicit.add(statement.exportClause.name.text);
      if (statement.isTypeOnly) typeOnly.add(statement.exportClause.name.text);
    }
  }
  for (const statement of source.statements) {
    if (!ts.isExportDeclaration(statement) || statement.exportClause || !statement.isTypeOnly)
      continue;
    const target = checker.getSymbolAtLocation(statement.moduleSpecifier);
    if (!target) throw new Error('Unresolved type-only star export');
    for (const symbol of checker.getExportsOfModule(target)) {
      if (!explicit.has(symbol.name)) typeOnly.add(symbol.name);
    }
  }
  return exported
    .sort((a, b) => compare(a.name, b.name))
    .map((symbol) => {
      const target =
        symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
      const restricted =
        typeOnly.has(symbol.name) ||
        symbol.declarations?.some((node) => ts.isTypeOnlyExportDeclaration(node));
      return `- \`${symbol.name}\`: ${restricted || !(target.flags & ts.SymbolFlags.Value) ? 'type' : 'value'}`;
    });
}

function generate(packageDir, temporary) {
  const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
  const entries = [];
  const resources = [];
  for (const [subpath, target] of Object.entries(manifest.exports).sort(([a], [b]) =>
    compare(a, b),
  )) {
    if (target && typeof target === 'object' && typeof target['gameable-source'] === 'string') {
      const source = resolve(packageDir, target['gameable-source']);
      if (subpath.includes('*') || !/\.tsx?$/.test(source)) {
        throw new Error(`Unsupported TypeScript export: ${subpath}`);
      }
      entries.push({ subpath, source });
    } else if (typeof target === 'string' && /\.(json|wit)$/.test(target)) {
      resources.push(`- \`${subpath}\` → \`${target}\` (resource; no TypeScript API)`);
    } else {
      // Never silently lose a newly added conditional/public code entrypoint.
      throw new Error(`Export ${subpath} needs an explicit gameable-source TypeScript target`);
    }
  }
  if (!entries.some(({ subpath }) => subpath === '.')) throw new Error('Missing root SDK export');
  const configFile = join(packageDir, 'tsconfig.json');
  const config = ts.readConfigFile(configFile, ts.sys.readFile);
  diagnostics(config.error ? [config.error] : []);
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, packageDir);
  diagnostics(parsed.errors);
  const declarationDir = join(temporary, 'declarations');
  const rootDir = parsed.options.rootDir ?? join(packageDir, 'src');
  const options = {
    ...parsed.options,
    composite: false,
    incremental: false,
    noEmit: false,
    noEmitOnError: true,
    declaration: true,
    emitDeclarationOnly: true,
    declarationMap: false,
    sourceMap: false,
    declarationDir,
    outDir: declarationDir,
    rootDir,
    tsBuildInfoFile: undefined,
  };
  const ambient = parsed.fileNames.filter((file) => file.endsWith('.d.ts'));
  const program = ts.createProgram([...entries.map(({ source }) => source), ...ambient], options);
  diagnostics(ts.getPreEmitDiagnostics(program));
  const result = program.emit();
  diagnostics(result.diagnostics);
  if (result.emitSkipped) throw new Error('SDK declaration emit was skipped');
  // tsc does not copy input .d.ts files (notably the component import declarations).
  for (const file of ambient) {
    const local = relative(rootDir, file);
    if (local.startsWith('..') || isAbsolute(local)) continue;
    const output = join(declarationDir, local);
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, readFileSync(file));
  }
  const declarations = entries.map(({ source }) => {
    const local = relative(rootDir, source);
    if (local.startsWith('..') || isAbsolute(local))
      throw new Error(`Export outside rootDir: ${source}`);
    return join(declarationDir, local.replace(/\.tsx?$/, '.d.ts'));
  });
  const reportDir = join(temporary, 'reports');
  mkdirSync(reportDir);
  const parts = [
    `# ${manifest.name} public API`,
    '',
    'Generated by `node tools/api/sdk-report.mjs`. Do not edit by hand.',
    'Entrypoints and declarations are sorted by API Extractor; implementations and doc prose are omitted.',
    '',
    '## Resource exports',
    '',
    ...resources,
    '',
  ];
  for (const [index, { subpath }] of entries.entries()) {
    const reportName = `entry-${index}.api.md`;
    const extractorConfig = ExtractorConfig.prepare({
      configObject: {
        projectFolder: packageDir,
        mainEntryPointFilePath: declarations[index],
        // Include re-exported bitecs signatures, rather than only their import names.
        bundledPackages: ['bitecs'],
        compiler: {
          overrideTsconfig: {
            extends: configFile,
            compilerOptions: { composite: false, rootDir: declarationDir, noEmit: true },
            files: [...declarations, ...ambient],
            include: [],
            exclude: [],
          },
        },
        apiReport: {
          enabled: true,
          reportFileName: reportName,
          reportFolder: reportDir,
          reportTempFolder: reportDir,
        },
        docModel: { enabled: false },
        dtsRollup: { enabled: false },
        tsdocMetadata: { enabled: false },
        messages: {
          compilerMessageReporting: { default: { logLevel: 'error' } },
          extractorMessageReporting: { default: { logLevel: 'none' } },
          tsdocMessageReporting: { default: { logLevel: 'none' } },
        },
      },
      configObjectFullPath: undefined,
      packageJsonFullPath: join(packageDir, 'package.json'),
    });
    const errors = [];
    const extraction = Extractor.invoke(extractorConfig, {
      localBuild: true,
      // API Extractor's analyzer uses its bundled compiler; this selects our libs.
      typescriptCompilerFolder: dirname(ts.sys.getExecutingFilePath()).replace(/[/\\]lib$/, ''),
      messageCallback: (message) => {
        if (message.logLevel === 'error') errors.push(message.text);
        message.handled = true;
      },
    });
    if (!extraction.succeeded || errors.length) {
      throw new Error(`API extraction failed for ${subpath}:\n${errors.join('\n')}`);
    }
    const report = readFileSync(join(reportDir, reportName), 'utf8').replaceAll('\r\n', '\n');
    const excerpt = report
      .slice(report.indexOf('```ts'))
      .trimEnd()
      .replace(/^[ \t]*\/\/ \(undocumented\)\n/gm, '')
      .replace(/^([ \t]*\/\/[^\n]*) \(undocumented\)$/gm, '$1');
    if (!excerpt.startsWith('```ts')) throw new Error(`No API excerpt for ${subpath}`);
    parts.push(
      `## \`${subpath}\``,
      '',
      'Export bindings:',
      '',
      ...bindings(program.getSourceFile(entries[index].source), program.getTypeChecker()),
      '',
      excerpt,
      '',
    );
  }
  return `${parts.join('\n').trimEnd()}\n`;
}

function main() {
  const args = process.argv.slice(2);
  let check = false;
  let packageDir = join(repository, 'packages/sdk');
  for (let index = 0; index < args.length; index++) {
    if (args[index] === '--check') check = true;
    else if (args[index] === '--package-dir' && args[index + 1])
      packageDir = resolve(args[++index]);
    else
      throw new Error(
        `Unknown argument: ${args[index]}. Usage: sdk-report.mjs [--check] [--package-dir PATH]`,
      );
  }
  const reportFile = join(packageDir, 'api/sdk.api.md');
  // Stay under the package so emitted declarations can resolve node_modules.
  const temporary = mkdtempSync(join(packageDir, '.sdk-api-'));
  try {
    const current = generate(packageDir, temporary);
    if (check) {
      let committed;
      try {
        committed = readFileSync(reportFile, 'utf8').replaceAll('\r\n', '\n');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        committed = '';
      }
      if (current !== committed) {
        const label = slash(relative(repository, reportFile));
        console.error(
          createTwoFilesPatch(label, label, committed, current, '(committed)', '(current)', {
            context: 3,
          }),
        );
        console.error(
          '\nSDK API report is stale. Review the diff, then run: node tools/api/sdk-report.mjs',
        );
        process.exitCode = 1;
      } else console.log('SDK API report is current.');
    } else {
      mkdirSync(dirname(reportFile), { recursive: true });
      writeFileSync(reportFile, current);
      console.log(`Wrote ${slash(relative(repository, reportFile))}`);
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
