import { describe, expect, it } from 'vitest';
import { scoreTemplates, validateTemplateManifest } from 'gameable/bundle';
import document from '../../templates/ball-sport/template.json';
import catalog from '../../games/catalog.json';

const manifest = validateTemplateManifest(document);
const templates = Object.values(
  import.meta.glob<unknown>('../../templates/*/template.json', { eager: true, import: 'default' }),
)
  .filter(
    (value) =>
      typeof value === 'object' &&
      value !== null &&
      'schemaVersion' in value &&
      value.schemaVersion === 1,
  )
  .map(validateTemplateManifest);
describe('ball-sport routing contract', () => {
  it('keeps the solo host contract and settings allowlist', () => {
    expect(manifest.id).toBe('ball-sport');
    expect(manifest.multiplayer).toEqual({ minSeats: 1, maxSeats: 1 });
    expect(manifest.settings.keys).toEqual({});
  });
  it.each([
    'soccer',
    'basketball',
    'volleyball',
    'tennis',
    'dodgeball',
    'baseball',
    'vehicle',
    'duel',
  ])('routes the %s family before other installed templates', (genre) => {
    expect(
      scoreTemplates(templates, { genres: ['sports', genre], keywords: [genre] })[0]?.template.id,
    ).toBe('ball-sport');
  });
  it('does not steal exploration or shooting', () => {
    expect(
      scoreTemplates(templates, {
        genres: ['adventure', 'exploration'],
        camera: 'third-person',
        keywords: ['quest', 'dialogue'],
      })[0]?.template.id,
    ).toBe('third-person');
    expect(
      scoreTemplates(templates, {
        genres: ['shooter'],
        camera: 'first-person',
        keywords: ['rifle'],
      })[0]?.template.id,
    ).toBe('fps');
  });
  it.each(['marvel-rivals', 'grand-theft-auto-v'])('does not steal %s', (id) => {
    const card = catalog.games.find((game) => game.id === id)!;
    const ranked = scoreTemplates(templates, card.routing);
    const baseline = scoreTemplates(
      templates.filter((template) => template.id !== manifest.id),
      card.routing,
    )[0];
    const own = ranked.find((match) => match.template.id === manifest.id)!;
    expect(ranked[0]?.template.id).toBe(baseline.template.id);
    if (id === 'marvel-rivals') {
      expect(own.score).toBe(0);
    } else {
      expect(own.score).toBeLessThan(baseline.score);
    }
  });
  it('ranks first for at least 70% of ball-sport catalog cards', () => {
    const cards = catalog.games.filter((game) => game.template === manifest.id);
    expect(cards.length).toBeGreaterThan(0);
    const wins = cards.filter(
      (card) => scoreTemplates(templates, card.routing)[0]?.template.id === manifest.id,
    );
    expect(wins.length / cards.length).toBeGreaterThanOrEqual(0.7);
  });
});
