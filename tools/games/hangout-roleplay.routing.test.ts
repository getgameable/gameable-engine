/** Validate the public routing contract against each family's structured brief. */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { scoreTemplates, validateTemplateManifest } from 'gameable/bundle';
import catalog from '../../games/catalog.json';
const templates = new URL('../../templates/', import.meta.url);
const choices = readdirSync(templates)
  .map((directory) => new URL(`${directory}/template.json`, templates))
  .filter((path) => existsSync(path))
  .map((path) => JSON.parse(readFileSync(path, 'utf8')) as { schemaVersion?: number })
  // Legacy title-only descriptors are not installed routing manifests.
  .filter((manifest) => manifest.schemaVersion !== undefined)
  .map(validateTemplateManifest);
const family = catalog.games.filter((card) => card.template === 'hangout-roleplay');
describe('hangout routing', () => {
  for (const card of family) {
    it('ranks first for ' + card.id, () => {
      const ranked = scoreTemplates(choices, {
        ...card.routing,
        camera: 'third-person',
        multiplayer: 1,
      });
      expect(ranked[0].template.id).toBe('hangout-roleplay');
      expect(ranked[0].weakMatch).toBe(false);
    });
  }
  it('ranks first for at least 70% of family briefs without camera or seats', () => {
    const wins = family.filter(
      (card) => scoreTemplates(choices, card.routing)[0].template.id === 'hangout-roleplay',
    );
    expect(wins.length / family.length).toBeGreaterThanOrEqual(0.7);
  });
  it('leaves shooter and creature-collector briefs to their own templates', () => {
    expect(
      scoreTemplates(choices, {
        genres: ['shooter'],
        camera: 'first-person',
        keywords: ['rifle', 'arena'],
      })[0].template.id,
    ).toBe('fps');
    const others = choices.filter((template) => template.id !== 'hangout-roleplay');
    for (const id of ['marvel-rivals', 'creature-collector']) {
      const card = catalog.games.find((card) => card.id === id)!;
      const ranked = scoreTemplates(choices, card.routing);
      const baseline = scoreTemplates(others, card.routing)[0];
      const hangout = ranked.find((match) => match.template.id === 'hangout-roleplay')!;
      expect(ranked[0].template.id).toBe(baseline.template.id);
      if (id === 'marvel-rivals') {
        expect(baseline.score).toBe(0);
        expect(hangout.score).toBe(0);
      } else {
        expect(hangout.score).toBeLessThan(baseline.score);
      }
    }
  });
});
