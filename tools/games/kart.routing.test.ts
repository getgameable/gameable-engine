import { expect, it } from 'vitest';
import { scoreTemplates, validateTemplateManifest } from 'gameable/bundle';
import manifest from '../../templates/kart/template.json';
import catalog from '../../games/catalog.json';
import action from '../../templates/action/template.json';
import fps from '../../templates/fps/template.json';
import adventure from '../../templates/third-person/template.json';
import visit from '../../templates/visit/template.json';
import blank from '../../templates/blank/template.json';

it('validates the versioned manifest and ranks kart first for its family briefs', () => {
  const kart = validateTemplateManifest(manifest);
  const manifests = [kart, action, fps, adventure, visit, blank].map(validateTemplateManifest);
  const cards = catalog.games.filter((card) => card.template === 'kart');
  expect(cards.length).toBeGreaterThan(0);
  for (const card of cards) {
    const ranked = scoreTemplates(manifests, {
      genres: card.routing.genres,
      camera: 'third-person',
      keywords: card.routing.keywords,
    });
    expect(ranked[0].template.id).toBe('kart');
  }
});
it('leaves combat and exploration briefs to their own families', () => {
  const manifests = [manifest, action, fps, adventure].map(validateTemplateManifest);
  expect(
    scoreTemplates(manifests, {
      genres: ['action', 'combat'],
      keywords: ['hero', 'boss', 'fight'],
    })[0].template.id,
  ).toBe('action');
  expect(
    scoreTemplates(manifests, {
      genres: ['adventure', 'exploration'],
      keywords: ['dialogue', 'chest', 'key', 'door'],
    })[0].template.id,
  ).toBe('third-person');
});
