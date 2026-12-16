import { expect, it } from 'vitest';
import { scoreTemplates, validateTemplateManifest } from 'gameable/bundle';
import manifest from '../../templates/horror-coop/template.json';
import fps from '../../templates/fps/template.json';
import action from '../../templates/action/template.json';
import thirdPerson from '../../templates/third-person/template.json';
import visit from '../../templates/visit/template.json';
import blank from '../../templates/blank/template.json';
import catalog from '../../games/catalog.json';
const ours = validateTemplateManifest(manifest);
const choices = [ours, fps, action, thirdPerson, visit, blank].map(validateTemplateManifest);
it('validates the solo-first manifest contract', () => {
  expect(ours.multiplayer).toEqual({ minSeats: 1, maxSeats: 1 });
  expect(ours.settings.keys).toEqual({});
});
for (const card of catalog.games.filter((card) => card.template === 'horror-coop')) {
  it(`routes ${card.id} family rules to horror-coop`, () => {
    const ranked = scoreTemplates(choices, {
      genres: card.routing.genres,
      keywords: card.routing.keywords,
      ...(card.camera === 'first-person' ? { camera: 'first-person' as const } : {}),
    });
    expect(ranked[0].template.id).toBe('horror-coop');
  });
}
it('leaves rifle arena briefs to the FPS template', () => {
  expect(
    scoreTemplates(choices, {
      genres: ['shooter', 'fps'],
      camera: 'first-person',
      keywords: ['rifle', 'shoot', 'arena'],
    })[0].template.id,
  ).toBe('fps');
});
