import { describe, expect, it } from 'vitest';
import { scoreTemplates, validateTemplateManifest } from 'gameable/bundle';
import manifest from '../../templates/life-sim/template.json';
import adventure from '../../templates/third-person/template.json';
import action from '../../templates/action/template.json';
import fps from '../../templates/fps/template.json';
import visit from '../../templates/visit/template.json';
import blank from '../../templates/blank/template.json';
const candidates = [manifest, adventure, action, fps, visit, blank].map(validateTemplateManifest);
describe('life-sim routing contract', () => {
  for (const brief of [
    'sims-type where you make life choices for characters to see how they develop and interact',
    'a cozy town life game where you befriend neighbours',
    'a life sim with days moods and relationships',
    'live a week in a small village and see how people react to your choices',
  ])
    it(`ranks first: ${brief}`, () => {
      const result = scoreTemplates(candidates, {
        genres: ['simulation', 'life-sim', 'social'],
        camera: 'third-person',
        keywords: [brief],
      });
      expect(result[0].template.id).toBe('life-sim');
      expect(result[0].weakMatch).toBe(false);
    });
  it('keeps adventure briefs with adventure', () => {
    const result = scoreTemplates(candidates, {
      genres: ['adventure', 'exploration'],
      camera: 'third-person',
      keywords: ['quest chest key door explore'],
    });
    expect(result[0].template.id).toBe('third-person');
  });
  it('keeps shooting briefs with FPS', () => {
    expect(
      scoreTemplates(candidates, {
        genres: ['shooter'],
        camera: 'first-person',
        keywords: ['rifle ammo enemies'],
      })[0].template.id,
    ).toBe('fps');
  });
  it('does not claim multi-seat support', () => {
    const result = scoreTemplates([candidates[0]], { genres: ['life-sim'], multiplayer: 2 });
    expect(result[0].weakMatch).toBe(true);
  });
});
