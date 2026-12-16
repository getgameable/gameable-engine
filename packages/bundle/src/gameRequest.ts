import type { GameIndex } from './gameTypes.js';

/**
 * Structured evidence extracted from a free-text brief.
 *
 * @example
 * const brief: GameRequest = { genres: ['racing'], movement: [], keywords: ['items'] };
 * console.log(brief.genres);
 */
export interface GameRequest {
  genres: string[];
  camera?: string;
  count?: number;
  mode?: string;
  movement: string[];
  keywords: string[];
}

/**
 * Normalize punctuation, case and accents to token boundaries.
 *
 * @param text Raw text.
 * @returns Normalized words.
 * @example
 * console.log(normalize('Pác-Man'));
 */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Locate whole token phrases, allowing a plural on the last token.
 *
 * @param tokens Normalized request tokens.
 * @param phrase Phrase to locate.
 * @param plural Accept a trailing s.
 * @returns Token positions for each occurrence.
 */
function positions(tokens: string[], phrase: string, plural = false): number[][] {
  const words = normalize(phrase).split(' ');
  const found: number[][] = [];
  for (let i = 0; i <= tokens.length - words.length; i++) {
    if (
      words.every(
        (word, j) =>
          tokens[i + j] === word ||
          (plural && j === words.length - 1 && tokens[i + j] === word + 's'),
      )
    )
      found.push(words.map((_, j) => i + j));
  }
  return found;
}

/**
 * Match a name by phrase or compact groups of one through four tokens.
 *
 * @param tokens Normalized request tokens.
 * @param candidate Name or alias.
 * @returns Whether a token group matches.
 * @example
 * console.log(namePresent(['pac', 'man'], 'pacman'));
 */
export function namePresent(tokens: string[], candidate: string): boolean {
  if (positions(tokens, candidate).length) return true;
  const compact = normalize(candidate).replaceAll(' ', '');
  if (!compact) return false;
  for (let i = 0; i < tokens.length; i++) {
    let group = '';
    for (let j = i; j < Math.min(i + 4, tokens.length); j++) {
      group += tokens[j];
      if (group === compact) return true;
    }
  }
  return false;
}

const cameras: [string, string[]][] = [
  ['first-person', ['first person', 'fps', 'fpv']],
  ['third-person-follow', ['third person', 'over the shoulder']],
  ['top-down', ['top down', 'overhead', 'birds eye']],
  ['side', ['side scroller', 'side view', '2d platformer']],
  ['isometric', ['isometric']],
  ['chase (vehicle)', ['behind the car', 'chase cam']],
];
const movements: [string, string[]][] = [
  ['vehicle', ['car', 'kart', 'drive', 'driving', 'driver', 'vehicle']],
  ['grid', ['grid', 'tile']],
  ['fly', ['fly', 'flying']],
  ['ball', ['ball']],
  ['jump', ['jump', 'jumping']],
  ['platform', ['platform']],
  ['climb', ['climb', 'climbing']],
  ['walk', ['walk', 'walking']],
  ['run', ['run', 'running']],
];
const stopwords = new Set(
  'make game clone like want a la ala the where with me i you and but plus style inspired kind sort of to in that build create please some an on at for my about is it'.split(
    ' ',
  ),
);

/**
 * Canonicalize racing terms in request text and card genres.
 *
 * @param text Genre or request text.
 * @returns Normalized text with racing synonyms folded together.
 * @example
 * console.log(canonicalGenres('kart racer'));
 */
export function canonicalGenres(text: string): string {
  return normalize(text).replace(/\b(?:race|races|racer|racers|racing)\b/g, 'racing');
}

/**
 * Extract canonical movement terms from request or descriptive card text.
 *
 * @param text Movement description.
 * @returns Distinct movement terms.
 * @example
 * console.log(canonicalMovement('Arcade cars and driving'));
 */
export function canonicalMovement(text: string): string[] {
  const tokens = normalize(text).split(' ');
  return movements
    .filter(([, synonyms]) => synonyms.some((term) => positions(tokens, term, true).length))
    .map(([term]) => term);
}

/**
 * Parse supplied dimensions while retaining unused content words.
 *
 * @param text Original brief.
 * @param index Catalog defining the genre vocabulary.
 * @returns Supplied routing dimensions.
 * @example
 * console.log(parseRequest('racing', { games: [], templates: {}, ambiguous_aliases: {} }));
 */
export function parseRequest(text: string, index: GameIndex): GameRequest {
  const tokens = canonicalGenres(text).split(' ').filter(Boolean);
  const used = new Set<number>();
  const take = (phrase: string, plural = false): boolean => {
    const hits = positions(tokens, phrase, plural);
    for (const hit of hits) for (const i of hit) used.add(i);
    return hits.length > 0;
  };
  const genres = [...new Set(index.games.flatMap((g) => g.routing.genres.map(canonicalGenres)))];
  const result: GameRequest = {
    genres: genres.filter((g) => take(g, true)),
    movement: [],
    keywords: [],
  };
  for (const [camera, synonyms] of cameras) {
    if (synonyms.map((s) => take(s)).some(Boolean)) result.camera ??= camera;
  }
  for (let i = 0; i < tokens.length - 1; i++) {
    if (/^\d+$/.test(tokens[i]) && /^players?$/.test(tokens[i + 1])) {
      result.count ??= Number(tokens[i]);
      used.add(i);
      used.add(i + 1);
    }
  }
  if (['solo', 'single player'].map((s) => take(s)).some(Boolean)) result.count ??= 1;
  if (['multiplayer', 'online', 'party', 'friends'].map((s) => take(s)).some(Boolean))
    result.count ??= 4;
  for (const [mode, terms] of [
    ['coop', ['coop', 'co op']],
    ['pvp', ['pvp']],
    ['mmo', ['mmo']],
  ] as const)
    if (terms.map((s) => take(s)).some(Boolean)) result.mode ??= mode;
  result.movement = canonicalMovement(text);
  for (const [, synonyms] of movements) for (const synonym of synonyms) take(synonym, true);
  result.keywords = [...new Set(tokens.filter((word, i) => !used.has(i) && !stopwords.has(word)))];
  return result;
}
