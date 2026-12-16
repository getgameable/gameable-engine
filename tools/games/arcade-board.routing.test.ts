import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { scoreTemplates, validateTemplateManifest } from 'gameable/bundle';
import manifest from '../../templates/arcade-board/template.json';

const root = resolve(import.meta.dirname, '../..');
const own = validateTemplateManifest(manifest);
// Load installed routing candidates, including race-modular and new families.
// templates/race is a frozen reference, not an installed routing candidate.
const others = ['templates', 'examples']
  .flatMap((directory) =>
    readdirSync(resolve(root, directory))
      .filter((name) => !(directory === 'templates' && (name === own.id || name === 'race')))
      .map((name) => resolve(root, directory, name, 'template.json')),
  )
  .filter(existsSync)
  .map((path) => JSON.parse(readFileSync(path, 'utf8')) as unknown)
  .filter((value) => (value as { schemaVersion?: number }).schemaVersion === 1)
  .map((value) => validateTemplateManifest(value));
const catalog = JSON.parse(readFileSync(resolve(root, 'games/catalog.json'), 'utf8')) as {
  games: {
    id: string;
    template: string;
    routing: { genres: string[]; keywords: string[] };
  }[];
};

it('validates and ranks first for at least 70% of arcade-board briefs without camera or seats', () => {
  const family = catalog.games.filter((card) => card.template === own.id);
  expect(family.length).toBeGreaterThan(0);
  const wins = family.filter(
    (card) => scoreTemplates([own, ...others], card.routing)[0].template.id === own.id,
  );
  expect(wins.length / family.length).toBeGreaterThanOrEqual(0.7);
});

it.each([
  'rivals',
  'box-pvp-hive',
  'the-pit-free-for-all',
  'bed-wars-goodgamers',
  'crazy-red-vs-blue',
  'dota-2',
  'pubg-battlegrounds',
  'marvel-rivals',
  'helldivers-2',
  'chained-together',
])('keeps %s with another template without camera or seats', (id) => {
  const card = catalog.games.find((candidate) => candidate.id === id);
  expect(card, id).toBeDefined();
  if (!card) throw new Error(`Missing catalog card: ${id}`);
  const baseline = scoreTemplates(others, card.routing)[0];
  const ranked = scoreTemplates([own, ...others], card.routing);
  const match = ranked.find((candidate) => candidate.template.id === own.id);
  expect(ranked[0].template.id).toBe(baseline.template.id);
  if (['bed-wars-goodgamers', 'marvel-rivals', 'helldivers-2'].includes(id)) {
    // No genre or keyword overlap: the 0–0 tie stays with action by ascending id.
    expect(baseline.template.id).toBe('action');
    expect(baseline.score).toBe(0);
    expect(match?.score).toBe(0);
  } else {
    expect(match?.score).toBeLessThan(baseline.score);
  }
});

it.each([
  { genres: ['racing'], keywords: ['wheeled circuit race'] },
  { genres: ['combat'], keywords: ['hero', 'boss', 'fight'] },
])('keeps third-person $genres briefs with their existing templates', (request) => {
  expect(
    scoreTemplates([own, ...others], { ...request, camera: 'third-person' })[0].template.id,
  ).not.toBe(own.id);
});
