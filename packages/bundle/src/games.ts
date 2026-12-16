import bundledIndex from './games-index.json' with { type: 'json' };
import { namePresent, normalize, parseRequest } from './gameRequest.js';
import { mechanics } from './gameScore.js';
import type { GameIndex, GameLookup } from './gameTypes.js';

export type { GameCard, GameIndex, GameLookup } from './gameTypes.js';

/**
 * Return the bundled slim research index.
 *
 * @returns Routing metadata for the researched cards.
 * @example
 * console.log(gameIndex().games.length);
 */
export function gameIndex(): GameIndex {
  return bundledIndex;
}

/**
 * Look up game names first, then rank mechanics with deterministic weighted evidence.
 * Without a name match, the top match is weak below the score threshold, with
 * fewer than two distinct matched request terms, or when a request with at least
 * two keywords has none covered. Mechanics matches expose this count as `matched`
 * across genres, keywords, camera, movement and players. Unsupported matches are
 * always weak. Only positive-score mechanics matches are returned, so results
 * may contain fewer entries than the limit.
 *
 * @param request A game name, alias or mechanics description.
 * @param options Result count (default 3), weak threshold (default 0.5), or replacement index.
 * @param options.limit Maximum results, default 3.
 * @param options.threshold Weak-match cutoff, default 0.5.
 * @param options.index Replacement routing catalog.
 * @returns JSON-serialisable matches, template instructions and uncovered requirements.
 * @example
 * console.log(findGames('make a mario kart').start);
 */
export function findGames(
  request: string,
  options: { limit?: number; threshold?: number; index?: GameIndex } = {},
): GameLookup {
  const { limit = 3, threshold = 0.5, index = gameIndex() } = options;
  if (!Number.isInteger(limit) || limit < 1) throw new Error('limit must be a positive integer');
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1)
    throw new Error('threshold must be within 0..1');
  const tokens = normalize(request).split(' ').filter(Boolean);
  const brief = parseRequest(request, index);
  const ranked = index.games
    .map((card) => ({ card, ...mechanics(card, brief) }))
    .sort(
      (a, b) => b.score - a.score || (a.card.id < b.card.id ? -1 : a.card.id > b.card.id ? 1 : 0),
    );
  const candidates = index.games.flatMap((card) =>
    [card.name, card.id.replaceAll('-', ' '), ...card.aliases]
      .map(normalize)
      .filter((name) => namePresent(tokens, name))
      .map((name) => ({ id: card.id, name, length: name.replaceAll(' ', '').length })),
  );
  const longest = Math.max(0, ...candidates.map((c) => c.length));
  const winners = candidates.filter((c) => c.length === longest);
  const ambiguousEntry = Object.entries(index.ambiguous_aliases)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .find(([alias]) => winners.some((w) => w.name === normalize(alias)));
  const ambiguous = ambiguousEntry
    ? { alias: ambiguousEntry[0], ids: [...ambiguousEntry[1]] }
    : null;
  const nameIds = new Set(ambiguous ? ambiguous.ids : winners.map((w) => w.id));
  const ordered = [
    ...ranked.filter((r) => nameIds.has(r.card.id)),
    ...ranked.filter((r) => !nameIds.has(r.card.id) && r.score > 0),
  ];
  // Name hits share score 1 and keep their mechanics order (including ambiguous aliases).
  const matches: GameLookup['matches'] = ordered
    .slice(0, limit)
    .map(({ card, score, matched, reasons }) => ({
      id: card.id,
      name: card.name,
      score: nameIds.has(card.id) ? 1 : score,
      matchedBy: nameIds.has(card.id) ? 'name' : 'mechanics',
      ...(nameIds.has(card.id) ? {} : { matched }),
      reasons: nameIds.has(card.id)
        ? [`Name: ${ambiguous?.alias ?? winners.find((w) => w.id === card.id)?.name ?? card.name}`]
        : reasons,
      template: card.template,
      template_status: card.template_status,
      base: Object.hasOwn(index.templates, card.template)
        ? index.templates[card.template].base
        : null,
      camera: card.camera,
      ...(card.ui_style === undefined ? {} : { ui_style: card.ui_style }),
      ...(card.juice === undefined ? {} : { juice: card.juice }),
      ...(card.ui_sources === undefined ? {} : { ui_sources: card.ui_sources }),
      card: `games/${card.id}.md`,
    }));
  const top = matches.at(0);
  // Mechanics companions can cover requirements absent from the named reference.
  // Names themselves are identity evidence, not additional requirements.
  const nameWords = new Set(
    winners.flatMap(({ name }) => [...name.split(' '), name.replaceAll(' ', '')]),
  );
  const evidence = nameIds.size ? ordered.slice(0, limit) : ranked.slice(0, 1);
  const requirements = [
    ...brief.genres,
    ...brief.keywords,
    ...(brief.camera ? [brief.camera] : []),
    ...brief.movement,
  ];
  const uncovered = requirements.filter(
    (term) => !nameWords.has(term) && evidence.every((match) => match.uncovered.includes(term)),
  );
  const noKeywordCoverage =
    brief.keywords.length >= 2 && brief.keywords.every((keyword) => uncovered.includes(keyword));
  const unsupported =
    top !== undefined &&
    (!['exists', 'port', 'planned'].includes(top.template_status) ||
      !Object.hasOwn(index.templates, top.template));
  let start: GameLookup['start'] = null;
  if (top) {
    const from = unsupported ? 'none' : top.template_status === 'exists' ? 'template' : 'base';
    start = {
      template: top.base,
      from,
      card: top.card,
      instruction:
        from === 'template'
          ? `Start from the ${top.base ?? ''} template; the card's rules and HUD are the spec.`
          : from === 'base'
            ? `Start from the ${top.base ?? ''} template and build the card's rules, controls, HUD and look with the pieces in its build_with.`
            : 'No template supports this; build from the closest card and file a miss report.',
    };
    if (top.ui_style) start.instruction += " Style the UI after the card's ui style section.";
    if (top.juice) start.instruction += ' Add the feedback from its juice section.';
  }
  return {
    request,
    matchedBy: nameIds.size ? 'name' : top && top.score > 0 ? 'mechanics' : 'none',
    weakMatch:
      unsupported ||
      (!nameIds.size &&
        (!top || top.score < threshold || (ranked[0]?.matched ?? 0) < 2 || noKeywordCoverage)),
    unsupported,
    ambiguous,
    threshold,
    uncovered,
    matches,
    start,
  };
}
