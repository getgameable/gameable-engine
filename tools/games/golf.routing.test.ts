import { describe, expect, it } from 'vitest';
import { scoreTemplates, validateTemplateManifest } from 'gameable/bundle';
import manifest from '../../templates/golf/template.json';
import action from '../../templates/action/template.json';
import adventure from '../../templates/third-person/template.json';
import fps from '../../templates/fps/template.json';
import visit from '../../templates/visit/template.json';

const candidates = [manifest, action, adventure, fps, visit].map(validateTemplateManifest);
describe('golf routing contract', () => {
  it('validates version one, solo seats and explicit limitations', () => {
    const m = validateTemplateManifest(manifest);
    expect(m.id).toBe('golf');
    expect(m.multiplayer).toEqual({ minSeats: 1, maxSeats: 1 });
    expect(m.limits.join(' ')).toContain('No persistence');
  });
  it.each([
    {
      genres: ['sports', 'golf', 'party'],
      camera: 'orbit' as const,
      keywords: [
        'mini-golf',
        'putting',
        'power',
        'strokes',
        'par',
        '18 holes',
        'ball collision',
        'simultaneous',
      ],
    },
    {
      genres: ['sports', 'golf', 'party'],
      camera: 'third-person' as const,
      keywords: ['speed golf', 'stamina', 'clubs', 'spin', 'special shots', 'battle golf', 'par'],
    },
  ])('ranks first for a golf family brief, with honest missing-mode limits', (brief) => {
    expect(scoreTemplates(candidates, brief)[0].template.id).toBe('golf');
    expect(manifest.notSupported.join(' ')).toContain('Speed golf');
  });
  it('leaves first-person arena shooting to FPS', () => {
    expect(
      scoreTemplates(candidates, {
        genres: ['shooter'],
        camera: 'first-person',
        keywords: ['rifle', 'arena', 'medkits'],
      })[0].template.id,
    ).toBe('fps');
  });
});
