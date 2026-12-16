import { describe, expect, it } from 'vitest';
import { scoreTemplates, validateTemplateManifest } from 'gameable/bundle';
import manifest from '../../templates/tycoon/template.json';
import adventure from '../../templates/third-person/template.json';
import action from '../../templates/action/template.json';
import fps from '../../templates/fps/template.json';

describe('template routing', () => {
  it('validates the manifest and ranks workshop, garden and shop economy prompts first', () => {
    const own = validateTemplateManifest(manifest);
    for (const keywords of [
      ['workshop', 'robots', 'rebirth'],
      ['garden', 'seeds', 'offline growth'],
      ['shop', 'production', 'prices'],
    ]) {
      expect(
        scoreTemplates(
          [
            own,
            validateTemplateManifest(adventure),
            validateTemplateManifest(action),
            validateTemplateManifest(fps),
          ],
          { genres: ['simulation'], camera: 'third-person', keywords },
        )[0].template.id,
      ).toBe('tycoon');
    }
  });
});
