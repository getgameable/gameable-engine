import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

// Keep the repository's Vitest suite and the standalone node --test command usable.
const { it } = await import(process.env.VITEST ? 'vitest' : 'node:test');

const root = fileURLToPath(new URL('../../', import.meta.url));

it('keeps generated cards and routing indexes current', () => {
  assert.doesNotThrow(() =>
    execFileSync(process.execPath, ['tools/games/build.mjs', '--check'], { cwd: root }),
  );
});

it('ships one readable markdown card per catalog entry and a small index', () => {
  const catalog = JSON.parse(
    readFileSync(new URL('../../games/catalog.json', import.meta.url), 'utf8'),
  );
  const files = readdirSync(new URL('../../games/', import.meta.url));
  assert.equal(
    files.filter((f) => f.endsWith('.md') && !['INDEX.md', 'README.md'].includes(f)).length,
    catalog.games.length,
  );
  for (const game of catalog.games) {
    assert.ok(files.includes(`${game.id}.md`));
    const card = readFileSync(join(root, 'games', `${game.id}.md`), 'utf8');
    const buildWith = card.indexOf('## Build with');
    assert.ok(buildWith >= 0, game.id);
    assert.ok(buildWith < 9000, game.id);
  }
  assert.ok(statSync(new URL('../../games/INDEX.md', import.meta.url)).size < 14 * 1024);
});

