import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scoreTemplates, validateTemplateManifest } from 'gameable/bundle';
import catalog from '../../games/catalog.json';

// Include every installed candidate, including templates added by other families.
function installedManifests() {
  const root = resolve(import.meta.dirname, '../..');
  const paths = readdirSync(resolve(root, 'templates'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `templates/${entry.name}/template.json`);
  paths.push('examples/race-modular/template.json');
  return paths.flatMap((path) => {
    try {
      const value: unknown = JSON.parse(readFileSync(resolve(root, path), 'utf8'));
      if (!(value as { schemaVersion?: number }).schemaVersion) return [];
      return [validateTemplateManifest(value)];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  });
}
describe('versioned persistence and routing', () => {
  it('keeps at least 70% of family cards first with all installed manifests', () => {
    const manifests = installedManifests();
    const cards = catalog.games.filter((card) => card.template === 'survival-craft');
    const wins = cards.filter(
      (card) =>
        scoreTemplates(manifests, {
          genres: card.routing.genres,
          keywords: card.routing.keywords,
        })[0].template.id === 'survival-craft',
    );
    expect(wins.length / cards.length).toBeGreaterThanOrEqual(0.7);
  });
  it('scores strictly below the other-family winner for horror deathrun', () => {
    const manifests = installedManifests();
    const card = catalog.games.find((card) => card.id === 'horror-deathrun-fallzera')!;
    const request = { genres: card.routing.genres, keywords: card.routing.keywords };
    const winner = scoreTemplates(
      manifests.filter((m) => m.id !== 'survival-craft'),
      request,
    )[0];
    const ranked = scoreTemplates(manifests, request);
    expect(ranked[0].template.id).not.toBe('survival-craft');
    expect(ranked.find((r) => r.template.id === 'survival-craft')!.score).toBeLessThan(
      winner.score,
    );
  });
});
