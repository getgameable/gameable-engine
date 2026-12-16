/**
 * Slim researched card metadata used by deterministic lookup.
 *
 * @example
 * const card: GameCard = gameIndex().games[0];
 * console.log(card.id);
 */
export interface GameCard {
  id: string;
  name: string;
  aliases: string[];
  category: string;
  routing: { genres: string[]; keywords: string[] };
  camera: string;
  players: { min: number | string; max: number | string; mode: string; local_or_online?: string };
  movement: string;
  template: string;
  template_status: string;
  ui_style?: {
    layout: string;
    typography: string;
    palette: string[];
    screens: string[];
    notes: string;
  };
  juice?: string[];
  ui_sources?: string[];
}

/**
 * Replaceable routing index; full specifications remain in `games/<id>.md`.
 *
 * @example
 * const index: GameIndex = gameIndex();
 * console.log(index.templates.kart.base);
 */
export interface GameIndex {
  games: GameCard[];
  templates: Record<string, { status: string; base: string; camera: string }>;
  ambiguous_aliases: Record<string, string[]>;
}

/**
 * JSON lookup contract, including evidence and the starting template.
 *
 * @example
 * const result: GameLookup = findGames('pacman');
 * console.log(result.start?.card);
 */
export interface GameLookup {
  request: string;
  matchedBy: 'name' | 'mechanics' | 'none';
  weakMatch: boolean;
  unsupported: boolean;
  ambiguous: { alias: string; ids: string[] } | null;
  threshold: number;
  uncovered: string[];
  matches: (Pick<GameCard, 'ui_style' | 'juice' | 'ui_sources'> & {
    id: string;
    name: string;
    score: number;
    matchedBy: 'name' | 'mechanics';
    /** Distinct request terms this card matched; present on mechanics matches only. */
    matched?: number;
    reasons: string[];
    template: string;
    template_status: string;
    base: string | null;
    camera: string;
    card: string;
  })[];
  start: {
    template: string | null;
    from: 'template' | 'base' | 'none';
    card: string;
    instruction: string;
  } | null;
}