it('check mode reports changed, missing and obsolete generated files', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'game-cards-'));
  try {
    for (const dir of ['games', 'tools/games', 'packages/bundle/src'])
      mkdirSync(join(fixture, dir), { recursive: true });
    for (const file of ['games/catalog.json', 'tools/games/build.mjs'])
      copyFileSync(join(root, file), join(fixture, file));
    execFileSync(process.execPath, ['tools/games/build.mjs'], { cwd: fixture });
    writeFileSync(join(fixture, 'games/pac-man.md'), 'stale');
    rmSync(join(fixture, 'games/ms-pac-man.md'));
    writeFileSync(
      join(fixture, 'games/old-card.md'),
      'Generated from games/catalog.json by tools/games/build.mjs.\n',
    );
    writeFileSync(
      join(fixture, 'games/obsolete-card.md'),
      '# Obsolete\n\nGenerated from games/catalog.json by tools/games/build.mjs.\n',
    );
    const check = spawnSync(process.execPath, ['tools/games/build.mjs', '--check'], {
      cwd: fixture,
      encoding: 'utf8',
    });
    assert.equal(check.status, 1);
    for (const file of ['pac-man.md', 'ms-pac-man.md', 'old-card.md', 'obsolete-card.md'])
      assert.ok(check.stderr.includes(`games/${file}`));
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

// Copy only the build inputs; research additions stay entirely in a temporary fixture.
function withCatalogFixture(run) {
  const fixture = mkdtempSync(join(tmpdir(), 'game-presentation-'));
  try {
    for (const dir of ['games', 'tools/games', 'packages/bundle/src'])
      mkdirSync(join(fixture, dir), { recursive: true });
    copyFileSync(join(root, 'tools/games/build.mjs'), join(fixture, 'tools/games/build.mjs'));
    const catalog = JSON.parse(readFileSync(join(root, 'games/catalog.json'), 'utf8'));
    const real = catalog.games.find((game) => game.id === 'pac-man');
    // The fixture starts from the card without presentation data; tests add it back.
    const bare = Object.fromEntries(
      Object.entries(real).filter(([key]) => !['ui_style', 'juice', 'ui_sources'].includes(key)),
    );
    catalog.games = [bare];
    const build = () => {
      writeFileSync(join(fixture, 'games/catalog.json'), JSON.stringify(catalog));
      return spawnSync(process.execPath, ['tools/games/build.mjs'], {
        cwd: fixture,
        encoding: 'utf8',
      });
    };
    run({ fixture, game: catalog.games[0], real, build });
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
}

const presentation = {
  ui_style: {
    layout: 'Score at top; lives at bottom left.',
    typography: 'Pixel capitals; Google Font: Press Start 2P.',
    palette: ['#101010 background', '#FFFFFF score text'],
    screens: ['title: centered wordmark and start prompt', 'game: full board and small HUD'],
    notes: 'Blink the start prompt; use original characters and branding.',
  },
  juice: ['pickup: brief sparkle + bright chime', 'hit: quick flash + low thud'],
  ui_sources: ['https://example.com/ui', 'https://example.com/screens'],
};

it('renders custom features with only behavior and capability', () => {
  withCatalogFixture(({ fixture, game, build }) => {
    const result = build();
    assert.equal(result.status, 0, result.stderr);
    const card = readFileSync(join(fixture, 'games/pac-man.md'), 'utf8');
    for (const feature of game.build_with.custom) {
      assert.deepEqual(Object.keys(feature).sort(), ['capability', 'what']);
      assert.ok(
        card.includes(`- **what:** ${feature.what}; **capability:** ${feature.capability}\n`),
      );
    }
  });
});

it('rejects invalid custom feature fields', () => {
  withCatalogFixture(({ game, build }) => {
    const original = game.build_with.custom[0];
    for (const [feature, field] of [
      [null, 'build_with.custom[0]'],
      [{ ...original, what: 42 }, 'build_with.custom[0].what'],
      [{ what: original.what }, 'build_with.custom[0].capability'],
      [{ ...original, reference_engine: 'external class' }, 'build_with.custom[0].reference_engine'],
    ]) {
      game.build_with.custom[0] = feature;
      const result = build();
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes(`Game pac-man: ${field} must be`), result.stderr);
    }
  });
});

it('renders presentation sections in order, sources once, and an expanded start instruction', () => {
  withCatalogFixture(({ fixture, game, build }) => {
    Object.assign(game, presentation);
    const result = build();
    assert.equal(result.status, 0, result.stderr);
    const card = readFileSync(join(fixture, 'games/pac-man.md'), 'utf8');
    const sections = card.match(/^## .+$/gm);
    const hud = sections.indexOf('## ui hud');
    assert.deepEqual(sections.slice(hud, hud + 3), ['## ui hud', '## ui style', '## juice']);
    assert.ok(
      card.includes(`## ui style

**layout:** ${presentation.ui_style.layout}

**typography:** ${presentation.ui_style.typography}

**palette:**

- #101010 background
- #FFFFFF score text

**screens:**

- title: centered wordmark and start prompt
- game: full board and small HUD

**notes:** ${presentation.ui_style.notes}

ui sources: https://example.com/ui, https://example.com/screens

## juice

- pickup: brief sparkle + bright chime
- hit: quick flash + low thud`),
    );
    assert.equal(card.match(/ui sources:/g).length, 1);
    assert.ok(card.includes("Style the UI after the card's ui style section."));
    assert.ok(card.includes('Add the feedback from its juice section.'));
    const index = JSON.parse(
      readFileSync(join(fixture, 'packages/bundle/src/games-index.json'), 'utf8'),
    );
    for (const key of Object.keys(presentation))
      assert.deepEqual(index.games[0][key], presentation[key]);
  });
});

it('leaves a card and its start instruction byte-for-byte unchanged without presentation fields', () => {
  withCatalogFixture(({ fixture, build }) => {
    const result = build();
    assert.equal(result.status, 0, result.stderr);
    const bare = readFileSync(join(fixture, 'games/pac-man.md'), 'utf8');
    const committed = readFileSync(join(root, 'games/pac-man.md'), 'utf8');
    // Without the fields: no presentation sections and the plain start instruction.
    assert.ok(!bare.includes('## ui style') && !bare.includes('## juice'));
    assert.ok(!bare.includes("Style the UI after the card's ui style section."));
    // Removing the sections and the instruction suffix from the committed card gives the bare card.
    const stripped = committed
      .replace(/## ui style\n[\s\S]*?(?=\n\*\*look feel)/, '')
      .replace(" Style the UI after the card's ui style section. Add the feedback from its juice section.", '');
    assert.equal(stripped.replace(/\n{3,}/g, '\n\n'), bare.replace(/\n{3,}/g, '\n\n'));
    const index = JSON.parse(
      readFileSync(join(fixture, 'packages/bundle/src/games-index.json'), 'utf8'),
    );
    for (const key of Object.keys(presentation)) assert.ok(!Object.hasOwn(index.games[0], key));
  });
});

it('accepts independently optional presentation fields', () => {
  withCatalogFixture(({ fixture, game, build }) => {
    for (const key of ['ui_style', 'juice', 'ui_sources']) {
      game[key] = presentation[key];
      const result = build();
      assert.equal(result.status, 0, result.stderr);
      const card = readFileSync(join(fixture, 'games/pac-man.md'), 'utf8');
      assert.equal(card.includes('## ui style'), key === 'ui_style');
      assert.equal(card.includes('## juice'), key === 'juice');
      assert.equal(card.includes('Add the feedback from its juice section.'), key === 'juice');
      assert.equal(
        card.includes("Style the UI after the card's ui style section."),
        key === 'ui_style',
      );
      delete game[key];
    }
  });
});

it('rejects invalid presentation shapes with the game id and field name', () => {
  withCatalogFixture(({ game, build }) => {
    const cases = [
      ['ui_style', null, 'ui_style'],
      ['ui_style', [], 'ui_style'],
      ['ui_style', 'dark', 'ui_style'],
      ['ui_style', {}, 'ui_style.layout'],
      ...['layout', 'typography', 'notes'].map((field) => [
        'ui_style',
        { ...presentation.ui_style, [field]: 42 },
        `ui_style.${field}`,
      ]),
      ...['palette', 'screens'].flatMap((field) => [
        ['ui_style', { ...presentation.ui_style, [field]: 'text' }, `ui_style.${field}`],
        ['ui_style', { ...presentation.ui_style, [field]: [42] }, `ui_style.${field}`],
      ]),
      ...['juice', 'ui_sources'].flatMap((field) => [
        [field, 'text', field],
        [field, [42], field],
        [field, null, field],
      ]),
    ];
    for (const [key, value, field] of cases) {
      game[key] = value;
      const result = build();
      assert.equal(result.status, 1, `${key}: ${JSON.stringify(value)}`);
      assert.ok(result.stderr.includes(`Game pac-man: ${field} must be`), result.stderr);
      delete game[key];
    }
  });
});
