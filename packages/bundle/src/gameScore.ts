import { canonicalGenres, canonicalMovement, normalize } from './gameRequest.js';
import type { GameRequest } from './gameRequest.js';
import type { GameCard } from './gameTypes.js';

/**
 * Score a card with the same dimension weights as template routing plus movement.
 *
 * @param card Slim routing metadata.
 * @param request Supplied dimensions.
 * @returns Rounded score, distinct matched-term count, explanations and uncovered terms.
 * @example
 * const card = gameIndex().games[0];
 * console.log(mechanics(card, { genres: [], movement: [], keywords: ['racing'] }));
 */
export function mechanics(
  card: GameCard,
  request: GameRequest,
): {
  score: number;
  matched: number;
  reasons: string[];
  uncovered: string[];
} {
  let points = 0;
  let total = 0;
  const matched = new Set<string>();
  const reasons: string[] = [];
  const uncovered: string[] = [];
  const dimension = (label: string, terms: string[], hits: string[], weight: number): void => {
    if (!terms.length) return;
    for (const hit of hits) matched.add(hit);
    total += weight;
    points += (weight * hits.length) / terms.length;
    reasons.push(
      hits.length ? `${label}: ${hits.join(', ')}` : `No matching ${label.toLowerCase()}`,
    );
    uncovered.push(...terms.filter((term) => !hits.includes(term)));
  };
  const genres = card.routing.genres.map(canonicalGenres);
  dimension(
    'Genres',
    request.genres,
    request.genres.filter((g) => genres.includes(g)),
    4,
  );
  if (request.camera) {
    const camera = normalize(card.camera);
    const target = normalize(request.camera);
    dimension('Camera', [request.camera], camera.includes(target) ? [request.camera] : [], 3);
  }
  if (request.count !== undefined || request.mode) {
    total += 3;
    const matches =
      request.count !== undefined
        ? typeof card.players.min === 'number' &&
          typeof card.players.max === 'number' &&
          request.count >= card.players.min &&
          request.count <= card.players.max
        : normalize(card.players.mode)
            .split(' ')
            .includes(request.mode ?? '');
    if (matches) {
      points += 3;
      matched.add(String(request.count ?? request.mode));
    }
    reasons.push(
      matches ? `Players: ${String(request.count ?? request.mode)}` : 'No matching players',
    );
  }
  const movement = canonicalMovement(card.movement);
  const hits = request.movement.filter((term) => movement.includes(term));
  for (const hit of hits) matched.add(hit);
  if (request.movement.length) {
    total += 2;
    if (hits.length) points += 2;
    reasons.push(hits.length ? `Movement: ${hits.join(', ')}` : 'No matching movement');
    uncovered.push(...request.movement.filter((term) => !hits.includes(term)));
  }
  const vocabulary = new Set(
    [card.id, card.name, ...card.routing.keywords, ...card.routing.genres].flatMap((s) =>
      normalize(s).split(' '),
    ),
  );
  dimension(
    'Keywords',
    request.keywords,
    request.keywords.filter(
      (word) => vocabulary.has(word) || (word.endsWith('s') && vocabulary.has(word.slice(0, -1))),
    ),
    2,
  );
  if (!total) reasons.push('No routing evidence supplied');
  return {
    score: total ? Math.round((points / total) * 1000) / 1000 : 0,
    matched: matched.size,
    reasons,
    uncovered: [...new Set(uncovered)],
  };
}
