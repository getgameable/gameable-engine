import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { scoreTemplates, validateTemplateManifest } from 'gameable/bundle';
import catalog from '../../games/catalog.json';

// Discover installed manifests so additions participate in routing regressions.
// The frozen race reference has no versioned routing contract.
const candidates = ['templates', 'examples'].flatMap((folder) => {
  const root = new URL(`../../${folder}/`, import.meta.url);
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    if (!entry.isDirectory()) return [];
    const directory = new URL(`${entry.name}/`, root);
    if (!readdirSync(directory).includes('template.json')) return [];
    const data: unknown = JSON.parse(readFileSync(new URL('template.json', directory), 'utf8'));
    if (!data || typeof data !== 'object' || !('schemaVersion' in data)) return [];
    return [validateTemplateManifest(data)];
  });
});

it('ranks first for at least 70% of party-family briefs without camera or seats', () => {
  const family = catalog.games.filter((card) => card.template === 'party-arena');
  const wins = family.filter(
    (card) => scoreTemplates(candidates, card.routing)[0]?.template.id === 'party-arena',
  );
  expect(family.length).toBeGreaterThan(0);
  expect(
    wins.length / family.length,
    wins.map((card) => card.id).join(', '),
  ).toBeGreaterThanOrEqual(0.7);
});

it.each(['tower-of-hell', 'tilted-zone-wars-am', 'fall-guys', 'peak', 'human-fall-flat'])(
  'scores strictly below the existing winner for %s without camera or seats',
  (id) => {
    const card = catalog.games.find((entry) => entry.id === id)!;
    const incumbent = scoreTemplates(
      candidates.filter((candidate) => candidate.id !== 'party-arena'),
      card.routing,
    )[0];
    const ranked = scoreTemplates(candidates, card.routing);
    const party = ranked.find((match) => match.template.id === 'party-arena')!;
    expect(party.score).toBeLessThan(incumbent.score);
    expect(ranked[0]?.template.id).toBe(incumbent.template.id);
    expect(ranked[0]?.template.id).not.toBe('party-arena');
  },
);

it('keeps focused exploration and shooter briefs with their own templates', () => {
  expect(
    scoreTemplates(candidates, {
      genres: ['adventure', 'exploration'],
      camera: 'third-person',
      keywords: ['dialogue', 'chest', 'key', 'door'],
    })[0]?.template.id,
  ).toBe('third-person');
  expect(
    scoreTemplates(candidates, {
      genres: ['shooter'],
      camera: 'first-person',
      keywords: ['rifle', 'ammo'],
    })[0]?.template.id,
  ).toBe('fps');
});
