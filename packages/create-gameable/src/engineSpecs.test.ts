/**
 * Every template in the repository names its engine packages by a workspace spec.
 *
 * `engineDependency` turns a workspace spec ('*', '0.0.0', 'workspace:*') into the archive the
 * build packed for this engine, but keeps any other version as written. A template that pins
 * `gameable` to '0.1.0' then asks for `packs/gameable-0.1.0.tgz`, which no build makes: the
 * sandbox's engine build has failed platformer, top-down-click and vr exactly so
 * ("its npm install failed: no node_modules").
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const templatesDir = join(dirname(fileURLToPath(import.meta.url)), '../../../templates');
const workspaceSpecs = new Set(['0.0.0', '*', 'workspace:*', 'workspace:^', 'workspace:~']);

/**
 * The engine dependencies a template's package.json pins to something other than a workspace spec.
 *
 * @param name The template folder.
 * @returns `name@spec` for each offending dependency.
 */
function pinned(name: string): string[] {
  const file = join(templatesDir, name, 'package.json');
  if (!existsSync(file)) return [];
  const manifest = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  const out: string[] = [];
  for (const field of ['dependencies', 'devDependencies']) {
    const deps = (manifest[field] ?? {}) as Record<string, string>;
    for (const [dep, spec] of Object.entries(deps)) {
      const engine = dep === 'gameable' || dep.startsWith('@gameable/');
      if (engine && !workspaceSpecs.has(spec)) out.push(`${dep}@${spec}`);
    }
  }
  return out;
}

describe('template engine dependencies', () => {
  it('every template names gameable and @gameable/* by a workspace spec, never a release version', () => {
    const templates = readdirSync(templatesDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    expect(templates.length).toBeGreaterThan(10);
    expect(templates).toContain('empty');
    const offenders = templates.flatMap((name) => pinned(name).map((dep) => `${name}: ${dep}`));
    expect(offenders).toEqual([]);
  });
});
