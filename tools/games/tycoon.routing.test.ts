import { expect, it } from 'vitest';
import { scoreTemplates, validateTemplateManifest, type TemplateRequest } from 'gameable/bundle';
import catalog from '../../games/catalog.json';
import manifest from '../../templates/tycoon/template.json';
import action from '../../templates/action/template.json';
import adventure from '../../templates/third-person/template.json';
import fps from '../../templates/fps/template.json';
import blank from '../../templates/blank/template.json';
import visit from '../../templates/visit/template.json';
import race from '../../examples/race-modular/template.json';

const candidates = [manifest, action, adventure, fps, blank, visit, race].map(
  validateTemplateManifest,
);
const family = catalog.games.filter((card) => card.template === 'tycoon');
it.each(family)('ranks the tycoon family card $id first', (card) => {
  const camera =
    card.camera === 'first-person'
      ? 'first-person'
      : card.camera === 'top-down'
        ? undefined
        : 'third-person';
  // Top-down has no routing enum; do not silently turn it into a fixed-camera brief.
  const matches = scoreTemplates(candidates, { ...card.routing, camera });
  expect(matches[0].template.id).toBe('tycoon');
  // A differing camera stays an honest weak match, requiring adaptation.
  if (camera === 'first-person') expect(matches[0].weakMatch).toBe(true);
});
it.each([action, adventure, fps, blank, visit, race])(
  'keeps the existing $id briefs with their own template',
  (source) => {
    const request: TemplateRequest = {
      genres: source.genres,
      camera: source.camera[0] as TemplateRequest['camera'],
      keywords: source.keywords,
    };
    expect(scoreTemplates(candidates, request)[0].template.id).toBe(source.id);
  },
);
