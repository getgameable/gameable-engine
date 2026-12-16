import { describe, expect, it } from 'vitest';

import { findGames, gameIndex } from './games.js';
import { mechanics } from './gameScore.js';
import { parseRequest } from './gameRequest.js';

describe('researched game lookup', () => {
  it.each([
    ['make a mario kart', 'mario-kart-8-deluxe'],
    ['pacman', 'pac-man'],
    ['Pac-Man clone', 'pac-man'],
    ['comecocos', 'pac-man'],
    ['make a pokemon game', 'creature-collector'],
    ['pokemon-like', 'creature-collector'],
    ['monster tamer', 'creature-collector'],
    ['creature collector', 'creature-collector'],
    ['monster collecting rpg', 'creature-collector'],
    ['ms pac-man', 'ms-pac-man'],
    ['ms pac man', 'ms-pac-man'],
  ])('matches %s by its longest name', (request, id) => {
    const result = findGames(request);
    expect(result.matchedBy).toBe('name');
    expect(result.matches[0].id).toBe(id);
    expect(result.matches[0].score).toBe(1);
    expect(result.uncovered).toEqual([]);
  });

  it('keeps a named reference first, mechanics companions and uncovered requirements', () => {
    const result = findGames('car racing ala Grand Theft Auto, but with cats');
    expect(result).toMatchObject({ matchedBy: 'name', weakMatch: false, uncovered: ['cats'] });
    expect(result.matches[0]).toMatchObject({ id: 'grand-theft-auto-v', matchedBy: 'name' });
    expect(result.matches).toContainEqual(
      expect.objectContaining({ id: 'mario-kart-8-deluxe', matchedBy: 'mechanics' }),
    );
    expect(result.matches).toHaveLength(3);
    expect(findGames('gta').matches[0].id).toBe('grand-theft-auto-v');
    expect(findGames(result.request, { limit: 1 }).matches).toEqual(result.matches.slice(0, 1));
    expect(findGames('pacman knitting sheep feelings').uncovered).toEqual([
      'knitting',
      'sheep',
      'feelings',
    ]);
  });

  it('routes a kart racer with items to a kart card', () => {
    expect(findGames('a kart racer with items')).toMatchObject({
      matchedBy: 'mechanics',
      weakMatch: false,
      matches: [
        expect.objectContaining({ template: 'kart' }),
        expect.anything(),
        expect.anything(),
      ],
    });
  });

  it('ignores connective words while preserving content requirements', () => {
    const request = 'ala a la like but with and plus style inspired kind sort cats';
    expect(parseRequest(request, gameIndex()).keywords).toEqual(['cats']);
    expect(findGames(request).uncovered).toEqual(['cats']);
  });

  it.each(['race', 'races', 'racing', 'racer', 'racers'])(
    'canonicalizes %s on both sides of genre scoring',
    (genre) => {
      const index = structuredClone(gameIndex());
      const source = index.games[0];
      index.games = [
        {
          ...source,
          id: 'test-card',
          name: 'Test Card',
          aliases: [],
          routing: { genres: [genre], keywords: [] },
          movement: 'Arcade car and aircraft',
        },
      ];
      expect(findGames('racing vehicles', { index })).toMatchObject({
        weakMatch: false,
        uncovered: [],
        matches: [expect.objectContaining({ score: 1, matched: 2 })],
      });
      expect(parseRequest(genre, index).genres).toEqual(['racing']);
    },
  );

  it.each([
    'car',
    'cars',
    'kart',
    'karts',
    'drive',
    'driving',
    'driver',
    'drivers',
    'vehicle',
    'vehicles',
  ])('canonicalizes %s on both sides of movement scoring', (movement) => {
    const index = structuredClone(gameIndex());
    const source = index.games[0];
    index.games = [
      {
        ...source,
        id: 'test-card',
        name: 'Test Card',
        aliases: [],
        routing: { genres: ['racing'], keywords: [] },
        movement: `Arcade ${movement} and aircraft`,
      },
    ];
    expect(findGames(`racing ${movement}`, { index })).toMatchObject({
      weakMatch: false,
      uncovered: [],
      matches: [expect.objectContaining({ score: 1, matched: 2 })],
    });
  });

  it('matches vehicle descriptions by whole words', () => {
    const source = gameIndex().games[0];
    const request = { genres: [], movement: ['vehicle'], keywords: [] };
    expect(mechanics({ ...source, movement: 'Arcade car, boat and aircraft' }, request).score).toBe(
      1,
    );
    expect(
      mechanics({ ...source, movement: 'A carpet with a driverless motor' }, request).score,
    ).toBe(0);
  });

  it.each([
    ['a racing game with karts, items and drifting', 'kart'],
    ['first person shooter arena with teams', 'shooter'],
  ])('routes mechanics: %s', (request, template) => {
    const result = findGames(request);
    expect(result.matchedBy).toBe('mechanics');
    expect(result.matches[0].template).toBe(template);
  });

  it.each(['make guitar hero', 'make untitled goose game'])(
    'reports a single shared term as weak: %s',
    (request) => {
      const result = findGames(request);
      expect(result.matchedBy).toBe('mechanics');
      expect(result.matches[0]).toMatchObject({ matchedBy: 'mechanics', matched: 1 });
      expect(result.matches[0].score).toBe(0.5);
      expect(result.weakMatch).toBe(true);
      expect(findGames(request, { threshold: 0 }).weakMatch).toBe(true);
    },
  );

  it.each([
    'racing with karts where you drift and throw items at friends',
    'a maze where ghosts chase you and you eat dots',
    'first person shooter arena with teams',
  ])('keeps supported mechanics strong: %s', (request) => {
    const result = findGames(request);
    expect(result.matchedBy).toBe('mechanics');
    expect(result.weakMatch).toBe(false);
  });

  it.each(gameIndex().games)('resolves the name of $id', (card) => {
    const result = findGames(card.name);
    expect(result.matchedBy).toBe('name');
    expect(result.matches.some((match) => match.id === card.id)).toBe(true);
    expect(result.weakMatch).toBe(result.unsupported);
    expect(result.matches[0]).not.toHaveProperty('matched');
  });

  it('counts distinct terms across mechanics dimensions', () => {
    const card = {
      ...gameIndex().games[0],
      camera: 'first-person',
      movement: 'ball',
      players: { ...gameIndex().games[0].players, min: 1, max: 4, mode: 'pvp' },
      routing: { genres: ['ball'], keywords: ['ball'] },
    };
    const request = {
      genres: ['ball'],
      camera: 'first-person',
      movement: ['ball'],
      keywords: ['ball'],
      count: 4,
    };
    expect(mechanics(card, request)).toMatchObject({ score: 1, matched: 3 });
    expect(mechanics(card, { ...request, count: 5 })).toMatchObject({ matched: 2 });
    expect(mechanics(card, { ...request, count: undefined, mode: 'pvp' })).toMatchObject({
      score: 1,
      matched: 3,
    });
  });

  it('reports ambiguous names while longer names disambiguate', () => {
    const result = findGames('make rivals');
    expect(result.matchedBy).toBe('name');
    expect(result.ambiguous?.ids).toEqual(gameIndex().ambiguous_aliases.rivals);
    expect(
      result.matches
        .slice(0, 2)
        .map((m) => m.id)
        .sort(),
    ).toEqual(['marvel-rivals', 'rivals']);
    const exact = findGames('marvel rivals');
    expect(exact.matches[0].id).toBe('marvel-rivals');
    expect(exact.ambiguous).toBeNull();
  });

  it('reports a weak knitting brief', () => {
    const weak = findGames('a knitting simulator about sheep feelings');
    expect(weak.weakMatch).toBe(true);
    expect(weak.matches[0].score).toBeGreaterThanOrEqual(weak.threshold);
    expect(weak.uncovered).toContain('knitting');
    expect(findGames('a knitting simulator about sheep feelings', { threshold: 0 }).weakMatch).toBe(
      true,
    );
  });

  it('keeps a kart mechanics request strong when it covers keywords', () => {
    const result = findGames('a racing game with karts, items and drifting');
    expect(result.matchedBy).toBe('mechanics');
    expect(result.weakMatch).toBe(false);
    expect(findGames('pacman knitting sheep feelings').weakMatch).toBe(false);
  });

  it('reports unsupported briefs and actionable starts', () => {
    const unsupported = findGames('dota 2');
    expect(unsupported.unsupported).toBe(true);
    expect(unsupported.weakMatch).toBe(true);
    expect(unsupported.start?.from).toBe('none');
    expect(findGames('pac-man').start).toMatchObject({
      template: 'arcade-board',
      from: 'template',
    });
  });

  it('bounds, sorts and limits scores and distinguishes absent evidence', () => {
    const result = findGames('racing items drift', { limit: 7 });
    expect(result.matches).toHaveLength(5);
    expect(findGames('racing items drift', { limit: 2 }).matches).toEqual(
      result.matches.slice(0, 2),
    );
    for (let i = 0; i < result.matches.length; i++) {
      expect(result.matches[i].score).toBeGreaterThan(0);
      expect(result.matches[i].score).toBeLessThanOrEqual(1);
      if (i) expect(result.matches[i].score).toBeLessThanOrEqual(result.matches[i - 1].score);
    }
    expect(findGames('please make a game').matchedBy).toBe('none');
    expect(findGames('')).toMatchObject({
      matches: [],
      start: null,
      matchedBy: 'none',
      weakMatch: true,
    });
    expect(findGames('', { threshold: 0 }).weakMatch).toBe(true);
    expect(findGames('superpacmanword').matchedBy).not.toBe('name');
    expect(findGames('Pác Mán').matches[0].id).toBe('pac-man');
  });

  it('uses mechanics to order ambiguous name hits and keeps names first', () => {
    const result = findGames('rivals first person', { limit: 2 });
    expect(result.matches.map((m) => m.id)).toEqual(['rivals', 'marvel-rivals']);
    expect(result.matches.every((m) => m.score === 1 && m.matchedBy === 'name')).toBe(true);
  });

  it('matches plural keywords, sorts ties by id and excludes zero-score mechanics', () => {
    const index = structuredClone(gameIndex());
    const source = index.games[0];
    index.games = ['beta', 'alpha', 'gamma'].map((id) => ({
      ...source,
      id,
      name: id,
      aliases: [],
      routing: { genres: [], keywords: id === 'gamma' ? [] : ['orange'] },
    }));
    const result = findGames('oranges lemons', { index });
    expect(result.matches.map((m) => [m.id, m.score])).toEqual([
      ['alpha', 0.5],
      ['beta', 0.5],
    ]);
    expect(result.uncovered).toEqual(['lemons']);
    expect(result.matches[0]).toMatchObject({ matched: 1 });
    expect(result.weakMatch).toBe(true);
  });

  it('uses custom indexes and only supplied weights', () => {
    const index = structuredClone(gameIndex());
    index.games = index.games.filter((g) => g.id === 'pac-man');
    expect(findGames('top down', { index }).matches[0].score).toBe(1);
    expect(findGames('999 players', { index })).toMatchObject({
      matches: [],
      start: null,
      matchedBy: 'none',
      weakMatch: true,
    });
    expect(findGames('pacman', { index, limit: 3 }).matches.map((m) => m.id)).toEqual(['pac-man']);
    expect(findGames('ghosts', { index, threshold: 1 }).threshold).toBe(1);
    index.games = [];
    expect(findGames('racing', { index })).toMatchObject({
      matchedBy: 'none',
      matches: [],
      start: null,
    });
    expect(() => findGames('x', { limit: 0 })).toThrow();
    expect(() => findGames('x', { threshold: NaN })).toThrow();
  });
});

it('returns optional presentation metadata and extends start instructions only when present', () => {
  const index = structuredClone(gameIndex());
  const card = index.games.find((game) => game.id === 'pac-man')!;
  // Start from the card without presentation data; the test adds it back.
  delete card.ui_style;
  delete card.juice;
  delete card.ui_sources;
  const original = findGames('pacman', { index });
  for (const key of ['ui_style', 'juice', 'ui_sources'])
    expect(original.matches[0]).not.toHaveProperty(key);
  card.ui_style = {
    layout: 'Score at top; lives at bottom left.',
    typography: 'Pixel capitals; Google Font: Press Start 2P.',
    palette: ['#101010 background'],
    screens: ['title: centered start prompt'],
    notes: 'Use original branding.',
  };
  card.juice = ['pickup: sparkle + chime'];
  card.ui_sources = ['https://example.com/ui'];
  const result = findGames('pacman', { index });
  expect(result.matches[0]).toMatchObject({
    ui_style: card.ui_style,
    juice: card.juice,
    ui_sources: card.ui_sources,
  });
  expect(result.start?.instruction).toBe(
    `${original.start?.instruction ?? ''} Style the UI after the card's ui style section. Add the feedback from its juice section.`,
  );
});
