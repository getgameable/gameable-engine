import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { scaffold } from './scaffold.js';
import { readManifest } from './templates.js';

it('scaffolds the versioned blank manifest as a script-only game', () => {
  const targetDir = mkdtempSync(join(tmpdir(), 'blank-scaffold-'));
  const templateDir = fileURLToPath(new URL('../../../templates/blank', import.meta.url));
  try {
    const manifest = readManifest(templateDir, 'blank');
    expect(manifest.title).toBe('Blank script');
    scaffold({
      targetDir,
      templateDir,
      manifest,
      name: 'my-game',
      title: 'My game',
      versions: { mode: 'semver', version: '0.1.0', gameDir: targetDir },
      aam: false,
    });
    expect(existsSync(join(targetDir, 'src/game.ts'))).toBe(true);
    expect(existsSync(join(targetDir, 'settings.json'))).toBe(true);
    expect(existsSync(join(targetDir, 'index.html'))).toBe(false);
    expect(existsSync(join(targetDir, 'src/main.ts'))).toBe(false);
    const pkg = JSON.parse(readFileSync(join(targetDir, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
      scripts: Record<string, string>;
    };
    expect(pkg.dependencies.gameable).toBe('0.1.0');
    expect(pkg.scripts.build).toContain('gameable bundle');
  } finally {
    rmSync(targetDir, { recursive: true, force: true });
  }
});
