import { describe, expect, it } from 'vitest';
import { scoreTemplates, validateTemplateManifest } from 'gameable/bundle';
import manifest from '../../templates/action-rpg/template.json';
import action from '../../templates/action/template.json';
import fps from '../../templates/fps/template.json';
import thirdPerson from '../../templates/third-person/template.json';
import visit from '../../templates/visit/template.json';
import blank from '../../templates/blank/template.json';
import raceModular from '../../examples/race-modular/template.json';

const existingTemplates = [action, fps, thirdPerson, visit, blank, raceModular].map((value) =>
  validateTemplateManifest(value),
);
const templates = [validateTemplateManifest(manifest), ...existingTemplates];
describe('action RPG routing contract', () => {
  it.each([
    {
      genres: ['action', 'rpg'],
      keywords: ['loot', 'inventory', 'abilities', 'mana', 'skills', 'shop'],
    },
    {
      genres: ['rpg'],
      keywords: ['action rpg', 'combo', 'potions', 'level up', 'waves', 'boss'],
    },
  ])('routes action RPG mechanics first: $keywords', (request) => {
    expect(scoreTemplates(templates, request)[0].template.id).toBe('action-rpg');
  });
  it.each([
    {
      genres: ['rpg', 'turn-based-tactics', 'coop'],
      keywords: [
        'party of four',
        'dice',
        'dialogue',
        'initiative',
        'action economy',
        'spell slots',
        'branching quests',
      ],
    },
    {
      genres: ['rpg', 'adventure', 'collection', 'turn-based'],
      keywords: [
        'creatures',
        'monster taming',
        'collecting',
        'grid overworld',
        'tile stepping',
        'tall grass',
        'trainer battles',
        'capture',
        'party',
        'moves',
        'healing',
      ],
    },
  ])('preserves existing RPG routing: $genres', (request) => {
    const previousWinner = scoreTemplates(existingTemplates, request)[0].template.id;
    expect(scoreTemplates(templates, request)[0].template.id).toBe(previousWinner);
  });
  it('validates the solo manifest and routes RPG combat first', () => {
    const ranked = scoreTemplates(templates, {
      genres: ['action-rpg', 'soulslike', 'open-world'],
      camera: 'third-person',
      multiplayer: 1,
      keywords: [
        'stamina',
        'dodge',
        'lock on',
        'boss',
        'checkpoint',
        'rune recovery',
        'melee',
        'exploration',
      ],
    });
    expect(ranked[0].template.id).toBe('action-rpg');
    expect(ranked[0].weakMatch).toBe(false);
  });
  it('leaves rifle briefs to the first-person template', () => {
    expect(
      scoreTemplates(templates, {
        genres: ['shooter'],
        camera: 'first-person',
        keywords: ['rifle', 'shooting', 'ammo'],
      })[0].template.id,
    ).toBe('fps');
  });
  it('reports unsupported two-seat duels as weak matches', () => {
    const result = scoreTemplates([templates[0]], {
      genres: ['fighting', 'pvp'],
      camera: 'fixed',
      multiplayer: 2,
      keywords: ['duel', 'six buttons', 'combos'],
    });
    expect(result[0].weakMatch).toBe(true);
  });
});
