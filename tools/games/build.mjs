#!/usr/bin/env node
/** Render the researched cards and the small runtime routing index. */
import { readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const catalog = JSON.parse(readFileSync(resolve(root, 'games/catalog.json'), 'utf8'));
const banner = 'Generated from games/catalog.json by tools/games/build.mjs.';
const check = process.argv.includes('--check');

// Custom features and optional presentation metadata must have the documented shape.
for (const game of catalog.games) {
  const invalid = (field, expected) => {
    throw new Error(`Game ${game.id}: ${field} must be ${expected}`);
  };
  const stringList = (value, field) => {
    if (!Array.isArray(value) || !value.every((item) => typeof item === 'string'))
      invalid(field, 'an array of strings');
  };
  // Custom features describe behavior and its Gameable capability only.
  for (const [index, feature] of game.build_with.custom.entries()) {
    const field = `build_with.custom[${index}]`;
    if (feature === null || typeof feature !== 'object' || Array.isArray(feature))
      invalid(field, 'an object');
    for (const key of ['what', 'capability'])
      if (typeof feature[key] !== 'string') invalid(`${field}.${key}`, 'a string');
    for (const key of Object.keys(feature))
      if (!['what', 'capability'].includes(key))
        invalid(`${field}.${key}`, 'absent (only what and capability are supported)');
  }
  if (Object.hasOwn(game, 'ui_style')) {
    const style = game.ui_style;
    if (style === null || typeof style !== 'object' || Array.isArray(style))
      invalid('ui_style', 'an object');
    for (const field of ['layout', 'typography', 'notes'])
      if (typeof style[field] !== 'string') invalid(`ui_style.${field}`, 'a string');
    for (const field of ['palette', 'screens']) stringList(style[field], `ui_style.${field}`);
  }
  for (const field of ['juice', 'ui_sources'])
    if (Object.hasOwn(game, field)) stringList(game[field], field);
}

function write(path, content) {
  const target = resolve(root, path);
  if (check) {
    let actual;
    try {
      actual = readFileSync(target, 'utf8');
    } catch {
      // A missing output is stale too.
    }
    if (actual !== content) {
      console.error(`Generated file differs: ${path}`);
      process.exitCode = 1;
    }
  } else writeFileSync(target, content);
}

// Recursive rendering retains every field, including future research additions.
function fields(value, depth = 2) {
  if (Array.isArray(value)) {
    return value.flatMap((item) =>
      typeof item === 'object' && item !== null
        ? [
            '- ' +
              Object.entries(item)
                .map(([key, v]) => `**${key}:** ${String(v)}`)
                .join('; '),
          ]
        : [`- ${String(item)}`],
    );
  }
  return Object.entries(value).flatMap(([key, item]) => {
    const label = key.replaceAll('_', ' ');
    if (item && typeof item === 'object') {
      return [`${'#'.repeat(Math.min(depth, 6))} ${label}`, '', ...fields(item, depth + 1), ''];
    }
    return [`**${label}:** ${String(item)}`, ''];
  });
}

function card(game) {
  const lines = [`# ${game.name}`, '', banner, ''];
  const order = [
    'pitch',
    'core_loop',
    'template',
    'template_status',
    'template_family',
    'template_fit_notes',
    'rules',
    'players',
    'camera',
    'controls',
    'movement',
    'ai',
    'world',
    'ui_hud',
    'ui_style',
    'juice',
    'look_feel',
    'session_length',
    'build_with',
    'multiplayer_needs',
    'ip_note',
    'gsplat_fit',
    'engine_needs',
    'capabilities_missing',
    'id',
    'aliases',
    'category',
    'platform',
    'popularity',
  ];
  // Retain future research fields too, with routing always last.
  const keys = [
    ...order,
    ...Object.keys(game).filter(
      (key) => !order.includes(key) && !['name', 'routing', 'ui_sources'].includes(key),
    ),
    'routing',
  ];
  for (const key of keys) {
    if (!Object.hasOwn(game, key)) continue;
    const value = game[key];
    if (key === 'ui_style') {
      lines.push(
        '## ui style',
        '',
        `**layout:** ${value.layout}`,
        '',
        `**typography:** ${value.typography}`,
        '',
        '**palette:**',
        '',
        ...fields(value.palette),
        '',
        '**screens:**',
        '',
        ...fields(value.screens),
        '',
        `**notes:** ${value.notes}`,
        '',
      );
      if (game.ui_sources) lines.push(`ui sources: ${game.ui_sources.join(', ')}`, '');
    } else if (key === 'build_with') {
      lines.push('## Build with', '');
      for (const kind of ['framework', 'actors', 'components', 'modules', 'custom']) {
        if (kind === 'modules' && !value.modules?.length) continue;
        lines.push(`### ${kind}`, '', ...fields(value[kind] ?? []), '');
      }
      lines.push(
        ...fields(
          Object.fromEntries(
            Object.entries(value).filter(
              ([k]) => !['framework', 'actors', 'components', 'modules', 'custom'].includes(k),
            ),
          ),
        ),
        '',
      );
    } else lines.push(...fields({ [key]: value }), '');
    if (key === 'template_status') {
      const base = catalog.templates[game.template]?.base;
      const supported = ['exists', 'port', 'planned'].includes(value) && base !== undefined;
      let instruction = !supported
        ? 'No template supports this; build from the closest card and file a miss report.'
        : value === 'exists'
          ? `Start from the ${base} template; the card's rules and HUD are the spec.`
          : `Start from the ${base} template and build the card's rules, controls, HUD and look with the pieces in its build_with.`;
      if (game.ui_style) instruction += " Style the UI after the card's ui style section.";
      if (game.juice) instruction += ' Add the feedback from its juice section.';
      lines.push(
        `**Base template:** ${base ?? 'none'}`,
        '',
        `**Start instruction:** ${instruction}`,
        '',
      );
    }
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

const expectedCards = new Set(catalog.games.map((game) => `${game.id}.md`));
for (const file of readdirSync(resolve(root, 'games'))) {
  if (!file.endsWith('.md') || file === 'INDEX.md' || expectedCards.has(file)) continue;
  const path = resolve(root, 'games', file);
  if (!readFileSync(path, 'utf8').split('\n', 3).includes(banner)) continue;
  if (check) {
    console.error(`Obsolete generated file: games/${file}`);
    process.exitCode = 1;
  } else unlinkSync(path);
}
for (const game of catalog.games) write(`games/${game.id}.md`, card(game));
const lines = [
  banner,
  '',
  '# Game lookup',
  '',
  ...catalog.lookup.map((s) => `- ${s}`),
  '',
  '## Templates',
  '',
  '| id | status | base | camera |',
  '|---|---|---|---|',
];
for (const [id, t] of Object.entries(catalog.templates))
  lines.push(`| ${id} | ${t.status} | ${t.base} | ${t.camera} |`);
lines.push('', '## Cards', '');
for (const g of catalog.games)
  lines.push(
    `- [${g.id}](${g.id}.md) — ${g.name}; ${g.template}/${g.template_status} → ${catalog.templates[g.template]?.base ?? 'none'}; ${g.aliases.slice(0, 4).join(', ')}`,
  );
write('games/INDEX.md', lines.join('\n') + '\n');
const keys = [
  'id',
  'name',
  'aliases',
  'category',
  'routing',
  'camera',
  'players',
  'movement',
  'template',
  'template_status',
  'ui_style',
  'juice',
  'ui_sources',
];
write(
  'packages/bundle/src/games-index.json',
  JSON.stringify({
    games: catalog.games.map((g) => Object.fromEntries(keys.map((k) => [k, g[k]]))),
    templates: Object.fromEntries(
      Object.entries(catalog.templates).map(([id, t]) => [
        id,
        { status: t.status, base: t.base, camera: t.camera },
      ]),
    ),
    ambiguous_aliases: catalog.ambiguous_aliases,
  }) + '\n',
);
